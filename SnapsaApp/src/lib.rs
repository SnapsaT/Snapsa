// SnapsaApp/rust-security/src/lib.rs
// ============================================================================
// SNAPSA SECURITY MODULE (messages, posts, calls). Built with wasm-pack into src/snapsa_security.
// Separate from the identity module (ironclad_security / ZKPSNAK), which is not touched.
// ============================================================================

#[path = "MessageSecurity.rs"]
pub mod messagesecurity;
pub use messagesecurity::{
    derive_master_key, generate_root_key, generate_wipe_token, validate_file_size, validate_pin,
    validate_recording_seconds, SnapsaSecurity,
};

#[path = "PostEncryption.rs"]
pub mod postencryption;
pub use postencryption::*;

#[path = "CallSecurity.rs"]
pub mod call_security;
pub use call_security::{
    decrypt_signaling_message, derive_signaling_key, encrypt_signaling_message,
    generate_kyber_keypair, kyber_decapsulate, kyber_encapsulate, SecureCallEngine,
};
