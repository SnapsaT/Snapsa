/* tslint:disable */
/* eslint-disable */

export class Kex {
    free(): void;
    [Symbol.dispose](): void;
    constructor(public_key: Uint8Array | number[]);
    get ciphertext(): Uint8Array;
    set ciphertext(value: Uint8Array | number[]);
    get sharedSecret(): Uint8Array;
    set sharedSecret(value: Uint8Array | number[]);
}

export class Keys {
    free(): void;
    [Symbol.dispose](): void;
    constructor();
    readonly pubkey: Uint8Array;
    readonly secret: Uint8Array;
}

export class Params {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly ciphertextBytes: number;
    readonly publicKeyBytes: number;
    readonly secretKeyBytes: number;
    readonly sharedSecretBytes: number;
    static readonly ciphertextBytes: number;
    static readonly publicKeyBytes: number;
    static readonly secretKeyBytes: number;
    static readonly sharedSecretBytes: number;
}

export class SecureCallEngine {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * CALLEE: accepts the key packet that arrived through the end-to-end chat session.
     */
    accept_call(session_id: string, key_packet: Uint8Array | number[], my_kyber_secret: Uint8Array | number[]): void;
    /**
     * CALLER: creates the call keys. Returns the key packet to send to the callee through the
     * end-to-end chat session. `peer_kyber_public` is the callee's Kyber public key.
     */
    create_call(session_id: string, peer_kyber_public: Uint8Array | number[]): Uint8Array;
    decrypt_rtp(session_id: string, encrypted: Uint8Array | number[]): Uint8Array;
    /**
     * Encrypts one encoded audio/video frame. header = { sequenceNumber, timestamp, ssrc }.
     */
    encrypt_rtp(session_id: string, data: Uint8Array | number[], header_obj: any): Uint8Array;
    end_call(session_id: string): void;
    get_call_stats(session_id: string): any;
    /**
     * Plain description of what this engine really uses. Safe to show to users.
     */
    get_security_info(): any;
    has_call(session_id: string): boolean;
    constructor(config: any);
    /**
     * Wipes the call keys right now. Nothing can be encrypted or decrypted afterwards.
     */
    trigger_kill_switch(session_id: string): void;
}

export class SnapsaSecurity {
    free(): void;
    [Symbol.dispose](): void;
    clear_all_sessions(): void;
    /**
     * Removes the session and zeroizes its chains (Drop impl on Chain does the zeroizing).
     */
    clear_session(chat_id: string): void;
    decrypt(chat_id: string, ciphertext: Uint8Array | number[], aad: Uint8Array | number[]): Uint8Array;
    decrypt_ephemeral(chat_id: string, envelope: Uint8Array | number[], aad: Uint8Array | number[]): Uint8Array;
    encrypt(chat_id: string, plaintext: Uint8Array | number[], aad: Uint8Array | number[]): Uint8Array;
    /**
     * Encrypts, then wraps in an ephemeral envelope. `wipe_token` is required when destruct_type is "wipe".
     * Pass `wipe_token` (from generate_wipe_token) when destruct_type is "wipe". The server stores only its SHA-256.
     */
    encrypt_ephemeral(chat_id: string, plaintext: Uint8Array | number[], aad: Uint8Array | number[], destruct_type: string, param: number, wipe_token: string | null | undefined, screenshot_protection: boolean, prevent_forward: boolean): Uint8Array;
    ephemeral_attempt_view(message_id: string): any;
    ephemeral_cleanup(): any;
    ephemeral_is_destroyed(message_id: string): boolean;
    ephemeral_register(message_id: string, envelope: Uint8Array | number[]): void;
    ephemeral_remote_wipe(message_id: string, token: string): void;
    ephemeral_report_screenshot(message_id: string): any;
    /**
     * root_key: 32 bytes agreed out of band (e.g. from the key exchange).
     * is_initiator: true for the side that opened the chat. The two sides must disagree.
     */
    establish_session(chat_id: string, root_key: Uint8Array | number[], is_initiator: boolean): void;
    /**
     * Saves the session (both chains and any skipped keys) so it survives an app restart.
     * The caller must keep these bytes ONLY in encrypted storage (the Snapsa Vault).
     */
    export_session(chat_id: string): Uint8Array;
    has_session(chat_id: string): boolean;
    /**
     * Restores a session saved by export_session. Re-arms the auth TTL.
     */
    import_session(chat_id: string, data: Uint8Array | number[]): void;
    constructor();
    /**
     * Call after a successful server-side sign-in to re-arm the auth TTL.
     */
    renew_auth(chat_id: string): void;
    /**
     * Next send index for a chat. Lets the UI show sync state.
     */
    send_index(chat_id: string): number | undefined;
}

export function decapsulate(ct: Uint8Array | number[], sk: Uint8Array | number[]): Uint8Array;

/**
 * Decrypt all sensitive fields in an encrypted post.
 *
 * # Returns
 * Decrypted post as JSON string, with `_integrityValid` boolean added.
 * If ANY field fails integrity check, `_integrityValid` = false.
 */
export function decrypt_post(master_key_hex: string, user_id: string, encrypted_post_json: string): string;

/**
 * Decrypt a single post field and verify integrity.
 *
 * Returns JSON string of `FieldDecryptResult`.
 * If `integrity_valid` is false, the post was tampered with server-side.
 */
export function decrypt_post_field(master_key_hex: string, user_id: string, encrypted_field_json: string): string;

/**
 * Decrypt an array of posts in a single WASM call.
 * More efficient than calling decrypt_post N times from JS
 * (avoids JS↔WASM boundary overhead per post).
 *
 * # Arguments
 * * `master_key_hex`  – 32-byte hex master key
 * * `user_id`         – Authenticated user ID
 * * `posts_json`      – JSON array of encrypted post objects
 *
 * # Returns
 * JSON array of decrypted posts
 */
export function decrypt_posts_batch(master_key_hex: string, user_id: string, posts_json: string): string;

export function decrypt_signaling_message(encrypted: string, key_bytes: Uint8Array | number[], aad: string): string;

/**
 * PBKDF2-HMAC-SHA256, 600k rounds, 32-byte output. Salt must be at least 16 random bytes.
 */
export function derive_master_key(pin: string, salt: Uint8Array | number[]): Uint8Array;

/**
 * Derive a 32-byte post-encryption master key from the user's session key.
 * Call once per session. Store the result in memory only (never localStorage).
 *
 * post_master = HKDF(session_key, salt = "SNAPSA-POST-MASTER", info = userId)
 */
export function derive_post_master_key(session_key_hex: string, user_id: string): string;

/**
 * Derives a 32-byte signalling key for one call from the call key packet's master key.
 * Both phones can compute it after accept_call/create_call, so SDP/ICE can be encrypted too.
 */
export function derive_signaling_key(key_packet: Uint8Array | number[]): Uint8Array;

export function encapsulate(pk: Uint8Array | number[]): Kex;

/**
 * Encrypt all sensitive fields in a post JSON object.
 *
 * # Arguments
 * * `master_key_hex` – 32-byte hex master key
 * * `user_id`        – Authenticated user ID
 * * `post_json`      – Full post object as JSON string
 *
 * # Returns
 * JSON string of `PostEncryptionResult` — safe to send to server
 */
export function encrypt_post(master_key_hex: string, user_id: string, post_json: string): string;

/**
 * Encrypt a single post field.
 *
 * # Arguments
 * * `master_key_hex`  – 32-byte AES master key as hex string (from session)
 * * `user_id`         – Authenticated user ID (bound into HKDF)
 * * `post_id`         – post UUID (bound into HKDF salt, unique per post)
 * * `field_name`      – e.g. "content", "location" (bound into HKDF info)
 * * `plaintext`       – Raw field value (UTF-8 string)
 *
 * # Returns
 * JSON string of `EncryptedField`
 */
export function encrypt_post_field(master_key_hex: string, user_id: string, post_id: string, field_name: string, plaintext: string): string;

/**
 * AES-256-GCM. Output: base64(nonce(12) || ciphertext || tag). `aad` ties it to a call.
 */
export function encrypt_signaling_message(data: string, key_bytes: Uint8Array | number[], aad: string): string;

export function generate_kyber_keypair(): any;

/**
 * Generate a cryptographically random 32-byte key, hex-encoded.
 * Used for fresh key generation when no session key is available.
 */
export function generate_post_master_key(): string;

/**
 * Generate a standalone content integrity proof for a post.
 * Store this alongside the post as `zkProof`.
 * Anyone can call `verify_post_integrity` to check it later.
 */
export function generate_post_proof(content: string, post_id: string, user_id: string): string;

export function generate_root_key(): Uint8Array;

/**
 * Random 32-byte wipe token, hex. The sender keeps it. The server gets only its SHA-256.
 */
export function generate_wipe_token(): string;

/**
 * Get the encryption version of a post (for future migration).
 */
export function get_encryption_version(post_json: string): number;

/**
 * Check if a post object has encrypted fields (quick check without decrypting).
 */
export function is_post_encrypted(post_json: string): boolean;

export function keypair(): Keys;

/**
 * Chat key agreement, responder side. Returns the same 32-byte shared secret.
 */
export function kyber_decapsulate(ciphertext: Uint8Array | number[], my_secret: Uint8Array | number[]): Uint8Array;

/**
 * Chat key agreement, initiator side. Returns { ciphertext, sharedSecret }.
 * ciphertext goes to the other person (via the server); sharedSecret becomes the chat root key.
 */
export function kyber_encapsulate(peer_public: Uint8Array | number[]): any;

/**
 * Run a self-test of the encryption round-trip.
 * Returns true if all tests pass.
 */
export function self_test(): boolean;

export function validate_file_size(size: number): void;

export function validate_pin(pin: string): void;

export function validate_recording_seconds(seconds: number): void;

/**
 * Verify a post's content integrity without decrypting.
 * Useful for quick tamper-detection in the feed.
 *
 * Returns true if the content_hash matches the stored proof.
 */
export function verify_post_integrity(post_json: string, master_key_hex: string, user_id: string): boolean;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_get_params_ciphertextBytes: (a: number) => number;
    readonly __wbg_get_params_publicKeyBytes: (a: number) => number;
    readonly __wbg_get_params_secretKeyBytes: (a: number) => number;
    readonly __wbg_get_params_sharedSecretBytes: (a: number) => number;
    readonly __wbg_kex_free: (a: number, b: number) => void;
    readonly __wbg_keys_free: (a: number, b: number) => void;
    readonly __wbg_params_free: (a: number, b: number) => void;
    readonly __wbg_securecallengine_free: (a: number, b: number) => void;
    readonly __wbg_snapsasecurity_free: (a: number, b: number) => void;
    readonly decapsulate: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly decrypt_post: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly decrypt_post_field: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly decrypt_posts_batch: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly decrypt_signaling_message: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly derive_master_key: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly derive_post_master_key: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly derive_signaling_key: (a: number, b: number) => [number, number, number, number];
    readonly encapsulate: (a: number, b: number) => [number, number, number];
    readonly encrypt_post: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly encrypt_post_field: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => [number, number, number, number];
    readonly encrypt_signaling_message: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly generate_kyber_keypair: () => [number, number, number];
    readonly generate_post_master_key: () => [number, number, number, number];
    readonly generate_post_proof: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly generate_root_key: () => [number, number, number, number];
    readonly generate_wipe_token: () => [number, number, number, number];
    readonly get_encryption_version: (a: number, b: number) => number;
    readonly is_post_encrypted: (a: number, b: number) => number;
    readonly kex_ciphertext: (a: number) => [number, number];
    readonly kex_new: (a: number, b: number) => number;
    readonly kex_set_ciphertext: (a: number, b: number, c: number) => void;
    readonly kex_set_sharedSecret: (a: number, b: number, c: number) => void;
    readonly kex_sharedSecret: (a: number) => [number, number];
    readonly keypair: () => [number, number, number];
    readonly keys_new: () => [number, number, number];
    readonly keys_pubkey: (a: number) => [number, number];
    readonly keys_secret: (a: number) => [number, number];
    readonly kyber_decapsulate: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly kyber_encapsulate: (a: number, b: number) => [number, number, number];
    readonly params_ciphertextBytes: () => number;
    readonly params_publicKeyBytes: () => number;
    readonly params_secretKeyBytes: () => number;
    readonly params_sharedSecretBytes: () => number;
    readonly securecallengine_accept_call: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly securecallengine_create_call: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly securecallengine_decrypt_rtp: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly securecallengine_encrypt_rtp: (a: number, b: number, c: number, d: number, e: number, f: any) => [number, number, number];
    readonly securecallengine_end_call: (a: number, b: number, c: number) => void;
    readonly securecallengine_get_call_stats: (a: number, b: number, c: number) => [number, number, number];
    readonly securecallengine_get_security_info: (a: number) => any;
    readonly securecallengine_has_call: (a: number, b: number, c: number) => number;
    readonly securecallengine_new: (a: any) => number;
    readonly securecallengine_trigger_kill_switch: (a: number, b: number, c: number) => [number, number];
    readonly self_test: () => number;
    readonly snapsasecurity_clear_all_sessions: (a: number) => void;
    readonly snapsasecurity_clear_session: (a: number, b: number, c: number) => void;
    readonly snapsasecurity_decrypt: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly snapsasecurity_decrypt_ephemeral: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly snapsasecurity_encrypt: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly snapsasecurity_encrypt_ephemeral: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number) => [number, number, number, number];
    readonly snapsasecurity_ephemeral_attempt_view: (a: number, b: number, c: number) => [number, number, number];
    readonly snapsasecurity_ephemeral_cleanup: (a: number) => any;
    readonly snapsasecurity_ephemeral_is_destroyed: (a: number, b: number, c: number) => number;
    readonly snapsasecurity_ephemeral_register: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly snapsasecurity_ephemeral_remote_wipe: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly snapsasecurity_ephemeral_report_screenshot: (a: number, b: number, c: number) => any;
    readonly snapsasecurity_establish_session: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly snapsasecurity_export_session: (a: number, b: number, c: number) => [number, number, number, number];
    readonly snapsasecurity_has_session: (a: number, b: number, c: number) => number;
    readonly snapsasecurity_import_session: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly snapsasecurity_new: () => number;
    readonly snapsasecurity_renew_auth: (a: number, b: number, c: number) => [number, number];
    readonly snapsasecurity_send_index: (a: number, b: number, c: number) => [number, number];
    readonly validate_file_size: (a: number) => [number, number];
    readonly validate_pin: (a: number, b: number) => [number, number];
    readonly validate_recording_seconds: (a: number) => [number, number];
    readonly verify_post_integrity: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly ring_core_0_17_14__bn_mul_mont: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
