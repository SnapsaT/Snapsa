// ============================================================================
// SNAPSA CALL SECURITY
// ============================================================================
// What this module really does (and nothing more):
//   * Key agreement for a call: the caller makes a random master key + salt and
//     adds a post-quantum layer (Kyber KEM) for the callee. The key packet is sent
//     to the callee INSIDE the end-to-end encrypted chat session (SnapsaSecurity),
//     so the Snapsa server never sees the keys.
//   * Per-frame encryption of call media: AES-256-GCM, a fresh key per packet from
//     HKDF-SHA384(master key + post-quantum secret), header authenticated as AAD.
//     Intended for WebRTC "insertable streams" (encoded audio/video frames).
//   * Optional length padding so frame sizes do not leak speech patterns.
//   * Replay protection (sliding window on the packet index).
//   * A kill switch that wipes the call keys immediately.
//   * Encrypted signalling messages (AES-256-GCM) for SDP / ICE.
// Not included on purpose: proxy chains, cover traffic, timing jitter. A browser
// module cannot route or delay network traffic, so they would be decoration.
// ============================================================================

use std::collections::{BTreeSet, HashMap, HashSet};

use js_sys::{Date, Object, Reflect, Uint8Array};
use pqc_kyber::{
    decapsulate, encapsulate, keypair, KYBER_CIPHERTEXTBYTES, KYBER_PUBLICKEYBYTES,
    KYBER_SECRETKEYBYTES,
};
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM},
    hkdf::{KeyType, Salt, HKDF_SHA384},
    rand::{SecureRandom, SystemRandom},
};
use thiserror::Error;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use zeroize::Zeroize;

// ============================================================================
// ERRORS
// ============================================================================

#[derive(Error, Debug, Clone)]
pub enum SecurityError {
    #[error("Encryption failed: {0}")]
    Encryption(String),
    #[error("Decryption failed: {0}")]
    Decryption(String),
    #[error("Key generation failed: {0}")]
    KeyGen(String),
    #[error("Protocol error: {0}")]
    Protocol(String),
    #[error("Session error: {0}")]
    Session(String),
    #[error("Replay attack detected")]
    Replay,
    #[error("Kill switch activated")]
    KillSwitch,
}

impl From<SecurityError> for JsValue {
    fn from(err: SecurityError) -> JsValue {
        JsValue::from_str(&err.to_string())
    }
}

pub type SecurityResult<T> = std::result::Result<T, SecurityError>;

// ============================================================================
// CONSTANTS AND SMALL HELPERS
// ============================================================================

const MASTER_KEY_SIZE: usize = 32;
const MASTER_SALT_SIZE: usize = 14;
const SESSION_KEY_SIZE: usize = 32;
const NONCE_SIZE: usize = 12;
const PACKET_FORMAT_VERSION: u8 = 1;
const REPLAY_WINDOW: u64 = 2048;
/// Keys change every 2^15 packets (about 11 minutes of 50 packets/s). Both sides derive the
/// epoch from the packet index, so they stay in step without talking to each other.
const EPOCH_SHIFT: u32 = 15;
/// Caller to callee and callee to caller use different labels, so the same key and nonce
/// can never be used in both directions.
const LABEL_CALLER: u8 = 0x01;
const LABEL_CALLEE: u8 = 0x02;

/// HKDF output length chosen by us (ring's HKDF_SHA384 itself would force 48 bytes).
struct OutLen(usize);
impl KeyType for OutLen {
    fn len(&self) -> usize {
        self.0
    }
}

fn hkdf384<const N: usize>(salt: &[u8], ikm: &[u8], info: &[u8]) -> SecurityResult<[u8; N]> {
    let prk = Salt::new(HKDF_SHA384, salt).extract(ikm);
    let mut out = [0u8; N];
    prk.expand(&[info], OutLen(N))
        .map_err(|_| SecurityError::KeyGen("HKDF expand failed".into()))?
        .fill(&mut out)
        .map_err(|_| SecurityError::KeyGen("HKDF fill failed".into()))?;
    Ok(out)
}

fn fill_random(buf: &mut [u8]) -> SecurityResult<()> {
    SystemRandom::new()
        .fill(buf)
        .map_err(|_| SecurityError::KeyGen("Random number generator failed".into()))
}

fn now_ms() -> f64 {
    Date::now()
}

// ============================================================================
// CONFIG (read from a JS object)
// ============================================================================

#[derive(Debug, Clone)]
pub struct CallSecurityConfig {
    pub enable_pq_encryption: bool,
    pub enable_anti_forensics: bool,
    pub packet_padding_size: usize,
}

impl Default for CallSecurityConfig {
    fn default() -> Self {
        Self { enable_pq_encryption: true, enable_anti_forensics: true, packet_padding_size: 256 }
    }
}

impl CallSecurityConfig {
    fn from_js(v: &JsValue) -> Self {
        let mut c = Self::default();
        if let Some(obj) = v.dyn_ref::<Object>() {
            if let Some(b) = Reflect::get(obj, &"enablePqEncryption".into()).ok().and_then(|x| x.as_bool()) {
                c.enable_pq_encryption = b;
            }
            if let Some(b) = Reflect::get(obj, &"enableAntiForensics".into()).ok().and_then(|x| x.as_bool()) {
                c.enable_anti_forensics = b;
            }
            if let Some(n) = Reflect::get(obj, &"packetPaddingSize".into()).ok().and_then(|x| x.as_f64()) {
                c.packet_padding_size = (n as usize).clamp(64, 4096);
            }
        }
        c
    }
}

// ============================================================================
// MASTER KEYS (random classical key + optional Kyber shared secret)
// ============================================================================

struct MasterKeys {
    master_key: [u8; MASTER_KEY_SIZE],
    master_salt: [u8; MASTER_SALT_SIZE],
    pq_secret: Option<Vec<u8>>,
}

impl Drop for MasterKeys {
    fn drop(&mut self) {
        self.master_key.zeroize();
        self.master_salt.zeroize();
        if let Some(p) = self.pq_secret.as_mut() {
            p.zeroize();
        }
    }
}

impl MasterKeys {
    fn generate() -> SecurityResult<Self> {
        let mut master_key = [0u8; MASTER_KEY_SIZE];
        let mut master_salt = [0u8; MASTER_SALT_SIZE];
        fill_random(&mut master_key)?;
        fill_random(&mut master_salt)?;
        Ok(Self { master_key, master_salt, pq_secret: None })
    }

    /// Caller side: encapsulate to the callee's Kyber public key. Returns the ciphertext to send.
    fn add_pq_layer(&mut self, peer_public: &[u8]) -> SecurityResult<Vec<u8>> {
        if peer_public.len() != KYBER_PUBLICKEYBYTES {
            return Err(SecurityError::KeyGen(format!(
                "Invalid Kyber public key length: expected {}, got {}",
                KYBER_PUBLICKEYBYTES,
                peer_public.len()
            )));
        }
        let (ciphertext, shared) = encapsulate(peer_public, &mut rand::thread_rng())
            .map_err(|e| SecurityError::KeyGen(format!("Kyber encapsulation failed: {:?}", e)))?;
        self.pq_secret = Some(shared.to_vec());
        Ok(ciphertext.to_vec())
    }

    /// Both sides get the same key: HKDF-SHA384(salt, master_key || pq_secret).
    fn hybrid_key(&self) -> SecurityResult<[u8; MASTER_KEY_SIZE]> {
        let mut ikm = Vec::with_capacity(MASTER_KEY_SIZE + 32);
        ikm.extend_from_slice(&self.master_key);
        if let Some(pq) = &self.pq_secret {
            ikm.extend_from_slice(pq);
        }
        let out = hkdf384::<MASTER_KEY_SIZE>(&self.master_salt, &ikm, b"SNAPSA-CALL-HYBRID-V1");
        ikm.zeroize();
        out
    }
}

// ============================================================================
// RTP-STYLE HEADER (authenticated, not encrypted)
// ============================================================================

#[derive(Debug, Clone, Copy)]
struct FrameHeader {
    sequence_number: u16,
    timestamp: u32,
    ssrc: u32,
}

const HEADER_LEN: usize = 12;

impl FrameHeader {
    fn serialize(&self) -> [u8; HEADER_LEN] {
        let mut h = [0u8; HEADER_LEN];
        h[0] = 0x80; // version 2
        h[1] = 111;
        h[2..4].copy_from_slice(&self.sequence_number.to_be_bytes());
        h[4..8].copy_from_slice(&self.timestamp.to_be_bytes());
        h[8..12].copy_from_slice(&self.ssrc.to_be_bytes());
        h
    }

    fn parse(data: &[u8]) -> SecurityResult<Self> {
        if data.len() < HEADER_LEN {
            return Err(SecurityError::Protocol("Header too short".into()));
        }
        if (data[0] >> 6) & 0x03 != 2 {
            return Err(SecurityError::Protocol("Invalid header version".into()));
        }
        Ok(Self {
            sequence_number: u16::from_be_bytes([data[2], data[3]]),
            timestamp: u32::from_be_bytes([data[4], data[5], data[6], data[7]]),
            ssrc: u32::from_be_bytes([data[8], data[9], data[10], data[11]]),
        })
    }

    fn from_js(obj: &JsValue) -> SecurityResult<Self> {
        let o = obj
            .dyn_ref::<Object>()
            .ok_or_else(|| SecurityError::Protocol("Header must be an object".into()))?;
        let num = |k: &str| Reflect::get(o, &k.into()).ok().and_then(|v| v.as_f64()).unwrap_or(0.0);
        Ok(Self {
            sequence_number: num("sequenceNumber") as u32 as u16,
            timestamp: num("timestamp") as u64 as u32,
            ssrc: num("ssrc") as u64 as u32,
        })
    }
}

// ============================================================================
// PADDING (always length-prefixed; pads up to the target when the frame is smaller)
// ============================================================================

fn apply_padding(data: &[u8], target: usize) -> SecurityResult<Vec<u8>> {
    let mut out = Vec::with_capacity(target.max(data.len() + 4));
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(data);
    if out.len() < target {
        let mut pad = vec![0u8; target - out.len()];
        fill_random(&mut pad)?;
        out.extend_from_slice(&pad);
    }
    Ok(out)
}

fn remove_padding(data: &[u8]) -> SecurityResult<Vec<u8>> {
    if data.len() < 4 {
        return Err(SecurityError::Protocol("Invalid padded data".into()));
    }
    let len = u32::from_be_bytes([data[0], data[1], data[2], data[3]]) as usize;
    if len + 4 > data.len() {
        return Err(SecurityError::Protocol("Invalid padding length".into()));
    }
    Ok(data[4..4 + len].to_vec())
}

// ============================================================================
// ONE CALL SESSION
// ============================================================================

struct CallSession {
    keys: MasterKeys,
    config: CallSecurityConfig,
    /// true = this phone started the call
    is_caller: bool,
    // sending
    send_roc: u32,
    send_last_seq: Option<u16>,
    // receiving
    recv_roc: u32,
    recv_highest_seq: Option<u16>,
    recv_seen: BTreeSet<u64>,
    recv_highest_index: Option<u64>,
    packets_sent: u64,
    packets_received: u64,
    started_ms: f64,
}

impl CallSession {
    fn new(keys: MasterKeys, config: CallSecurityConfig, is_caller: bool) -> Self {
        Self {
            keys,
            config,
            is_caller,
            send_roc: 0,
            send_last_seq: None,
            recv_roc: 0,
            recv_highest_seq: None,
            recv_seen: BTreeSet::new(),
            recv_highest_index: None,
            packets_sent: 0,
            packets_received: 0,
            started_ms: now_ms(),
        }
    }

    fn label(&self, sending: bool) -> u8 {
        if self.is_caller == sending { LABEL_CALLER } else { LABEL_CALLEE }
    }

    fn packet_key(&self, index: u64, ssrc: u32, label: u8) -> SecurityResult<[u8; SESSION_KEY_SIZE]> {
        let hybrid = self.keys.hybrid_key()?;
        let mut info = Vec::with_capacity(1 + 8 + 4 + 8);
        info.push(label);
        info.extend_from_slice(&index.to_be_bytes());
        info.extend_from_slice(&ssrc.to_be_bytes());
        info.extend_from_slice(&(index >> EPOCH_SHIFT).to_be_bytes());
        hkdf384::<SESSION_KEY_SIZE>(&self.keys.master_salt, &hybrid, &info)
    }

    fn packet_nonce(&self, index: u64, ssrc: u32, label: u8) -> SecurityResult<[u8; NONCE_SIZE]> {
        let mut info = Vec::with_capacity(5 + 1 + 8 + 4);
        info.extend_from_slice(b"NONCE");
        info.push(label);
        info.extend_from_slice(&index.to_be_bytes());
        info.extend_from_slice(&ssrc.to_be_bytes());
        hkdf384::<NONCE_SIZE>(&self.keys.master_salt, &self.keys.master_key, &info)
    }

    /// Output: 12-byte header || AES-256-GCM(padded frame) with tag.
    fn encrypt(&mut self, frame: &[u8], header: FrameHeader) -> SecurityResult<Vec<u8>> {
        // Roll-over counter: increases each time the 16-bit sequence number wraps.
        if let Some(last) = self.send_last_seq {
            if header.sequence_number < last && (last - header.sequence_number) > 32768 {
                self.send_roc = self.send_roc.wrapping_add(1);
            }
        }
        self.send_last_seq = Some(header.sequence_number);
        let index = ((self.send_roc as u64) << 16) | header.sequence_number as u64;

        let label = self.label(true);
        let mut key_bytes = self.packet_key(index, header.ssrc, label)?;
        let nonce = self.packet_nonce(index, header.ssrc, label)?;

        let mut buf = if self.config.enable_anti_forensics {
            apply_padding(frame, self.config.packet_padding_size)?
        } else {
            apply_padding(frame, 0)?
        };
        let header_bytes = header.serialize();

        let key = LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, &key_bytes)
                .map_err(|_| SecurityError::Encryption("Failed to create key".into()))?,
        );
        key.seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(header_bytes.as_slice()),
            &mut buf,
        )
        .map_err(|_| SecurityError::Encryption("Encryption failed".into()))?;
        key_bytes.zeroize();

        let mut out = Vec::with_capacity(HEADER_LEN + buf.len());
        out.extend_from_slice(&header_bytes);
        out.extend_from_slice(&buf);
        self.packets_sent += 1;
        Ok(out)
    }

    /// Estimate the full packet index from the 16-bit sequence number (RFC 3711 style).
    fn guess_index(&self, seq: u16) -> (u64, u32) {
        match self.recv_highest_seq {
            None => (seq as u64, self.recv_roc),
            Some(h) => {
                let roc = if h < 32768 {
                    if (seq as i32 - h as i32) > 32768 { self.recv_roc.wrapping_sub(1) } else { self.recv_roc }
                } else if (h as i32 - 32768) > seq as i32 {
                    self.recv_roc.wrapping_add(1)
                } else {
                    self.recv_roc
                };
                (((roc as u64) << 16) | seq as u64, roc)
            }
        }
    }

    fn decrypt(&mut self, packet: &[u8]) -> SecurityResult<Vec<u8>> {
        let header = FrameHeader::parse(packet)?;
        if packet.len() < HEADER_LEN + 16 {
            return Err(SecurityError::Protocol("Packet too short".into()));
        }
        let (index, roc) = self.guess_index(header.sequence_number);

        // Replay window check (does not change state until the packet is authentic).
        if let Some(high) = self.recv_highest_index {
            if index + REPLAY_WINDOW < high || self.recv_seen.contains(&index) {
                return Err(SecurityError::Replay);
            }
        }

        let label = self.label(false);
        let mut key_bytes = self.packet_key(index, header.ssrc, label)?;
        let nonce = self.packet_nonce(index, header.ssrc, label)?;
        let key = LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, &key_bytes)
                .map_err(|_| SecurityError::Decryption("Failed to create key".into()))?,
        );
        let header_bytes = header.serialize();
        let mut data = packet[HEADER_LEN..].to_vec();
        let plain = key
            .open_in_place(Nonce::assume_unique_for_key(nonce), Aad::from(header_bytes.as_slice()), &mut data)
            .map_err(|_| SecurityError::Decryption("Authentication failed".into()))?
            .to_vec();
        key_bytes.zeroize();

        // Authentic: now update replay state.
        self.recv_seen.insert(index);
        if self.recv_highest_index.map_or(true, |h| index > h) {
            self.recv_highest_index = Some(index);
            self.recv_highest_seq = Some(header.sequence_number);
            self.recv_roc = roc;
        }
        if let Some(high) = self.recv_highest_index {
            let floor = high.saturating_sub(REPLAY_WINDOW);
            self.recv_seen = self.recv_seen.split_off(&floor);
        }
        self.packets_received += 1;
        remove_padding(&plain)
    }
}

// ============================================================================
// KEY PACKET (what the caller sends to the callee through the E2E chat session)
// version(1) | master_key(32) | salt(14) | kyber_ct_len(2, LE) | kyber_ct
// ============================================================================

fn build_key_packet(keys: &MasterKeys, kyber_ct: &[u8]) -> Vec<u8> {
    let mut p = Vec::with_capacity(1 + MASTER_KEY_SIZE + MASTER_SALT_SIZE + 2 + kyber_ct.len());
    p.push(PACKET_FORMAT_VERSION);
    p.extend_from_slice(&keys.master_key);
    p.extend_from_slice(&keys.master_salt);
    p.extend_from_slice(&(kyber_ct.len() as u16).to_le_bytes());
    p.extend_from_slice(kyber_ct);
    p
}

fn parse_key_packet(p: &[u8], my_kyber_secret: &[u8], require_pq: bool) -> SecurityResult<MasterKeys> {
    let fixed = 1 + MASTER_KEY_SIZE + MASTER_SALT_SIZE + 2;
    if p.len() < fixed || p[0] != PACKET_FORMAT_VERSION {
        return Err(SecurityError::Protocol("Invalid key packet".into()));
    }
    let mut master_key = [0u8; MASTER_KEY_SIZE];
    master_key.copy_from_slice(&p[1..1 + MASTER_KEY_SIZE]);
    let mut master_salt = [0u8; MASTER_SALT_SIZE];
    master_salt.copy_from_slice(&p[1 + MASTER_KEY_SIZE..1 + MASTER_KEY_SIZE + MASTER_SALT_SIZE]);
    let ct_len = u16::from_le_bytes([p[fixed - 2], p[fixed - 1]]) as usize;
    if p.len() != fixed + ct_len {
        return Err(SecurityError::Protocol("Key packet length mismatch".into()));
    }
    let mut keys = MasterKeys { master_key, master_salt, pq_secret: None };
    if ct_len > 0 {
        if ct_len != KYBER_CIPHERTEXTBYTES || my_kyber_secret.len() != KYBER_SECRETKEYBYTES {
            return Err(SecurityError::KeyGen("Invalid Kyber sizes".into()));
        }
        let shared = decapsulate(&p[fixed..], my_kyber_secret)
            .map_err(|e| SecurityError::KeyGen(format!("Kyber decapsulation failed: {:?}", e)))?;
        keys.pq_secret = Some(shared.to_vec());
    } else if require_pq {
        return Err(SecurityError::KeyGen("Post-quantum layer is required but missing".into()));
    }
    Ok(keys)
}

// ============================================================================
// JS-FACING ENGINE
// ============================================================================

#[wasm_bindgen]
pub struct SecureCallEngine {
    config: CallSecurityConfig,
    sessions: HashMap<String, CallSession>,
    killed: HashSet<String>,
}

#[wasm_bindgen]
impl SecureCallEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(config: JsValue) -> SecureCallEngine {
        SecureCallEngine {
            config: CallSecurityConfig::from_js(&config),
            sessions: HashMap::new(),
            killed: HashSet::new(),
        }
    }

    /// CALLER: creates the call keys. Returns the key packet to send to the callee through the
    /// end-to-end chat session. `peer_kyber_public` is the callee's Kyber public key.
    pub fn create_call(&mut self, session_id: &str, peer_kyber_public: Vec<u8>) -> std::result::Result<Uint8Array, JsValue> {
        let mut keys = MasterKeys::generate()?;
        let ct = if self.config.enable_pq_encryption {
            if peer_kyber_public.is_empty() {
                return Err(JsValue::from_str("The other person's post-quantum key is missing"));
            }
            keys.add_pq_layer(&peer_kyber_public)?
        } else {
            Vec::new()
        };
        let packet = build_key_packet(&keys, &ct);
        self.killed.remove(session_id);
        self.sessions.insert(session_id.to_string(), CallSession::new(keys, self.config.clone(), true));
        Ok(Uint8Array::from(packet.as_slice()))
    }

    /// CALLEE: accepts the key packet that arrived through the end-to-end chat session.
    pub fn accept_call(&mut self, session_id: &str, key_packet: Vec<u8>, my_kyber_secret: Vec<u8>) -> std::result::Result<(), JsValue> {
        let keys = parse_key_packet(&key_packet, &my_kyber_secret, self.config.enable_pq_encryption)?;
        self.killed.remove(session_id);
        self.sessions.insert(session_id.to_string(), CallSession::new(keys, self.config.clone(), false));
        Ok(())
    }

    pub fn has_call(&self, session_id: &str) -> bool {
        self.sessions.contains_key(session_id)
    }

    /// Encrypts one encoded audio/video frame. header = { sequenceNumber, timestamp, ssrc }.
    pub fn encrypt_rtp(&mut self, session_id: &str, data: &[u8], header_obj: JsValue) -> std::result::Result<Uint8Array, JsValue> {
        if self.killed.contains(session_id) {
            return Err(SecurityError::KillSwitch.into());
        }
        let header = FrameHeader::from_js(&header_obj)?;
        let s = self.sessions.get_mut(session_id).ok_or_else(|| SecurityError::Session("Call not found".into()))?;
        let out = s.encrypt(data, header)?;
        Ok(Uint8Array::from(out.as_slice()))
    }

    pub fn decrypt_rtp(&mut self, session_id: &str, encrypted: &[u8]) -> std::result::Result<Uint8Array, JsValue> {
        if self.killed.contains(session_id) {
            return Err(SecurityError::KillSwitch.into());
        }
        let s = self.sessions.get_mut(session_id).ok_or_else(|| SecurityError::Session("Call not found".into()))?;
        let out = s.decrypt(encrypted)?;
        Ok(Uint8Array::from(out.as_slice()))
    }

    /// Wipes the call keys right now. Nothing can be encrypted or decrypted afterwards.
    pub fn trigger_kill_switch(&mut self, session_id: &str) -> std::result::Result<(), JsValue> {
        self.sessions.remove(session_id); // Drop zeroizes the keys
        self.killed.insert(session_id.to_string());
        Ok(())
    }

    pub fn end_call(&mut self, session_id: &str) {
        self.sessions.remove(session_id);
        self.killed.remove(session_id);
    }

    pub fn get_call_stats(&self, session_id: &str) -> std::result::Result<JsValue, JsValue> {
        let s = self.sessions.get(session_id).ok_or_else(|| JsValue::from_str("Call not found"))?;
        let o = Object::new();
        let set = |k: &str, v: JsValue| Reflect::set(&o, &k.into(), &v);
        set("sessionId", session_id.into())?;
        set("role", (if s.is_caller { "caller" } else { "callee" }).into())?;
        set("durationSeconds", ((now_ms() - s.started_ms) / 1000.0).into())?;
        set("packetsSent", (s.packets_sent as f64).into())?;
        set("packetsReceived", (s.packets_received as f64).into())?;
        set("postQuantum", s.keys.pq_secret.is_some().into())?;
        Ok(o.into())
    }

    /// Plain description of what this engine really uses. Safe to show to users.
    pub fn get_security_info(&self) -> JsValue {
        let o = Object::new();
        let _ = Reflect::set(&o, &"mediaEncryption".into(), &"AES-256-GCM, new key for every packet (HKDF-SHA384)".into());
        let _ = Reflect::set(&o, &"keyAgreement".into(), &"Random key + Kyber post-quantum layer, delivered inside the end-to-end encrypted chat".into());
        let _ = Reflect::set(&o, &"postQuantum".into(), &JsValue::from_bool(self.config.enable_pq_encryption));
        let _ = Reflect::set(&o, &"paddingBytes".into(), &JsValue::from_f64(if self.config.enable_anti_forensics { self.config.packet_padding_size as f64 } else { 0.0 }));
        let _ = Reflect::set(&o, &"replayProtection".into(), &JsValue::from_bool(true));
        let _ = Reflect::set(&o, &"killSwitch".into(), &JsValue::from_bool(true));
        o.into()
    }
}

// ============================================================================
// KYBER KEYS (long-term identity key for chats and calls)
// ============================================================================

#[wasm_bindgen]
pub fn generate_kyber_keypair() -> std::result::Result<JsValue, JsValue> {
    let keys = keypair(&mut rand::thread_rng())
        .map_err(|e| JsValue::from_str(&format!("Keypair generation failed: {:?}", e)))?;
    let result = Object::new();
    Reflect::set(&result, &"publicKey".into(), &Uint8Array::from(&keys.public[..]).into())?;
    // The caller must store this ONLY in the encrypted Snapsa Vault and never send it anywhere.
    Reflect::set(&result, &"secretKey".into(), &Uint8Array::from(&keys.secret[..]).into())?;
    Ok(result.into())
}

/// Chat key agreement, initiator side. Returns { ciphertext, sharedSecret }.
/// ciphertext goes to the other person (via the server); sharedSecret becomes the chat root key.
#[wasm_bindgen]
pub fn kyber_encapsulate(peer_public: Vec<u8>) -> std::result::Result<JsValue, JsValue> {
    if peer_public.len() != KYBER_PUBLICKEYBYTES {
        return Err(JsValue::from_str("Invalid Kyber public key length"));
    }
    let (ct, ss) = encapsulate(&peer_public, &mut rand::thread_rng())
        .map_err(|e| JsValue::from_str(&format!("Kyber encapsulation failed: {:?}", e)))?;
    let result = Object::new();
    Reflect::set(&result, &"ciphertext".into(), &Uint8Array::from(&ct[..]).into())?;
    Reflect::set(&result, &"sharedSecret".into(), &Uint8Array::from(&ss[..]).into())?;
    Ok(result.into())
}

/// Chat key agreement, responder side. Returns the same 32-byte shared secret.
#[wasm_bindgen]
pub fn kyber_decapsulate(ciphertext: Vec<u8>, my_secret: Vec<u8>) -> std::result::Result<Vec<u8>, JsValue> {
    if ciphertext.len() != KYBER_CIPHERTEXTBYTES || my_secret.len() != KYBER_SECRETKEYBYTES {
        return Err(JsValue::from_str("Invalid Kyber sizes"));
    }
    let ss = decapsulate(&ciphertext, &my_secret)
        .map_err(|e| JsValue::from_str(&format!("Kyber decapsulation failed: {:?}", e)))?;
    Ok(ss.to_vec())
}

// ============================================================================
// ENCRYPTED SIGNALLING (SDP / ICE through the server)
// ============================================================================

/// AES-256-GCM. Output: base64(nonce(12) || ciphertext || tag). `aad` ties it to a call.
#[wasm_bindgen]
pub fn encrypt_signaling_message(data: &str, key_bytes: &[u8], aad: &str) -> std::result::Result<String, JsValue> {
    if key_bytes.len() < 32 {
        return Err(JsValue::from_str("Key must be at least 32 bytes"));
    }
    let mut nonce = [0u8; NONCE_SIZE];
    fill_random(&mut nonce)?;
    let key = LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, &key_bytes[..32]).map_err(|_| JsValue::from_str("Key creation failed"))?,
    );
    let mut buf = data.as_bytes().to_vec();
    key.seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(aad.as_bytes()), &mut buf)
        .map_err(|_| JsValue::from_str("Encryption failed"))?;
    let mut combined = Vec::with_capacity(NONCE_SIZE + buf.len());
    combined.extend_from_slice(&nonce);
    combined.extend_from_slice(&buf);
    Ok(base64::encode(&combined))
}

#[wasm_bindgen]
pub fn decrypt_signaling_message(encrypted: &str, key_bytes: &[u8], aad: &str) -> std::result::Result<String, JsValue> {
    if key_bytes.len() < 32 {
        return Err(JsValue::from_str("Key must be at least 32 bytes"));
    }
    let combined = base64::decode(encrypted).map_err(|e| JsValue::from_str(&format!("Base64 decode failed: {}", e)))?;
    if combined.len() < NONCE_SIZE + 16 {
        return Err(JsValue::from_str("Invalid encrypted data"));
    }
    let (nonce_bytes, ct) = combined.split_at(NONCE_SIZE);
    let mut nonce = [0u8; NONCE_SIZE];
    nonce.copy_from_slice(nonce_bytes);
    let key = LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, &key_bytes[..32]).map_err(|_| JsValue::from_str("Key creation failed"))?,
    );
    let mut data = ct.to_vec();
    let plain = key
        .open_in_place(Nonce::assume_unique_for_key(nonce), Aad::from(aad.as_bytes()), &mut data)
        .map_err(|_| JsValue::from_str("Decryption failed"))?;
    String::from_utf8(plain.to_vec()).map_err(|e| JsValue::from_str(&format!("UTF-8 decode failed: {}", e)))
}

/// Derives a 32-byte signalling key for one call from the call key packet's master key.
/// Both phones can compute it after accept_call/create_call, so SDP/ICE can be encrypted too.
#[wasm_bindgen]
pub fn derive_signaling_key(key_packet: Vec<u8>) -> std::result::Result<Vec<u8>, JsValue> {
    let fixed = 1 + MASTER_KEY_SIZE + MASTER_SALT_SIZE;
    if key_packet.len() < fixed || key_packet[0] != PACKET_FORMAT_VERSION {
        return Err(JsValue::from_str("Invalid key packet"));
    }
    let out = hkdf384::<32>(
        &key_packet[1 + MASTER_KEY_SIZE..fixed],
        &key_packet[1..1 + MASTER_KEY_SIZE],
        b"SNAPSA-CALL-SIGNALING-V1",
    )?;
    Ok(out.to_vec())
}
