// ============================================================================
// SNAPSA ZK IDENTITY 
// ============================================================================

//
// Changes from the original:
//  * Poseidon round constants and MDS matrix are generated with the standard
//    Grain-LFSR procedure (no more all-zero constants).
//  * Login circuit binds the server challenge: `binding = Poseidon(seed, challenge)`
//    is a public input that the circuit constrains. Replaying a proof against a
//    different challenge fails.
//  * Hardcoded display-field key removed. Display fields are encrypted with a key
//    derived from the recovery seed (PBKDF2, separate salt), so the server and
//    other clients cannot read them.
//  * One witness encoding everywhere (little-endian chunks), one field-element
//    serialization (LE bytes -> hex) shared by prover and verifier.
//  * Nullifier is bound to domain + epoch as before.
//
// NOTE: the circuit changed, so proving/verifying keys must be regenerated
// (see keygen notes). Commitments changed too, so existing Snapsa native
// accounts created with the old build cannot sign in with the new build.

use ark_bn254::{Bn254, Fr};
use ark_crypto_primitives::sponge::{
    poseidon::{
        constraints::PoseidonSpongeVar, find_poseidon_ark_and_mds, PoseidonConfig, PoseidonSponge,
    },
    constraints::CryptographicSpongeVar,
    CryptographicSponge,
};
use ark_ff::{BigInteger, PrimeField};
use ark_groth16::{Groth16, Proof, ProvingKey, VerifyingKey};
use ark_r1cs_std::{alloc::AllocVar, eq::EqGadget, fields::fp::FpVar};
use ark_relations::{
    ns,
    r1cs::{ConstraintSynthesizer, ConstraintSystemRef, SynthesisError},
};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use ark_snark::SNARK;
use js_sys::Uint8Array;
use rand_chacha::{rand_core::SeedableRng, ChaCha20Rng};
use ring::{
    aead::{self, Aad, LessSafeKey, Nonce, UnboundKey},
    pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use std::num::NonZeroU32;
use std::sync::OnceLock;
use wasm_bindgen::prelude::*;

const PROVING_KEY_BYTES: &[u8] = include_bytes!("../keys/snapsa_proving_key.bin");
const VERIFYING_KEY_BYTES: &[u8] = include_bytes!("../keys/snapsa_identity_verifying_key.bin");
const LOGIN_PROVING_KEY_BYTES: &[u8] = include_bytes!("../keys/snapsa_login_proving_key.bin");
const LOGIN_VERIFYING_KEY_BYTES: &[u8] = include_bytes!("../keys/snapsa_login_verifying_key.bin");

// ============================================================================
// COMPILE-TIME CONSTANTS
// ============================================================================

pub const RECOVERY_STRING_LENGTH: usize = 64;
const CHUNK_SIZE: usize = 31; // 31 bytes always fit below the BN254 modulus
const MAX_PROFILE_SIZE: usize = 4096;
const PBKDF2_ITERATIONS: u32 = 600_000;
const SALT_LENGTH: usize = 32;
const IV_LENGTH: usize = 12;
const KEY_LENGTH: usize = 32;

pub const WITNESS_SIZE: usize = (RECOVERY_STRING_LENGTH + CHUNK_SIZE - 1) / CHUNK_SIZE; // 3

// Poseidon parameters (BN254 scalar field, width 3 = rate 2 + capacity 1)
const POSEIDON_FULL_ROUNDS: usize = 8;
const POSEIDON_PARTIAL_ROUNDS: usize = 31;
const POSEIDON_ALPHA: u64 = 5;
const POSEIDON_RATE: usize = 2;
const POSEIDON_CAPACITY: usize = 1;

pub const CHAR_SET: &[u8] =
    b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*()_+-=[]{}|;:,.<>?";

// Domain-separation labels for key derivation (never reused between purposes)
const LABEL_IDENTITY_KEY: &[u8] = b"snapsa/identity-key/v1";
const LABEL_DISPLAY_KEY: &[u8] = b"snapsa/display-key/v1";

// ============================================================================
// ERROR HANDLING
// ============================================================================

#[inline]
pub fn to_js_error<E: std::fmt::Display>(context: &str, err: E) -> JsValue {
    JsValue::from_str(&format!("ZK_ERROR[{}]: {}", context, err))
}

// ============================================================================
// POSEIDON PARAMETERS — generated, not hand-picked
// ============================================================================

/// Standard Poseidon parameters for the BN254 scalar field, generated with the
/// reference Grain LFSR procedure. Computed once per process.
pub fn poseidon_config() -> &'static PoseidonConfig<Fr> {
    static CONFIG: OnceLock<PoseidonConfig<Fr>> = OnceLock::new();
    CONFIG.get_or_init(|| {
        let (ark, mds) = find_poseidon_ark_and_mds::<Fr>(
            Fr::MODULUS_BIT_SIZE as u64,
            POSEIDON_RATE,
            POSEIDON_FULL_ROUNDS as u64,
            POSEIDON_PARTIAL_ROUNDS as u64,
            0,
        );
        PoseidonConfig::new(
            POSEIDON_FULL_ROUNDS,
            POSEIDON_PARTIAL_ROUNDS,
            POSEIDON_ALPHA,
            mds,
            ark,
            POSEIDON_RATE,
            POSEIDON_CAPACITY,
        )
    })
}

// ============================================================================
// FIELD ENCODING — single source of truth for prover and verifier
// ============================================================================

/// Seed -> witness field elements. Each 31-byte chunk is read little-endian.
pub fn seed_to_witness(seed: &[u8]) -> Result<Vec<Fr>, String> {
    if seed.len() != RECOVERY_STRING_LENGTH {
        return Err(format!(
            "Seed length must be {}, got {}",
            RECOVERY_STRING_LENGTH,
            seed.len()
        ));
    }
    let witness: Vec<Fr> = seed
        .chunks(CHUNK_SIZE)
        .map(Fr::from_le_bytes_mod_order)
        .collect();
    if witness.len() != WITNESS_SIZE {
        return Err("Witness size mismatch".into());
    }
    Ok(witness)
}

/// Field element -> 32-byte little-endian hex string (0x-prefixed).
pub fn fr_to_hex(x: &Fr) -> String {
    let mut bytes = x.into_bigint().to_bytes_le();
    bytes.resize(32, 0);
    format!("0x{}", hex::encode(bytes))
}

/// 0x-prefixed or bare hex (little-endian) -> field element. Rejects non-canonical input.
pub fn fr_from_hex(s: &str) -> Result<Fr, String> {
    let raw = hex::decode(s.trim_start_matches("0x")).map_err(|e| format!("bad hex: {e}"))?;
    if raw.len() > 32 {
        return Err("field element too long".into());
    }
    let fr = Fr::from_le_bytes_mod_order(&raw);
    // Reject encodings that were reduced mod p (non-canonical).
    let mut back = fr.into_bigint().to_bytes_le();
    back.resize(raw.len().max(back.len()), 0);
    let mut padded = raw.clone();
    padded.resize(back.len(), 0);
    if back != padded {
        return Err("non-canonical field element".into());
    }
    Ok(fr)
}

/// Challenge string -> field element, via SHA-256 truncated to 248 bits (always < p).
pub fn challenge_to_fr(challenge: &str) -> Fr {
    let digest = ring::digest::digest(&ring::digest::SHA256, challenge.as_bytes());
    Fr::from_le_bytes_mod_order(&digest.as_ref()[..31])
}

/// Domain string -> field element. Long domains are absorbed through Poseidon.
pub fn domain_to_fr(domain: &str) -> Fr {
    if domain.len() <= CHUNK_SIZE {
        return Fr::from_le_bytes_mod_order(domain.as_bytes());
    }
    let chunks: Vec<Fr> = domain
        .as_bytes()
        .chunks(CHUNK_SIZE)
        .map(Fr::from_le_bytes_mod_order)
        .collect();
    let mut sponge = PoseidonSponge::new(poseidon_config());
    sponge.absorb(&chunks);
    sponge.squeeze_field_elements(1)[0]
}

/// Native (out-of-circuit) helpers. These must match the in-circuit gadgets exactly.
pub fn commitment_native(witness: &[Fr]) -> Fr {
    let mut s = PoseidonSponge::new(poseidon_config());
    s.absorb(&witness);
    s.squeeze_field_elements(1)[0]
}

pub fn nullifier_native(witness: &[Fr], domain: Fr, epoch: Fr) -> Fr {
    let mut s = PoseidonSponge::new(poseidon_config());
    s.absorb(&witness);
    s.absorb(&vec![domain, epoch]);
    s.squeeze_field_elements(1)[0]
}

pub fn binding_native(witness: &[Fr], challenge: Fr) -> Fr {
    let mut s = PoseidonSponge::new(poseidon_config());
    s.absorb(&witness);
    s.absorb(&vec![challenge]);
    s.squeeze_field_elements(1)[0]
}

// ============================================================================
// CIRCUIT: IDENTITY CREATION (signup)
// public: commitment
// proves: commitment = Poseidon(seed)
// ============================================================================

#[derive(Clone)]
pub struct IdentityCircuit {
    pub seed_witness: Option<Vec<Fr>>,
    pub public_commitment: Option<Fr>,
}

impl ConstraintSynthesizer<Fr> for IdentityCircuit {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        let setup = cs.is_in_setup_mode();

        let commitment_var = FpVar::new_input(ns!(cs, "commitment"), || {
            if setup { Ok(Fr::from(0u64)) } else { self.public_commitment.ok_or(SynthesisError::AssignmentMissing) }
        })?;

        let witness_vars = Vec::<FpVar<Fr>>::new_witness(ns!(cs, "seed"), || {
            if setup { Ok(vec![Fr::from(0u64); WITNESS_SIZE]) }
            else { self.seed_witness.ok_or(SynthesisError::AssignmentMissing) }
        })?;
        if witness_vars.len() != WITNESS_SIZE {
            return Err(SynthesisError::Unsatisfiable);
        }

        let mut sponge = PoseidonSpongeVar::new(cs.clone(), poseidon_config());
        sponge.absorb(&witness_vars)?;
        let out = sponge.squeeze_field_elements(1)?;
        out[0].enforce_equal(&commitment_var)?;
        Ok(())
    }
}

// ============================================================================
// CIRCUIT: LOGIN
// public: commitment, nullifier, domain, epoch, challenge, binding
// proves:
//   commitment = Poseidon(seed)
//   nullifier  = Poseidon(seed, domain, epoch)      -- one login per domain/epoch
//   binding    = Poseidon(seed, challenge)          -- proof is tied to this challenge
// The challenge only has an effect because `binding` depends on it inside the
// circuit. Unconstrained public inputs are not bound by Groth16.
// ============================================================================

#[derive(Clone)]
pub struct LoginCircuit {
    pub seed_witness: Option<Vec<Fr>>,
    pub commitment: Option<Fr>,
    pub nullifier: Option<Fr>,
    pub domain: Option<Fr>,
    pub epoch: Option<Fr>,
    pub challenge: Option<Fr>,
    pub binding: Option<Fr>,
}

impl ConstraintSynthesizer<Fr> for LoginCircuit {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        let setup = cs.is_in_setup_mode();
        let pick = |v: Option<Fr>| -> Result<Fr, SynthesisError> {
            if setup { Ok(Fr::from(0u64)) } else { v.ok_or(SynthesisError::AssignmentMissing) }
        };

        let commitment_var = FpVar::new_input(ns!(cs, "commitment"), || pick(self.commitment))?;
        let nullifier_var = FpVar::new_input(ns!(cs, "nullifier"), || pick(self.nullifier))?;
        let domain_var = FpVar::new_input(ns!(cs, "domain"), || pick(self.domain))?;
        let epoch_var = FpVar::new_input(ns!(cs, "epoch"), || pick(self.epoch))?;
        let challenge_var = FpVar::new_input(ns!(cs, "challenge"), || pick(self.challenge))?;
        let binding_var = FpVar::new_input(ns!(cs, "binding"), || pick(self.binding))?;

        let witness_vars = Vec::<FpVar<Fr>>::new_witness(ns!(cs, "seed"), || {
            if setup { Ok(vec![Fr::from(0u64); WITNESS_SIZE]) }
            else { self.seed_witness.ok_or(SynthesisError::AssignmentMissing) }
        })?;
        if witness_vars.len() != WITNESS_SIZE {
            return Err(SynthesisError::Unsatisfiable);
        }

        // commitment = Poseidon(seed)
        let mut s1 = PoseidonSpongeVar::new(cs.clone(), poseidon_config());
        s1.absorb(&witness_vars)?;
        s1.squeeze_field_elements(1)?[0].enforce_equal(&commitment_var)?;

        // nullifier = Poseidon(seed, domain, epoch)
        let mut s2 = PoseidonSpongeVar::new(cs.clone(), poseidon_config());
        s2.absorb(&witness_vars)?;
        s2.absorb(&vec![domain_var, epoch_var])?;
        s2.squeeze_field_elements(1)?[0].enforce_equal(&nullifier_var)?;

        // binding = Poseidon(seed, challenge)
        let mut s3 = PoseidonSpongeVar::new(cs.clone(), poseidon_config());
        s3.absorb(&witness_vars)?;
        s3.absorb(&vec![challenge_var])?;
        s3.squeeze_field_elements(1)?[0].enforce_equal(&binding_var)?;

        Ok(())
    }
}

// ============================================================================
// KEY DERIVATION AND AEAD
// ============================================================================

/// Per-purpose 256-bit key from the recovery seed. The label separates the
/// identity-blob key from the display-field key, so one never decrypts the other.
fn derive_key(seed: &str, salt: &[u8], label: &[u8]) -> Result<[u8; KEY_LENGTH], JsValue> {
    let mut full_salt = Vec::with_capacity(salt.len() + label.len());
    full_salt.extend_from_slice(salt);
    full_salt.extend_from_slice(label);

    let mut key = [0u8; KEY_LENGTH];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(PBKDF2_ITERATIONS).ok_or_else(|| to_js_error("KeyDerive", "iterations"))?,
        &full_salt,
        seed.as_bytes(),
        &mut key,
    );
    Ok(key)
}

fn aead_seal(key: &[u8; KEY_LENGTH], iv: [u8; IV_LENGTH], plaintext: &[u8]) -> Result<Vec<u8>, JsValue> {
    let unbound = UnboundKey::new(&aead::AES_256_GCM, key).map_err(|e| to_js_error("AeadKey", e))?;
    let sealing = LessSafeKey::new(unbound);
    let mut data = plaintext.to_vec();
    sealing
        .seal_in_place_append_tag(Nonce::assume_unique_for_key(iv), Aad::empty(), &mut data)
        .map_err(|e| to_js_error("AeadSeal", e))?;
    Ok(data)
}

fn aead_open(key: &[u8; KEY_LENGTH], iv: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, JsValue> {
    if iv.len() != IV_LENGTH {
        return Err(to_js_error("AeadOpen", "invalid IV length"));
    }
    let mut nonce_bytes = [0u8; IV_LENGTH];
    nonce_bytes.copy_from_slice(iv);
    let unbound = UnboundKey::new(&aead::AES_256_GCM, key).map_err(|e| to_js_error("AeadKey", e))?;
    let opening = LessSafeKey::new(unbound);
    let mut data = ciphertext.to_vec();
    let plain = opening
        .open_in_place(Nonce::assume_unique_for_key(nonce_bytes), Aad::empty(), &mut data)
        .map_err(|_| to_js_error("AeadOpen", "decryption failed"))?;
    Ok(plain.to_vec())
}

fn random_bytes<const N: usize>() -> Result<[u8; N], JsValue> {
    let mut out = [0u8; N];
    SystemRandom::new()
        .fill(&mut out)
        .map_err(|e| to_js_error("Rng", e))?;
    Ok(out)
}

// ============================================================================
// PROOF KEYS
// ============================================================================

pub struct SnapsaZkEngine;

impl SnapsaZkEngine {
    fn load_pk(bytes: &[u8], ctx: &str) -> Result<ProvingKey<Bn254>, JsValue> {
        ProvingKey::deserialize_compressed(bytes).map_err(|e| to_js_error(ctx, e))
    }

    fn load_vk(bytes: &[u8], ctx: &str) -> Result<VerifyingKey<Bn254>, JsValue> {
        VerifyingKey::deserialize_compressed(bytes).map_err(|e| to_js_error(ctx, e))
    }

    pub fn identity_pk() -> Result<ProvingKey<Bn254>, JsValue> {
        Self::load_pk(PROVING_KEY_BYTES, "IdentityKeyLoad")
    }
    pub fn identity_vk() -> Result<VerifyingKey<Bn254>, JsValue> {
        Self::load_vk(VERIFYING_KEY_BYTES, "IdentityKeyLoad")
    }
    pub fn login_pk() -> Result<ProvingKey<Bn254>, JsValue> {
        Self::load_pk(LOGIN_PROVING_KEY_BYTES, "LoginKeyLoad")
    }
    pub fn login_vk() -> Result<VerifyingKey<Bn254>, JsValue> {
        Self::load_vk(LOGIN_VERIFYING_KEY_BYTES, "LoginKeyLoad")
    }

    // ------------------------------------------------------------------------
    // Recovery seed
    // ------------------------------------------------------------------------

    pub fn generate_recovery_string() -> Result<String, JsValue> {
        let rng = SystemRandom::new();
        let mut out = String::with_capacity(RECOVERY_STRING_LENGTH);
        // Largest multiple of CHAR_SET.len() that fits in a byte, so the modulo is unbiased.
        let limit = (256 / CHAR_SET.len()) * CHAR_SET.len();
        while out.len() < RECOVERY_STRING_LENGTH {
            let mut b = [0u8; 1];
            rng.fill(&mut b).map_err(|e| to_js_error("Rng", e))?;
            if (b[0] as usize) < limit {
                out.push(CHAR_SET[b[0] as usize % CHAR_SET.len()] as char);
            }
        }
        Ok(out)
    }

    pub fn validate_seed(seed: &str) -> Result<(), JsValue> {
        if seed.len() != RECOVERY_STRING_LENGTH {
            return Err(to_js_error("Validation", format!(
                "Recovery string must be {} characters, got {}", RECOVERY_STRING_LENGTH, seed.len()
            )));
        }
        if let Some((i, b)) = seed.as_bytes().iter().enumerate().find(|(_, b)| !CHAR_SET.contains(*b)) {
            return Err(to_js_error("Validation", format!("Invalid character at {}: '{}'", i, *b as char)));
        }
        Ok(())
    }

    // ------------------------------------------------------------------------
    // Identity blob (signup / decrypt on sign-in)
    // ------------------------------------------------------------------------

    pub fn encrypt_identity_blob(
        seed: &str,
        identity_data: &[u8],
        salt: &[u8; SALT_LENGTH],
        iv: [u8; IV_LENGTH],
    ) -> Result<Vec<u8>, JsValue> {
        let key = derive_key(seed, salt, LABEL_IDENTITY_KEY)?;
        aead_seal(&key, iv, identity_data)
    }

    pub fn decrypt_identity_blob(
        seed: &str,
        blob: &[u8],
        iv: &[u8],
        salt: &[u8],
    ) -> Result<String, JsValue> {
        if salt.len() != SALT_LENGTH {
            return Err(to_js_error("DecryptIdentity", "invalid salt length"));
        }
        let key = derive_key(seed, salt, LABEL_IDENTITY_KEY)?;
        let plain = aead_open(&key, iv, blob)?;
        String::from_utf8(plain).map_err(|e| to_js_error("DecryptIdentity", e))
    }

    // ------------------------------------------------------------------------
    // Display fields (name, avatar). Key comes from the seed, never from the bundle.
    // ------------------------------------------------------------------------

    pub fn encrypt_display(seed: &str, salt: &[u8], plaintext: &[u8]) -> Result<(Vec<u8>, [u8; IV_LENGTH]), JsValue> {
        let key = derive_key(seed, salt, LABEL_DISPLAY_KEY)?;
        let iv = random_bytes::<IV_LENGTH>()?;
        Ok((aead_seal(&key, iv, plaintext)?, iv))
    }

    pub fn decrypt_display(seed: &str, salt: &[u8], ciphertext: &[u8], iv: &[u8]) -> Result<Vec<u8>, JsValue> {
        let key = derive_key(seed, salt, LABEL_DISPLAY_KEY)?;
        aead_open(&key, iv, ciphertext)
    }
}

// ============================================================================
// JS RESULT TYPES
// ============================================================================

/// 32-byte little-endian hex, no 0x prefix (matches the server's 64-char patterns).
fn fr_to_bare_hex(x: &Fr) -> String {
    let mut bytes = x.into_bigint().to_bytes_le();
    bytes.resize(32, 0);
    hex::encode(bytes)
}

#[wasm_bindgen]
pub struct SnapsaIdentityResult {
    commitment_hex: String,
    proof_hex: String,
    encrypted_blob: Vec<u8>,
    iv: Vec<u8>,
    salt: Vec<u8>,
}

#[wasm_bindgen]
impl SnapsaIdentityResult {
    #[wasm_bindgen(getter)]
    pub fn commitment_hex(&self) -> String { self.commitment_hex.clone() }
    #[wasm_bindgen(getter)]
    pub fn proof_hex(&self) -> String { self.proof_hex.clone() }
    #[wasm_bindgen(getter)]
    pub fn encrypted_blob(&self) -> Uint8Array { Uint8Array::from(&self.encrypted_blob[..]) }
    #[wasm_bindgen(getter)]
    pub fn iv(&self) -> Uint8Array { Uint8Array::from(&self.iv[..]) }
    #[wasm_bindgen(getter)]
    pub fn salt(&self) -> Uint8Array { Uint8Array::from(&self.salt[..]) }
}

#[wasm_bindgen]
pub struct SnapsaLoginResult {
    proof_hex: String,
    commitment_hex: String,
    nullifier_hex: String,
    binding_hex: String,
}

#[wasm_bindgen]
impl SnapsaLoginResult {
    #[wasm_bindgen(getter)]
    pub fn proof_hex(&self) -> String { self.proof_hex.clone() }
    #[wasm_bindgen(getter)]
    pub fn commitment_hex(&self) -> String { self.commitment_hex.clone() }
    #[wasm_bindgen(getter)]
    pub fn nullifier_hex(&self) -> String { self.nullifier_hex.clone() }
    #[wasm_bindgen(getter)]
    pub fn binding_hex(&self) -> String { self.binding_hex.clone() }
}

// ============================================================================
// WASM PUBLIC API
// ============================================================================

#[wasm_bindgen]
pub fn generate_recovery_string_js() -> Result<String, JsValue> {
    SnapsaZkEngine::generate_recovery_string()
}

#[wasm_bindgen]
pub fn validate_recovery_string(input: &str) -> bool {
    SnapsaZkEngine::validate_seed(input).is_ok()
}

/// Commitment for a seed, 64-char LE hex. Used on sign-in to ask for a challenge.
#[wasm_bindgen]
pub fn get_commitment(seed: &str) -> Result<String, JsValue> {
    SnapsaZkEngine::validate_seed(seed)?;
    let witness = seed_to_witness(seed.as_bytes()).map_err(|e| to_js_error("Witness", e))?;
    Ok(fr_to_bare_hex(&commitment_native(&witness)))
}

/// Signup: builds the encrypted identity blob and proves the commitment matches the seed.
#[wasm_bindgen]
pub fn create_secure_identity(seed: &str, identity_json: &str) -> Result<SnapsaIdentityResult, JsValue> {
    SnapsaZkEngine::validate_seed(seed)?;
    if identity_json.len() > MAX_PROFILE_SIZE {
        return Err(to_js_error("Validation", format!(
            "Identity data too large: {} bytes (max {})", identity_json.len(), MAX_PROFILE_SIZE
        )));
    }

    let witness = seed_to_witness(seed.as_bytes()).map_err(|e| to_js_error("Witness", e))?;
    let commitment = commitment_native(&witness);

    let salt = random_bytes::<SALT_LENGTH>()?;
    let iv = random_bytes::<IV_LENGTH>()?;
    let blob = SnapsaZkEngine::encrypt_identity_blob(seed, identity_json.as_bytes(), &salt, iv)?;

    let pk = SnapsaZkEngine::identity_pk()?;
    let circuit = IdentityCircuit {
        seed_witness: Some(witness),
        public_commitment: Some(commitment),
    };
    let mut rng = ChaCha20Rng::from_entropy();
    let proof = Groth16::<Bn254>::prove(&pk, circuit, &mut rng)
        .map_err(|e| to_js_error("ProofGen", e))?;

    let mut proof_bytes = Vec::new();
    proof
        .serialize_compressed(&mut proof_bytes)
        .map_err(|e| to_js_error("ProofSerialize", e))?;

    Ok(SnapsaIdentityResult {
        commitment_hex: fr_to_bare_hex(&commitment),
        proof_hex: hex::encode(proof_bytes),
        encrypted_blob: blob,
        iv: iv.to_vec(),
        salt: salt.to_vec(),
    })
}

/// Sign-in: proves knowledge of the seed for this server challenge.
/// `challenge` is the server's challenge string; `domain` and `epoch` come from the same response.
#[wasm_bindgen]
pub fn generate_login_proof(
    seed: &str,
    challenge: &str,
    domain: &str,
    epoch: u64,
) -> Result<SnapsaLoginResult, JsValue> {
    SnapsaZkEngine::validate_seed(seed)?;
    let witness = seed_to_witness(seed.as_bytes()).map_err(|e| to_js_error("Witness", e))?;

    let commitment = commitment_native(&witness);
    let domain_fr = domain_to_fr(domain);
    let epoch_fr = Fr::from(epoch);
    let challenge_fr = challenge_to_fr(challenge);
    let nullifier = nullifier_native(&witness, domain_fr, epoch_fr);
    let binding = binding_native(&witness, challenge_fr);

    let circuit = LoginCircuit {
        seed_witness: Some(witness),
        commitment: Some(commitment),
        nullifier: Some(nullifier),
        domain: Some(domain_fr),
        epoch: Some(epoch_fr),
        challenge: Some(challenge_fr),
        binding: Some(binding),
    };

    let pk = SnapsaZkEngine::login_pk()?;
    let mut rng = ChaCha20Rng::from_entropy();
    let proof = Groth16::<Bn254>::prove(&pk, circuit, &mut rng)
        .map_err(|e| to_js_error("LoginProof", e))?;

    let mut proof_bytes = Vec::new();
    proof
        .serialize_compressed(&mut proof_bytes)
        .map_err(|e| to_js_error("ProofSerialize", e))?;

    Ok(SnapsaLoginResult {
        proof_hex: hex::encode(proof_bytes),
        commitment_hex: fr_to_bare_hex(&commitment),
        nullifier_hex: fr_to_bare_hex(&nullifier),
        binding_hex: fr_to_bare_hex(&binding),
    })
}

/// Sign-in with an identity blob: decrypts the profile with the seed.
#[wasm_bindgen]
pub fn decrypt_user_identity(
    seed: &str,
    encrypted_blob: Uint8Array,
    iv: Uint8Array,
    salt: Uint8Array,
) -> Result<String, JsValue> {
    SnapsaZkEngine::validate_seed(seed)?;
    SnapsaZkEngine::decrypt_identity_blob(seed, &encrypted_blob.to_vec(), &iv.to_vec(), &salt.to_vec())
}

/// Encrypts a display field (name, bio) with a key derived from the seed.
#[wasm_bindgen]
pub fn encrypt_display_field(seed: &str, salt: Uint8Array, plaintext: &str) -> Result<js_sys::Object, JsValue> {
    SnapsaZkEngine::validate_seed(seed)?;
    let (ciphertext, iv) = SnapsaZkEngine::encrypt_display(seed, &salt.to_vec(), plaintext.as_bytes())?;
    let out = js_sys::Object::new();
    js_sys::Reflect::set(&out, &"ciphertext".into(), &Uint8Array::from(ciphertext.as_slice()).into())?;
    js_sys::Reflect::set(&out, &"iv".into(), &Uint8Array::from(&iv[..]).into())?;
    Ok(out)
}

#[wasm_bindgen]
pub fn decrypt_display_field(seed: &str, salt: Uint8Array, ciphertext: Uint8Array, iv: Uint8Array) -> Result<String, JsValue> {
    SnapsaZkEngine::validate_seed(seed)?;
    let plain = SnapsaZkEngine::decrypt_display(seed, &salt.to_vec(), &ciphertext.to_vec(), &iv.to_vec())?;
    String::from_utf8(plain).map_err(|e| to_js_error("DisplayUtf8", e))
}

/// Startup check that the embedded keys deserialize.
#[wasm_bindgen]
pub fn test_zk_keys() -> Result<bool, JsValue> {
    SnapsaZkEngine::identity_pk()?;
    SnapsaZkEngine::identity_vk()?;
    SnapsaZkEngine::login_pk()?;
    SnapsaZkEngine::login_vk()?;
    Ok(true)
}
