// SnapsaApp/src/lib.rs
// ============================================================================
// SNAPSA SECURITY - WASM ENTRY POINT
// Built with wasm-pack into the file the app imports as './ironclad_security'.
// ============================================================================

pub use secrecy::{ExposeSecret, Secret};

// Identity (unchanged, postponed)
//#[path = "ZKPSNAK.rs"]
//pub mod zkpsnak;
//pub use zkpsnak::{generate_login_proof, to_js_error};

// End-to-end chat encryption (ratchet sessions, ephemeral messages, PIN key derivation)
#[path = "MessageSecurity.rs"]
pub mod messagesecurity;
pub use messagesecurity::{
    derive_master_key, generate_root_key, generate_wipe_token, validate_file_size, validate_pin,
    validate_recording_seconds, SnapsaSecurity,
};

// Post field encryption (same format the server uses to store posts encrypted)
#[path = "PostEncryption.rs"]
pub mod postencryption;
pub use postencryption::*;

// Calls: key agreement, per-frame media encryption, encrypted signalling, Kyber keys
#[path = "CallSecurity.rs"]
pub mod call_security;
pub use call_security::{
    decrypt_signaling_message, derive_signaling_key, encrypt_signaling_message,
    generate_kyber_keypair, kyber_decapsulate, kyber_encapsulate, SecureCallEngine,
};
