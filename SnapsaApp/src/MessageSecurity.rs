// ============================================================================
// SNAPSA MESSAGE SECURITY 
// ============================================================================


use ring::{
    aead::{self, Aad, LessSafeKey, Nonce, UnboundKey},
    hkdf::{Salt, HKDF_SHA256},
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use wasm_bindgen::prelude::*;
use zeroize::Zeroize;

pub type Result<T, E = String> = std::result::Result<T, E>;

const KEY_LEN: usize = 32;
const NONCE_LEN: usize = 12;
const HEADER_LEN: usize = 8 + NONCE_LEN; // index || nonce
const PLAINTEXT_BLOCK: usize = 4096;      // fixed-size padding target (includes 4-byte length)
const MAX_SKIP: u64 = 2000;               // max keys we will derive for a gap
const AUTH_TTL_SECS: u64 = 300;

// ============================================================================
// PADDING (fixed-size, length-prefixed)
// ============================================================================

fn pad(plaintext: &[u8]) -> Result<Vec<u8>> {
    if plaintext.len() > PLAINTEXT_BLOCK - 4 {
        return Err(format!("Message too large: {} bytes (max {})", plaintext.len(), PLAINTEXT_BLOCK - 4));
    }
    let mut out = vec![0u8; PLAINTEXT_BLOCK];
    out[0..4].copy_from_slice(&(plaintext.len() as u32).to_le_bytes());
    out[4..4 + plaintext.len()].copy_from_slice(plaintext);
    Ok(out)
}

fn unpad(padded: &[u8]) -> Result<Vec<u8>> {
    if padded.len() < 4 {
        return Err("Invalid padding".into());
    }
    let len = u32::from_le_bytes(padded[0..4].try_into().unwrap()) as usize;
    if len + 4 > padded.len() {
        return Err("Padding mismatch".into());
    }
    Ok(padded[4..4 + len].to_vec())
}

// ============================================================================
// KEY SCHEDULE
// ============================================================================

fn hkdf_expand<const N: usize>(ikm: &[u8], info: &[u8]) -> [u8; N] {
    let salt = Salt::new(HKDF_SHA256, b"SNAPSA-MSG-V2");
    let prk = salt.extract(ikm);
    let mut out = [0u8; N];
    prk.expand(&[info], HKDF_SHA256)
        .expect("HKDF expand")
        .fill(&mut out)
        .expect("HKDF fill");
    out
}

/// One direction of a session. Advances in lockstep with the peer that reads it.
#[derive(Serialize, Deserialize)]
struct Chain {
    chain_key: [u8; KEY_LEN],
    /// Index of the next message key this chain will produce or consume.
    next_index: u64,
    /// Keys for indices we skipped over, waiting for late-arriving messages.
    skipped: BTreeMap<u64, [u8; KEY_LEN]>,
}

impl Chain {
    fn new(chain_key: [u8; KEY_LEN]) -> Self {
        Self { chain_key, next_index: 0, skipped: BTreeMap::new() }
    }

    /// Message key for the current chain key, then step the chain.
    fn step(&mut self) -> [u8; KEY_LEN] {
        let mk: [u8; KEY_LEN] = hkdf_expand(&self.chain_key, b"MSG-KEY");
        let next: [u8; KEY_LEN] = hkdf_expand(&self.chain_key, b"CHAIN-NEXT");
        self.chain_key.zeroize();
        self.chain_key = next;
        self.next_index += 1;
        mk
    }

    /// Key for a given index. Fills skipped keys for gaps, consumes stored keys for late messages.
    fn key_for(&mut self, idx: u64) -> Result<[u8; KEY_LEN]> {
        if idx < self.next_index {
            return self.skipped.remove(&idx).ok_or_else(|| "Message key already used or unknown".to_string());
        }
        if idx - self.next_index > MAX_SKIP {
            return Err("Too many skipped messages".into());
        }
        while self.next_index < idx {
            let mk = self.step();
            self.skipped.insert(self.next_index - 1, mk);
        }
        Ok(self.step())
    }
}

impl Drop for Chain {
    fn drop(&mut self) {
        self.chain_key.zeroize();
        for k in self.skipped.values_mut() {
            k.zeroize();
        }
    }
}

// ============================================================================
// SESSION
// ============================================================================

#[derive(Serialize, Deserialize)]
struct Session {
    send: Chain,
    recv: Chain,
    /// Unix seconds of last verified auth. Encrypt and decrypt refuse after the TTL.
    last_verified: u64,
}

fn now_secs() -> u64 {
    (js_sys::Date::now() / 1000.0) as u64
}

impl Session {
    /// Initiator and responder derive mirror-image chains, so A's send chain is B's receive chain.
    fn new(root: &[u8; KEY_LEN], is_initiator: bool) -> Self {
        let i2r: [u8; KEY_LEN] = hkdf_expand(root, b"CHAIN/initiator->responder");
        let r2i: [u8; KEY_LEN] = hkdf_expand(root, b"CHAIN/responder->initiator");
        let (send, recv) = if is_initiator { (i2r, r2i) } else { (r2i, i2r) };
        Self {
            send: Chain::new(send),
            recv: Chain::new(recv),
            last_verified: now_secs(),
        }
    }

    fn check_auth(&self) -> Result<()> {
        if now_secs().saturating_sub(self.last_verified) > AUTH_TTL_SECS {
            return Err("Authentication expired".into());
        }
        Ok(())
    }

    fn renew_auth(&mut self) {
        self.last_verified = now_secs();
    }

    /// Wire format: index (8, LE) || nonce (12) || AES-256-GCM(padded plaintext) with tag.
    /// AAD is index || caller aad, so the header cannot be altered.
    fn encrypt(&mut self, plaintext: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
        self.check_auth()?;
        let idx = self.send.next_index;
        let mk = self.send.step();
        let mut mk = mk;

        let nonce = random_nonce()?;
        let mut full_aad = idx.to_le_bytes().to_vec();
        full_aad.extend_from_slice(aad);

        let mut buf = pad(plaintext)?;
        let key = UnboundKey::new(&aead::AES_256_GCM, &mk).map_err(|_| "Key error".to_string())?;
        LessSafeKey::new(key)
            .seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(full_aad.as_slice()), &mut buf)
            .map_err(|_| "Encrypt failed".to_string())?;
        mk.zeroize();

        let mut out = Vec::with_capacity(HEADER_LEN + buf.len());
        out.extend_from_slice(&idx.to_le_bytes());
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&buf);
        Ok(out)
    }

    fn decrypt(&mut self, ciphertext: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
        self.check_auth()?;
        if ciphertext.len() < HEADER_LEN + aead::AES_256_GCM.tag_len() {
            return Err("Ciphertext too short".into());
        }
        let idx = u64::from_le_bytes(ciphertext[0..8].try_into().unwrap());
        let nonce: [u8; NONCE_LEN] = ciphertext[8..HEADER_LEN].try_into().unwrap();

        let mut mk = self.recv.key_for(idx)?;
        let mut full_aad = idx.to_le_bytes().to_vec();
        full_aad.extend_from_slice(aad);

        let mut data = ciphertext[HEADER_LEN..].to_vec();
        let result = UnboundKey::new(&aead::AES_256_GCM, &mk)
            .map_err(|_| "Key error".to_string())
            .and_then(|k| {
                LessSafeKey::new(k)
                    .open_in_place(Nonce::assume_unique_for_key(nonce), Aad::from(full_aad.as_slice()), &mut data)
                    .map(|p| p.to_vec())
                    .map_err(|_| "Decrypt failed".to_string())
            });
        mk.zeroize();
        data.zeroize();
        unpad(&result?)
    }
}

fn random_nonce() -> Result<[u8; NONCE_LEN]> {
    let mut n = [0u8; NONCE_LEN];
    SystemRandom::new().fill(&mut n).map_err(|_| "RNG failure".to_string())?;
    Ok(n)
}

// ============================================================================
// EPHEMERAL MESSAGES
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub enum DestructType {
    Timer { expires_at_ms: u64 },
    BurnAfterRead { max_views: u8 },
    Immediate { delay_ms: u32 },
    RemoteWipe,
    Persistent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EphemeralHeader {
    pub created_at_ms: u64,
    pub destruct_type: DestructType,
    pub screenshot_protection: bool,
    pub prevent_forward: bool,
    pub remote_wipe_token_hash: Option<[u8; 32]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EphemeralPayload {
    pub header: EphemeralHeader,
    pub inner_ciphertext: Vec<u8>,
    pub is_destroyed: bool,
}

#[derive(Serialize)]
pub struct ViewResponse {
    pub plaintext: Vec<u8>,
    pub screenshot_protection: bool,
    pub prevent_forward: bool,
    pub self_destructs_in_ms: Option<u64>,
    pub views_remaining: Option<u8>,
}

#[derive(Serialize)]
pub struct ScreenshotAlert {
    pub detected_at_ms: u64,
    pub total_attempts: u32,
    pub action: String,
    pub message_id: String,
}

struct EphemeralState {
    payload: EphemeralPayload,
    view_count: u8,
    first_viewed_at_ms: Option<u64>,
}

#[derive(Default)]
struct EphemeralRegistry {
    messages: HashMap<String, EphemeralState>,
    screenshot_attempts: HashMap<String, Vec<u64>>,
}

impl EphemeralRegistry {
    fn register(&mut self, message_id: String, payload: EphemeralPayload) {
        self.messages.insert(message_id, EphemeralState { payload, view_count: 0, first_viewed_at_ms: None });
    }

    fn is_expired(state: &EphemeralState, now: u64) -> bool {
        match &state.payload.header.destruct_type {
            DestructType::Timer { expires_at_ms } => now >= *expires_at_ms,
            DestructType::Immediate { delay_ms } => state
                .first_viewed_at_ms
                .map(|t| now >= t + *delay_ms as u64)
                .unwrap_or(false),
            DestructType::BurnAfterRead { max_views } => state.view_count >= *max_views,
            _ => false,
        }
    }

    fn attempt_view(&mut self, message_id: &str, now: u64) -> Result<ViewResponse> {
        let state = self.messages.get_mut(message_id).ok_or("MESSAGE_NOT_FOUND")?;
        if state.payload.is_destroyed {
            return Err("MESSAGE_DESTROYED".into());
        }
        if Self::is_expired(state, now) {
            state.payload.is_destroyed = true;
            state.payload.inner_ciphertext.zeroize();
            return Err("MESSAGE_EXPIRED".into());
        }

        state.view_count = state.view_count.saturating_add(1);
        state.first_viewed_at_ms.get_or_insert(now);

        let plaintext = state.payload.inner_ciphertext.clone();
        let destruct = state.payload.header.destruct_type.clone();
        let view_count = state.view_count;
        let first = state.first_viewed_at_ms;
        if Self::is_expired(state, now) {
            state.payload.is_destroyed = true;
            state.payload.inner_ciphertext.zeroize();
        }

        Ok(ViewResponse {
            plaintext,
            screenshot_protection: state.payload.header.screenshot_protection,
            prevent_forward: state.payload.header.prevent_forward,
            self_destructs_in_ms: match destruct {
                DestructType::Timer { expires_at_ms } => expires_at_ms.checked_sub(now),
                DestructType::Immediate { delay_ms } => first.map(|t| (delay_ms as u64).saturating_sub(now - t)),
                _ => None,
            },
            views_remaining: match destruct {
                DestructType::BurnAfterRead { max_views } => Some(max_views.saturating_sub(view_count)),
                _ => None,
            },
        })
    }

    /// Remote wipe needs the token issued at send time. Only its hash is stored here.
    fn remote_wipe(&mut self, message_id: &str, token: &str) -> Result<()> {
        let state = self.messages.get_mut(message_id).ok_or("MESSAGE_NOT_FOUND")?;
        if state.payload.header.destruct_type != DestructType::RemoteWipe {
            return Err("MESSAGE_NOT_WIPEABLE".into());
        }
        let expected = state.payload.header.remote_wipe_token_hash.ok_or("INVALID_WIPE_TOKEN")?;
        let got = sha256_32(token.as_bytes());
        if !constant_time_eq(&expected, &got) {
            return Err("INVALID_WIPE_TOKEN".into());
        }
        state.payload.is_destroyed = true;
        state.payload.inner_ciphertext.zeroize();
        Ok(())
    }

    fn report_screenshot(&mut self, message_id: &str, now: u64) -> Option<ScreenshotAlert> {
        let attempts = self.screenshot_attempts.entry(message_id.to_string()).or_default();
        attempts.push(now);
        let total = attempts.len() as u32;
        let state = self.messages.get_mut(message_id)?;
        if !state.payload.header.screenshot_protection {
            return None;
        }
        let action = if total >= 3 { "DESTROY_MESSAGE" } else { "WARN_USER" };
        if total >= 3 {
            state.payload.is_destroyed = true;
            state.payload.inner_ciphertext.zeroize();
        }
        Some(ScreenshotAlert {
            detected_at_ms: now,
            total_attempts: total,
            action: action.to_string(),
            message_id: message_id.to_string(),
        })
    }

    /// Drops destroyed and expired entries. Returns the ids removed.
    fn cleanup(&mut self, now: u64) -> Vec<String> {
        let mut removed = Vec::new();
        self.messages.retain(|id, st| {
            let gone = st.payload.is_destroyed || Self::is_expired(st, now);
            if gone {
                st.payload.inner_ciphertext.zeroize();
                removed.push(id.clone());
            }
            !gone
        });
        removed
    }
}

fn sha256_32(data: &[u8]) -> [u8; 32] {
    let d = ring::digest::digest(&ring::digest::SHA256, data);
    let mut out = [0u8; 32];
    out.copy_from_slice(d.as_ref());
    out
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

// ============================================================================
// JS-FACING API
// ============================================================================

#[wasm_bindgen]
pub struct SnapsaSecurity {
    sessions: HashMap<String, Session>,
    ephemerals: EphemeralRegistry,
}

#[wasm_bindgen]
impl SnapsaSecurity {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self { sessions: HashMap::new(), ephemerals: EphemeralRegistry::default() }
    }

    /// root_key: 32 bytes agreed out of band (e.g. from the key exchange).
    /// is_initiator: true for the side that opened the chat. The two sides must disagree.
    pub fn establish_session(&mut self, chat_id: String, root_key: Vec<u8>, is_initiator: bool) -> std::result::Result<(), JsValue> {
        let mut root = <[u8; KEY_LEN]>::try_from(root_key.as_slice())
            .map_err(|_| JsValue::from_str("root key must be 32 bytes"))?;
        let session = Session::new(&root, is_initiator);
        root.zeroize();
        self.sessions.insert(chat_id, session);
        Ok(())
    }

    /// Saves the session (both chains and any skipped keys) so it survives an app restart.
    /// The caller must keep these bytes ONLY in encrypted storage (the Snapsa Vault).
    pub fn export_session(&self, chat_id: String) -> std::result::Result<Vec<u8>, JsValue> {
        let s = self.sessions.get(&chat_id).ok_or_else(|| JsValue::from_str("No session for chat"))?;
        bincode::serialize(s).map_err(|e| JsValue::from_str(&format!("Serialize failed: {e}")))
    }

    /// Restores a session saved by export_session. Re-arms the auth TTL.
    pub fn import_session(&mut self, chat_id: String, data: Vec<u8>) -> std::result::Result<(), JsValue> {
        let mut s: Session = bincode::deserialize(&data)
            .map_err(|e| JsValue::from_str(&format!("Invalid session data: {e}")))?;
        s.last_verified = now_secs();
        self.sessions.insert(chat_id, s);
        Ok(())
    }

    pub fn has_session(&self, chat_id: String) -> bool {
        self.sessions.contains_key(&chat_id)
    }

    /// Next send index for a chat. Lets the UI show sync state.
    pub fn send_index(&self, chat_id: String) -> Option<f64> {
        self.sessions.get(&chat_id).map(|s| s.send.next_index as f64)
    }

    /// Call after a successful server-side sign-in to re-arm the auth TTL.
    pub fn renew_auth(&mut self, chat_id: String) -> std::result::Result<(), JsValue> {
        let s = self.sessions.get_mut(&chat_id).ok_or_else(|| JsValue::from_str("no session"))?;
        s.renew_auth();
        Ok(())
    }

    /// Removes the session and zeroizes its chains (Drop impl on Chain does the zeroizing).
    pub fn clear_session(&mut self, chat_id: String) {
        self.sessions.remove(&chat_id);
    }

    pub fn clear_all_sessions(&mut self) {
        self.sessions.clear();
        self.ephemerals = EphemeralRegistry::default();
    }

    pub fn encrypt(&mut self, chat_id: String, plaintext: Vec<u8>, aad: Vec<u8>) -> std::result::Result<Vec<u8>, JsValue> {
        let s = self.sessions.get_mut(&chat_id).ok_or_else(|| JsValue::from_str("No session for chat"))?;
        s.encrypt(&plaintext, &aad).map_err(|e| JsValue::from_str(&e))
    }

    pub fn decrypt(&mut self, chat_id: String, ciphertext: Vec<u8>, aad: Vec<u8>) -> std::result::Result<Vec<u8>, JsValue> {
        let s = self.sessions.get_mut(&chat_id).ok_or_else(|| JsValue::from_str("No session for chat"))?;
        s.decrypt(&ciphertext, &aad).map_err(|e| JsValue::from_str(&e))
    }

    /// Encrypts, then wraps in an ephemeral envelope. `wipe_token` is required when destruct_type is "wipe".
    /// Pass `wipe_token` (from generate_wipe_token) when destruct_type is "wipe". The server stores only its SHA-256.
    pub fn encrypt_ephemeral(
        &mut self,
        chat_id: String,
        plaintext: Vec<u8>,
        aad: Vec<u8>,
        destruct_type: String,
        param: f64,
        wipe_token: Option<String>,
        screenshot_protection: bool,
        prevent_forward: bool,
    ) -> std::result::Result<Vec<u8>, JsValue> {
        let s = self.sessions.get_mut(&chat_id).ok_or_else(|| JsValue::from_str("No session for chat"))?;
        let inner = s.encrypt(&plaintext, &aad).map_err(|e| JsValue::from_str(&e))?;
        let dtype = match destruct_type.as_str() {
            "timer" => DestructType::Timer { expires_at_ms: param as u64 },
            "burn" => DestructType::BurnAfterRead { max_views: param.clamp(1.0, 255.0) as u8 },
            "immediate" => DestructType::Immediate { delay_ms: param.clamp(0.0, u32::MAX as f64) as u32 },
            "wipe" => DestructType::RemoteWipe,
            "persistent" => DestructType::Persistent,
            _ => return Err(JsValue::from_str("Unknown destruct type")),
        };
        let payload = EphemeralPayload {
            header: EphemeralHeader {
                created_at_ms: now_ms(),
                destruct_type: dtype,
                screenshot_protection,
                prevent_forward,
                remote_wipe_token_hash: match wipe_token {
                    Some(t) => Some(sha256_32(t.as_bytes())),
                    None => None,
                },
            },
            inner_ciphertext: inner,
            is_destroyed: false,
        };
        bincode::serialize(&payload).map_err(|e| JsValue::from_str(&format!("Serialize failed: {e}")))
    }

    pub fn decrypt_ephemeral(&mut self, chat_id: String, envelope: Vec<u8>, aad: Vec<u8>) -> std::result::Result<Vec<u8>, JsValue> {
        let payload: EphemeralPayload = bincode::deserialize(&envelope)
            .map_err(|e| JsValue::from_str(&format!("Deserialize failed: {e}")))?;
        if payload.is_destroyed {
            return Err(JsValue::from_str("PAYLOAD_ALREADY_DESTROYED"));
        }
        let s = self.sessions.get_mut(&chat_id).ok_or_else(|| JsValue::from_str("No session for chat"))?;
        s.decrypt(&payload.inner_ciphertext, &aad).map_err(|e| JsValue::from_str(&e))
    }

    pub fn ephemeral_register(&mut self, message_id: String, envelope: Vec<u8>) -> std::result::Result<(), JsValue> {
        let payload: EphemeralPayload = bincode::deserialize(&envelope)
            .map_err(|e| JsValue::from_str(&format!("Invalid payload: {e}")))?;
        self.ephemerals.register(message_id, payload);
        Ok(())
    }

    pub fn ephemeral_attempt_view(&mut self, message_id: String) -> std::result::Result<JsValue, JsValue> {
        let resp = self.ephemerals.attempt_view(&message_id, now_ms()).map_err(|e| JsValue::from_str(&e))?;
        serde_wasm_bindgen::to_value(&resp).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn ephemeral_remote_wipe(&mut self, message_id: String, token: String) -> std::result::Result<(), JsValue> {
        self.ephemerals.remote_wipe(&message_id, &token).map_err(|e| JsValue::from_str(&e))
    }

    pub fn ephemeral_report_screenshot(&mut self, message_id: String) -> JsValue {
        match self.ephemerals.report_screenshot(&message_id, now_ms()) {
            Some(a) => serde_wasm_bindgen::to_value(&a).unwrap_or(JsValue::UNDEFINED),
            None => JsValue::UNDEFINED,
        }
    }

    pub fn ephemeral_is_destroyed(&self, message_id: String) -> bool {
        self.ephemerals.messages.get(&message_id).map(|s| s.payload.is_destroyed).unwrap_or(true)
    }

    pub fn ephemeral_cleanup(&mut self) -> JsValue {
        let removed = self.ephemerals.cleanup(now_ms());
        serde_wasm_bindgen::to_value(&removed).unwrap_or(JsValue::UNDEFINED)
    }
}

// ============================================================================
// UTILITIES
// ============================================================================

#[wasm_bindgen]
pub fn generate_root_key() -> std::result::Result<Vec<u8>, JsValue> {
    let mut key = vec![0u8; KEY_LEN];
    SystemRandom::new()
        .fill(&mut key)
        .map_err(|_| JsValue::from_str("RNG failure"))?;
    Ok(key)
}

/// Random 32-byte wipe token, hex. The sender keeps it. The server gets only its SHA-256.
#[wasm_bindgen]
pub fn generate_wipe_token() -> std::result::Result<String, JsValue> {
    let mut t = [0u8; 32];
    SystemRandom::new()
        .fill(&mut t)
        .map_err(|_| JsValue::from_str("RNG failure"))?;
    Ok(hex::encode(t))
}

#[wasm_bindgen]
pub fn validate_pin(pin: &str) -> std::result::Result<(), JsValue> {
    if !(4..=12).contains(&pin.len()) {
        return Err(JsValue::from_str("PIN must be 4-12 digits"));
    }
    if !pin.bytes().all(|b| b.is_ascii_digit()) {
        return Err(JsValue::from_str("PIN must be numeric"));
    }
    Ok(())
}

/// PBKDF2-HMAC-SHA256, 600k rounds, 32-byte output. Salt must be at least 16 random bytes.
#[wasm_bindgen]
pub fn derive_master_key(pin: &str, salt: Vec<u8>) -> std::result::Result<Vec<u8>, JsValue> {
    if salt.len() < 16 {
        return Err(JsValue::from_str("salt must be at least 16 bytes"));
    }
    let mut key = vec![0u8; KEY_LEN];
    ring::pbkdf2::derive(
        ring::pbkdf2::PBKDF2_HMAC_SHA256,
        std::num::NonZeroU32::new(600_000).unwrap(),
        &salt,
        pin.as_bytes(),
        &mut key,
    );
    Ok(key)
}

#[wasm_bindgen]
pub fn validate_file_size(size: u32) -> std::result::Result<(), JsValue> {
    if size > 10 * 1024 * 1024 {
        return Err(JsValue::from_str("File too large (max 10MB)"));
    }
    Ok(())
}

#[wasm_bindgen]
pub fn validate_recording_seconds(seconds: u32) -> std::result::Result<(), JsValue> {
    if seconds > 600 {
        return Err(JsValue::from_str("Recording too long (max 600s)"));
    }
    Ok(())
}

fn now_ms() -> u64 {
    js_sys::Date::now() as u64
}
