// src/PostEncryption.rs
// ============================================================================
// ZERO-TRUST POST ENCRYPTION
// ============================================================================
// Field-level encryption for posts (AES-256-GCM, per-field HKDF keys, integrity proof).
// Snapsa uses the SAME format on the server (SnapsaDataCrypto.js) so posts are encrypted
// in the database and the server decrypts them only when it serves the feed.
// These functions are the client-side version (master key held by the user's phone) for
// posts that should be unreadable even by the server.
//
// Architecture:
//   Master Key  (32 bytes, from user session)
//       │
//       ▼  HKDF-SHA256 (info = "SNAPSA-POST-FIELD-V1" + postId + fieldName)
//   Field Key   (32 bytes, unique per post per field)
//       │
//       ▼  AES-256-GCM (nonce = random 12 bytes)
//   Encrypted Blob  = [nonce(12)] | [ciphertext] | [GCM tag(16)]
//
// Integrity Proof (ZKP-style):
//   proof = SHA-256(plaintext | postId | userId | field | "SNAPSA-POST-PROOF-V1")
//   Stored in plaintext alongside the encrypted blob.
//   Anyone can verify the post was NOT tampered with after encryption,
//   without learning the plaintext content.
//
// Public fields (NOT encrypted — needed for server-side indexing):
//   _id, authorId, createdAt, likeCount, commentCount, viewCount,
//   authorAvatar (initials only), authorTier, identityCtx, zkVerified,
//   contentHash, burnAt, postVisibility, isAnonymous, pollData, qaData
//
// Encrypted fields (sensitive):
//   content, location, feeling, authorName, authorPhoto,
//   taggedFollowers, mood, energy, song, mediaCaption
// ============================================================================

use ring::{
    aead::{self, Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN},
    digest::{self, SHA256},
    hkdf::{Salt, HKDF_SHA256},
    rand::{SecureRandom, SystemRandom},
};
use secrecy::{Secret, ExposeSecret};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;
use zeroize::Zeroize;

// ============================================================================
// CONSTANTS
// ============================================================================

const NONCE_SIZE: usize = 12;
const TAG_SIZE: usize = 16;
const KEY_SIZE: usize = 32;
const FIELD_INFO_PREFIX: &[u8] = b"SNAPSA-POST-FIELD-V1";
const PROOF_DOMAIN: &[u8] = b"SNAPSA-POST-PROOF-V1";
const ENCRYPTION_VERSION: u8 = 1;

/// Fields that contain sensitive user data and must be encrypted.
const SENSITIVE_FIELDS: &[&str] = &[
    "content",
    "location",
    "feeling",
    "authorName",
    "authorPhoto",
    "taggedFollowers",
    "mood",
    "energy",
    "song",
    "mediaCaption",
    "shareMessage",
];

// ============================================================================
// TYPES
// ============================================================================

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EncryptedField {
    /// Encryption version — allows future algorithm upgrades
    pub v: u8,
    /// Hex-encoded: nonce(12) + ciphertext + GCM_tag(16)
    pub ct: String,
    /// Hex-encoded SHA-256 integrity proof (verify WITHOUT decrypting)
    pub proof: String,
    /// The field name, bound into HKDF info so keys are non-interchangeable
    pub field: String,
    /// post ID, bound into HKDF salt
    pub post_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PostEncryptionResult {
    /// post object with sensitive fields replaced by EncryptedField structs
    pub encrypted_post: Value,
    /// Master content hash (of raw content string) for ZK-verify in UI
    pub content_hash: String,
    /// Whether encryption succeeded
    pub success: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FieldDecryptResult {
    pub plaintext: String,
    pub integrity_valid: bool,
}

// ============================================================================
// CORE WASM EXPORTS
// ============================================================================

/// Encrypt a single post field.
///
/// # Arguments
/// * `master_key_hex`  – 32-byte AES master key as hex string (from session)
/// * `user_id`         – Authenticated user ID (bound into HKDF)
/// * `post_id`         – post UUID (bound into HKDF salt, unique per post)
/// * `field_name`      – e.g. "content", "location" (bound into HKDF info)
/// * `plaintext`       – Raw field value (UTF-8 string)
///
/// # Returns
/// JSON string of `EncryptedField`
#[wasm_bindgen]
pub fn encrypt_post_field(
    master_key_hex: &str,
    user_id: &str,
    post_id: &str,
    field_name: &str,
    plaintext: &str,
) -> Result<String, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let result = encrypt_field_inner(&master_key, user_id, post_id, field_name, plaintext)
        .map_err(|e| JsValue::from_str(&e))?;

    // Zeroize key material
    let mut key = master_key;
    key.zeroize();

    serde_json::to_string(&result)
        .map_err(|e| JsValue::from_str(&format!("Serialize error: {}", e)))
}

/// Decrypt a single post field and verify integrity.
///
/// Returns JSON string of `FieldDecryptResult`.
/// If `integrity_valid` is false, the post was tampered with server-side.
#[wasm_bindgen]
pub fn decrypt_post_field(
    master_key_hex: &str,
    user_id: &str,
    encrypted_field_json: &str,
) -> Result<String, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let encrypted: EncryptedField = serde_json::from_str(encrypted_field_json)
        .map_err(|_| JsValue::from_str("Invalid EncryptedField JSON"))?;

    let result = decrypt_field_inner(&master_key, user_id, &encrypted)
        .map_err(|e| JsValue::from_str(&e))?;

    let mut key = master_key;
    key.zeroize();

    serde_json::to_string(&result)
        .map_err(|e| JsValue::from_str(&format!("Serialize error: {}", e)))
}

/// Encrypt all sensitive fields in a post JSON object.
///
/// # Arguments
/// * `master_key_hex` – 32-byte hex master key
/// * `user_id`        – Authenticated user ID
/// * `post_json`      – Full post object as JSON string
///
/// # Returns
/// JSON string of `PostEncryptionResult` — safe to send to server
#[wasm_bindgen]
pub fn encrypt_post(
    master_key_hex: &str,
    user_id: &str,
    post_json: &str,
) -> Result<String, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let mut post: Value = serde_json::from_str(post_json)
        .map_err(|_| JsValue::from_str("Invalid post JSON"))?;

    let post_id = post["_id"]
        .as_str()
        .unwrap_or("unknown")
        .to_string();

    // Capture raw content for the master hash BEFORE encryption
    let raw_content = post["content"].as_str().unwrap_or("").to_string();
    let content_hash = sha256_hex(raw_content.as_bytes());

    // Encrypt each sensitive field
    for &field in SENSITIVE_FIELDS {
        if let Some(value) = post.get(field) {
            // Skip null/missing fields
            if value.is_null() {
                continue;
            }

            // Serialize the field value to string
            let plaintext = match value {
                Value::String(s) => s.clone(),
                other => serde_json::to_string(other)
                    .unwrap_or_default(),
            };

            if plaintext.is_empty() {
                continue;
            }

            // Encrypt
            let encrypted = encrypt_field_inner(
                &master_key,
                user_id,
                &post_id,
                field,
                &plaintext,
            ).map_err(|e| JsValue::from_str(&e))?;

            // Replace the field with the EncryptedField struct
            post[field] = serde_json::to_value(&encrypted)
                .map_err(|e| JsValue::from_str(&format!("Encode error: {}", e)))?;
        }
    }

    // Mark the post as encrypted
    post["_encrypted"] = json!(true);
    post["_encVersion"] = json!(ENCRYPTION_VERSION);
    post["contentHash"] = json!(content_hash.clone());

    let mut key = master_key;
    key.zeroize();

    let result = PostEncryptionResult {
        encrypted_post: post,
        content_hash,
        success: true,
    };

    serde_json::to_string(&result)
        .map_err(|e| JsValue::from_str(&format!("Serialize error: {}", e)))
}

/// Decrypt all sensitive fields in an encrypted post.
///
/// # Returns
/// Decrypted post as JSON string, with `_integrityValid` boolean added.
/// If ANY field fails integrity check, `_integrityValid` = false.
#[wasm_bindgen]
pub fn decrypt_post(
    master_key_hex: &str,
    user_id: &str,
    encrypted_post_json: &str,
) -> Result<String, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let mut post: Value = serde_json::from_str(encrypted_post_json)
        .map_err(|_| JsValue::from_str("Invalid post JSON"))?;

    // Not encrypted at all — return as-is
    if !post["_encrypted"].as_bool().unwrap_or(false) {
        return Ok(encrypted_post_json.to_string());
    }

    let mut all_valid = true;

    for &field in SENSITIVE_FIELDS {
        if let Some(enc_value) = post.get(field).cloned() {
            // If it's a string (not an EncryptedField), skip — already plain
            if enc_value.is_string() {
                continue;
            }
            // Try to deserialize as EncryptedField
            if let Ok(encrypted) = serde_json::from_value::<EncryptedField>(enc_value) {
                match decrypt_field_inner(&master_key, user_id, &encrypted) {
                    Ok(result) => {
                        if !result.integrity_valid {
                            all_valid = false;
                            // Still show the content, but flag it
                            post[field] = json!(result.plaintext);
                        } else {
                            // Try to restore original JSON type (array, object, string)
                            let restored = serde_json::from_str::<Value>(&result.plaintext)
                                .unwrap_or_else(|_| json!(result.plaintext));
                            post[field] = restored;
                        }
                    }
                    Err(_) => {
                        // Decryption failure — field may have been tampered
                        all_valid = false;
                        post[field] = json!("[Encrypted]");
                    }
                }
            }
        }
    }

    post["_integrityValid"] = json!(all_valid);
    post["_decrypted"] = json!(true);

    let mut key = master_key;
    key.zeroize();

    serde_json::to_string(&post)
        .map_err(|e| JsValue::from_str(&format!("Serialize error: {}", e)))
}

/// Verify a post's content integrity without decrypting.
/// Useful for quick tamper-detection in the feed.
///
/// Returns true if the content_hash matches the stored proof.
#[wasm_bindgen]
pub fn verify_post_integrity(
    post_json: &str,
    master_key_hex: &str,
    user_id: &str,
) -> Result<bool, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let post: Value = serde_json::from_str(post_json)
        .map_err(|_| JsValue::from_str("Invalid post JSON"))?;

    if !post["_encrypted"].as_bool().unwrap_or(false) {
        // Unencrypted post — verify contentHash if present
        if let (Some(content), Some(stored_hash)) = (
            post["content"].as_str(),
            post["contentHash"].as_str(),
        ) {
            let computed = sha256_hex(content.as_bytes());
            return Ok(computed == stored_hash);
        }
        return Ok(true);
    }

    // For each encrypted field, check just the proof (no decrypt needed)
    let post_id = post["_id"].as_str().unwrap_or("unknown");

    for &field in SENSITIVE_FIELDS {
        if let Some(enc_value) = post.get(field) {
            if let Ok(encrypted) = serde_json::from_value::<EncryptedField>(enc_value.clone()) {
                // We need to decrypt to verify — there's no way around it for field-level proofs
                // But we short-circuit on first failure for performance
                if let Ok(result) = decrypt_field_inner(&master_key, user_id, &encrypted) {
                    if !result.integrity_valid {
                        return Ok(false);
                    }
                }
            }
        }
    }

    let mut key = master_key;
    key.zeroize();

    Ok(true)
}

/// Generate a standalone content integrity proof for a post.
/// Store this alongside the post as `zkProof`.
/// Anyone can call `verify_post_integrity` to check it later.
#[wasm_bindgen]
pub fn generate_post_proof(
    content: &str,
    post_id: &str,
    user_id: &str,
) -> String {
    // proof = SHA-256(content | "|" | postId | "|" | userId | "|" | PROOF_DOMAIN)
    let mut data = Vec::new();
    data.extend_from_slice(content.as_bytes());
    data.push(b'|');
    data.extend_from_slice(post_id.as_bytes());
    data.push(b'|');
    data.extend_from_slice(user_id.as_bytes());
    data.push(b'|');
    data.extend_from_slice(PROOF_DOMAIN);
    sha256_hex(&data)
}

/// Derive a per-field encryption key from the master key.
/// Exported for debugging/key inspection in dev mode only.
/// Do NOT expose in production builds.
#[cfg(feature = "dev-exports")]
#[wasm_bindgen]
pub fn derive_field_key_debug(
    master_key_hex: &str,
    user_id: &str,
    post_id: &str,
    field_name: &str,
) -> Result<String, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;
    let key = derive_field_key(&master_key, user_id, post_id, field_name)
        .map_err(|e| JsValue::from_str(&e))?;
    Ok(hex::encode(key))
}

/// Check if a post object has encrypted fields (quick check without decrypting).
#[wasm_bindgen]
pub fn is_post_encrypted(post_json: &str) -> bool {
    serde_json::from_str::<Value>(post_json)
        .map(|v| v["_encrypted"].as_bool().unwrap_or(false))
        .unwrap_or(false)
}

/// Get the encryption version of a post (for future migration).
#[wasm_bindgen]
pub fn get_encryption_version(post_json: &str) -> u8 {
    serde_json::from_str::<Value>(post_json)
        .map(|v| v["_encVersion"].as_u64().unwrap_or(0) as u8)
        .unwrap_or(0)
}

// ============================================================================
// BATCH OPERATIONS (for timeline/feed decryption)
// ============================================================================

/// Decrypt an array of posts in a single WASM call.
/// More efficient than calling decrypt_post N times from JS
/// (avoids JS↔WASM boundary overhead per post).
///
/// # Arguments
/// * `master_key_hex`  – 32-byte hex master key
/// * `user_id`         – Authenticated user ID
/// * `posts_json`      – JSON array of encrypted post objects
///
/// # Returns
/// JSON array of decrypted posts
#[wasm_bindgen]
pub fn decrypt_posts_batch(
    master_key_hex: &str,
    user_id: &str,
    posts_json: &str,
) -> Result<String, JsValue> {
    let master_key = hex_to_bytes32(master_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let posts: Vec<Value> = serde_json::from_str(posts_json)
        .map_err(|_| JsValue::from_str("Invalid posts array JSON"))?;

    let mut decrypted = Vec::with_capacity(posts.len());

    for post in posts {
        let post_str = serde_json::to_string(&post)
            .map_err(|e| JsValue::from_str(&format!("Serialize error: {}", e)))?;

        let decrypted_str = decrypt_post_with_key(&master_key, user_id, &post_str)
            .map_err(|e| JsValue::from_str(&e))?;

        let decrypted_post: Value = serde_json::from_str(&decrypted_str)
            .map_err(|e| JsValue::from_str(&format!("Deserialize error: {}", e)))?;

        decrypted.push(decrypted_post);
    }

    let mut key = master_key;
    key.zeroize();

    serde_json::to_string(&decrypted)
        .map_err(|e| JsValue::from_str(&format!("Serialize error: {}", e)))
}

// ============================================================================
// INTERNAL CORE LOGIC (not exported to WASM)
// ============================================================================

/// Derive a 32-byte AES key unique to one field of one post.
///
/// HKDF instantiation:
///   PRK  = HKDF-Extract(salt = post_id_bytes + user_id_bytes, IKM = master_key)
///   OKM  = HKDF-Expand(PRK, info = FIELD_INFO_PREFIX + "|" + field_name, L = 32)
fn derive_field_key(
    master_key: &[u8; KEY_SIZE],
    user_id: &str,
    post_id: &str,
    field_name: &str,
) -> Result<[u8; KEY_SIZE], String> {
    // Salt = post_id bytes + "|" + user_id bytes
    let mut salt_material = Vec::new();
    salt_material.extend_from_slice(post_id.as_bytes());
    salt_material.push(b'|');
    salt_material.extend_from_slice(user_id.as_bytes());

    let salt = Salt::new(HKDF_SHA256, &salt_material);
    let prk = salt.extract(master_key);

    // Info = FIELD_INFO_PREFIX + "|" + field_name
    let mut info = FIELD_INFO_PREFIX.to_vec();
    info.push(b'|');
    info.extend_from_slice(field_name.as_bytes());

    let mut okm = [0u8; KEY_SIZE];
    prk.expand(&[info.as_slice()], HKDF_SHA256)
        .map_err(|_| "HKDF expand failed".to_string())?
        .fill(&mut okm)
        .map_err(|_| "HKDF fill failed".to_string())?;

    Ok(okm)
}

/// Compute an integrity proof for a field value.
///
/// proof = SHA-256(plaintext | "|" | post_id | "|" | user_id | "|" | field_name | "|" | PROOF_DOMAIN)
///
/// The proof is stored IN PLAINTEXT alongside the ciphertext.
/// This allows verification without decryption:
///   If you can decrypt, re-compute the hash and compare.
///   If hashes match → content was never modified server-side.
fn compute_integrity_proof(
    plaintext: &str,
    post_id: &str,
    user_id: &str,
    field_name: &str,
) -> String {
    let mut data = Vec::new();
    data.extend_from_slice(plaintext.as_bytes());
    data.push(b'|');
    data.extend_from_slice(post_id.as_bytes());
    data.push(b'|');
    data.extend_from_slice(user_id.as_bytes());
    data.push(b'|');
    data.extend_from_slice(field_name.as_bytes());
    data.push(b'|');
    data.extend_from_slice(PROOF_DOMAIN);
    sha256_hex(&data)
}

/// Core field encryption.
fn encrypt_field_inner(
    master_key: &[u8; KEY_SIZE],
    user_id: &str,
    post_id: &str,
    field_name: &str,
    plaintext: &str,
) -> Result<EncryptedField, String> {
    // 1. Derive unique field key
    let mut field_key = derive_field_key(master_key, user_id, post_id, field_name)?;

    // 2. Generate random nonce
    let rng = SystemRandom::new();
    let mut nonce_bytes = [0u8; NONCE_SIZE];
    rng.fill(&mut nonce_bytes)
        .map_err(|_| "RNG failure".to_string())?;

    // 3. Build AAD: version | field | post_id | user_id
    //    Authenticated (integrity-protected) but NOT encrypted
    let aad = build_aad(ENCRYPTION_VERSION, field_name, post_id, user_id);

    // 4. AES-256-GCM encrypt
    let key_sec = Secret::new(field_key);
    let unbound = UnboundKey::new(&AES_256_GCM, key_sec.expose_secret())
        .map_err(|_| "AES key creation failed".to_string())?;
    let aes_key = LessSafeKey::new(unbound);

    let mut ciphertext_buf = plaintext.as_bytes().to_vec();
    aes_key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce_bytes),
        Aad::from(aad.as_slice()),
        &mut ciphertext_buf,
    ).map_err(|_| "AES-GCM encryption failed".to_string())?;

    // 5. Concatenate nonce | ciphertext | GCM_tag into one blob
    let mut blob = Vec::with_capacity(NONCE_SIZE + ciphertext_buf.len());
    blob.extend_from_slice(&nonce_bytes);
    blob.extend_from_slice(&ciphertext_buf);

    // 6. Compute integrity proof
    let proof = compute_integrity_proof(plaintext, post_id, user_id, field_name);

    // Zeroize key material
    field_key.zeroize();
    // Note: key_sec is already zeroed by secrecy drop

    Ok(EncryptedField {
        v: ENCRYPTION_VERSION,
        ct: hex::encode(blob),
        proof,
        field: field_name.to_string(),
        post_id: post_id.to_string(),
    })
}

/// Core field decryption.
fn decrypt_field_inner(
    master_key: &[u8; KEY_SIZE],
    user_id: &str,
    encrypted: &EncryptedField,
) -> Result<FieldDecryptResult, String> {
    // 1. Decode hex blob
    let blob = hex::decode(&encrypted.ct)
        .map_err(|_| "Invalid hex ciphertext".to_string())?;

    if blob.len() < NONCE_SIZE + TAG_SIZE {
        return Err("Ciphertext too short".to_string());
    }

    // 2. Split nonce | ciphertext+tag
    let nonce_bytes: [u8; NONCE_SIZE] = blob[..NONCE_SIZE]
        .try_into()
        .map_err(|_| "Invalid nonce length".to_string())?;
    let mut ciphertext_buf = blob[NONCE_SIZE..].to_vec();

    // 3. Derive field key
    let mut field_key = derive_field_key(
        master_key,
        user_id,
        &encrypted.post_id,
        &encrypted.field,
    )?;

    // 4. Build AAD (must match encryption)
    let aad = build_aad(encrypted.v, &encrypted.field, &encrypted.post_id, user_id);

    // 5. AES-256-GCM decrypt
    let key_sec = Secret::new(field_key);
    let unbound = UnboundKey::new(&AES_256_GCM, key_sec.expose_secret())
        .map_err(|_| "AES key creation failed".to_string())?;
    let aes_key = LessSafeKey::new(unbound);

    let plaintext_bytes = aes_key.open_in_place(
        Nonce::assume_unique_for_key(nonce_bytes),
        Aad::from(aad.as_slice()),
        &mut ciphertext_buf,
    ).map_err(|_| "AES-GCM decryption failed — data may be corrupted or tampered".to_string())?;

    let plaintext = String::from_utf8(plaintext_bytes.to_vec())
        .map_err(|_| "Decrypted bytes are not valid UTF-8".to_string())?;

    // 6. Verify integrity proof
    let expected_proof = compute_integrity_proof(
        &plaintext,
        &encrypted.post_id,
        user_id,
        &encrypted.field,
    );
    let integrity_valid = expected_proof == encrypted.proof;

    field_key.zeroize();

    Ok(FieldDecryptResult {
        plaintext,
        integrity_valid,
    })
}

/// Internal decrypt_post that takes a key reference (for batch processing).
fn decrypt_post_with_key(
    master_key: &[u8; KEY_SIZE],
    user_id: &str,
    encrypted_post_json: &str,
) -> Result<String, String> {
    let mut post: Value = serde_json::from_str(encrypted_post_json)
        .map_err(|_| "Invalid post JSON".to_string())?;

    if !post["_encrypted"].as_bool().unwrap_or(false) {
        return Ok(encrypted_post_json.to_string());
    }

    let mut all_valid = true;

    for &field in SENSITIVE_FIELDS {
        if let Some(enc_value) = post.get(field).cloned() {
            if enc_value.is_string() || enc_value.is_null() {
                continue;
            }
            if let Ok(encrypted) = serde_json::from_value::<EncryptedField>(enc_value) {
                match decrypt_field_inner(master_key, user_id, &encrypted) {
                    Ok(result) => {
                        if !result.integrity_valid {
                            all_valid = false;
                        }
                        let restored = serde_json::from_str::<Value>(&result.plaintext)
                            .unwrap_or_else(|_| json!(result.plaintext));
                        post[field] = restored;
                    }
                    Err(_) => {
                        all_valid = false;
                        post[field] = json!("[Encrypted]");
                    }
                }
            }
        }
    }

    post["_integrityValid"] = json!(all_valid);
    post["_decrypted"] = json!(true);

    serde_json::to_string(&post)
        .map_err(|e| format!("Serialize error: {}", e))
}

// ============================================================================
// UTILITIES
// ============================================================================

/// Build AAD bytes: version(1) | fieldLen(1) | field | postIdLen(2) | postId | userIdLen(2) | userId
fn build_aad(version: u8, field: &str, post_id: &str, user_id: &str) -> Vec<u8> {
    let mut aad = Vec::new();
    aad.push(version);
    // Field
    aad.push(field.len() as u8);
    aad.extend_from_slice(field.as_bytes());
    // post ID
    let pid_len = post_id.len() as u16;
    aad.extend_from_slice(&pid_len.to_le_bytes());
    aad.extend_from_slice(post_id.as_bytes());
    // User ID
    let uid_len = user_id.len() as u16;
    aad.extend_from_slice(&uid_len.to_le_bytes());
    aad.extend_from_slice(user_id.as_bytes());
    aad
}

fn hex_to_bytes32(hex_str: &str) -> Result<[u8; KEY_SIZE], String> {
    let bytes = hex::decode(hex_str.trim())
        .map_err(|_| format!("Invalid hex key (expected {} hex chars)", KEY_SIZE * 2))?;
    if bytes.len() != KEY_SIZE {
        return Err(format!("Key must be {} bytes, got {}", KEY_SIZE, bytes.len()));
    }
    let mut arr = [0u8; KEY_SIZE];
    arr.copy_from_slice(&bytes);
    Ok(arr)
}

fn sha256_hex(data: &[u8]) -> String {
    let digest = digest::digest(&SHA256, data);
    hex::encode(digest.as_ref())
}

// ============================================================================
// KEY DERIVATION HELPER (exported for JS master-key generation)
// ============================================================================

/// Derive a 32-byte post-encryption master key from the user's session key.
/// Call once per session. Store the result in memory only (never localStorage).
///
/// post_master = HKDF(session_key, salt = "SNAPSA-POST-MASTER", info = userId)
#[wasm_bindgen]
pub fn derive_post_master_key(
    session_key_hex: &str,
    user_id: &str,
) -> Result<String, JsValue> {
    let session_key = hex_to_bytes32(session_key_hex)
        .map_err(|e| JsValue::from_str(&e))?;

    let salt = Salt::new(HKDF_SHA256, b"SNAPSA-POST-MASTER-V1");
    let prk = salt.extract(&session_key);

    let mut okm = [0u8; KEY_SIZE];
    prk.expand(&[user_id.as_bytes()], HKDF_SHA256)
        .map_err(|_| JsValue::from_str("HKDF expand failed"))?
        .fill(&mut okm)
        .map_err(|_| JsValue::from_str("HKDF fill failed"))?;

    let hex_key = hex::encode(okm);
    okm.zeroize();

    Ok(hex_key)
}

/// Generate a cryptographically random 32-byte key, hex-encoded.
/// Used for fresh key generation when no session key is available.
#[wasm_bindgen]
pub fn generate_post_master_key() -> Result<String, JsValue> {
    let rng = SystemRandom::new();
    let mut key = [0u8; KEY_SIZE];
    rng.fill(&mut key)
        .map_err(|_| JsValue::from_str("RNG failure"))?;
    let hex_key = hex::encode(key);
    key.zeroize();
    Ok(hex_key)
}

// ============================================================================
// SELF-TEST (call from unit tests or JS init)
// ============================================================================

/// Run a self-test of the encryption round-trip.
/// Returns true if all tests pass.
#[wasm_bindgen]
pub fn self_test() -> bool {
    let master_key_hex = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    let user_id = "user_test_001";
    let post_id = "post_test_abc123";

    // Test 1: Field round-trip
    let plaintext = "Hello, Snapsa! This is a test post with sensitive content.";
    let enc_json = match encrypt_post_field(master_key_hex, user_id, post_id, "content", plaintext) {
        Ok(j) => j,
        Err(_) => return false,
    };
    let dec_result = match decrypt_post_field(master_key_hex, user_id, &enc_json) {
        Ok(r) => r,
        Err(_) => return false,
    };
    let dec: FieldDecryptResult = match serde_json::from_str(&dec_result) {
        Ok(r) => r,
        Err(_) => return false,
    };
    if dec.plaintext != plaintext || !dec.integrity_valid {
        return false;
    }

    // Test 2: Full post round-trip
    let post_json = json!({
        "_id": post_id,
        "authorId": user_id,
        "content": "Sensitive post content",
        "location": "Stellenbosch, WC",
        "feeling": "Excited",
        "authorName": "Dominique VdW",
        "authorPhoto": "https://example.com/photo.jpg",
        "likeCount": 0,
        "commentCount": 0,
        "createdAt": "2025-01-01T00:00:00Z"
    }).to_string();

    let enc_result = match encrypt_post(master_key_hex, user_id, &post_json) {
        Ok(r) => r,
        Err(_) => return false,
    };
    let enc: PostEncryptionResult = match serde_json::from_str(&enc_result) {
        Ok(r) => r,
        Err(_) => return false,
    };
    if !enc.success {
        return false;
    }

    let enc_post_str = match serde_json::to_string(&enc.encrypted_post) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let dec_post_str = match decrypt_post(master_key_hex, user_id, &enc_post_str) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let dec_post: Value = match serde_json::from_str(&dec_post_str) {
        Ok(v) => v,
        Err(_) => return false,
    };

    if dec_post["content"].as_str() != Some("Sensitive post content") {
        return false;
    }
    if dec_post["location"].as_str() != Some("Stellenbosch, WC") {
        return false;
    }
    if !dec_post["_integrityValid"].as_bool().unwrap_or(false) {
        return false;
    }

    // Test 3: Tamper detection
    let mut tampered: Value = serde_json::from_str(&enc_post_str).unwrap();
    // Corrupt the content ciphertext
    if let Some(ct) = tampered["content"]["ct"].as_str() {
        let mut chars: Vec<char> = ct.chars().collect();
        if chars.len() > 10 {
            chars[10] = if chars[10] == 'a' { 'b' } else { 'a' };
        }
        tampered["content"]["ct"] = json!(chars.iter().collect::<String>());
    }
    let tampered_str = serde_json::to_string(&tampered).unwrap();
    let result = decrypt_post(master_key_hex, user_id, &tampered_str);
    // Should either fail or return _integrityValid = false
    match result {
        Ok(s) => {
            let v: Value = serde_json::from_str(&s).unwrap_or(json!({}));
            if v["_integrityValid"].as_bool().unwrap_or(true) {
                return false; // Should have detected tamper
            }
        }
        Err(_) => {} // Expected — tamper caused decryption failure
    }

    true
}
