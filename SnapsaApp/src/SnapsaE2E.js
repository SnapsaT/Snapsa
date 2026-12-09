// src/SnapsaE2E.js
// End-to-end encryption for Snapsa chats, using the Rust module (SnapsaSecurity + Kyber).
//
// How it works, in plain words:
//  1. Every phone makes a post-quantum key pair (Kyber). The SECRET half stays inside the Snapsa Vault
//     (encrypted phone store). The PUBLIC half is uploaded so others can start a secret chat with you.
//  2. The first person to write in a chat seals a fresh secret to the other person's public key. Only the
//     other phone can open it. Both phones now hold the same chat key. The server never sees it.
//  3. Every message is scrambled with a key that changes after every message (a ratchet), then padded to a
//     fixed size. The server only stores scrambled text and can not read it.
//  4. If any step is not possible (the other person has not opened the new version yet, no key, module
//     failed) the message STILL sends, but the lock pill turns amber/red so you know it was not encrypted.
import { useEffect, useState, createElement as h } from 'react';

const te = new TextEncoder();
const td = new TextDecoder();
const CHUNK_BYTES = 3900;       // one encrypted block holds up to 4092 bytes; stay below
const MAX_CHUNKS = 8;

// ───────── small helpers ─────────
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; };
export const chatIdOf = (a, b) => [String(a), String(b)].sort().join('_');
async function sha256hex(str) {
  const d = await crypto.subtle.digest('SHA-256', te.encode(str));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('');
}
function splitUtf8(text) {
  const bytes = te.encode(text);
  if (bytes.length <= CHUNK_BYTES) return [bytes];
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    let end = Math.min(i + CHUNK_BYTES, bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;       // never cut a character in half
    out.push(bytes.slice(i, end));
    i = end;
  }
  return out;
}

// ───────── state ─────────
let deps = null;                       // { wasm: {SnapsaSecurity, generate_kyber_keypair, kyber_encapsulate, kyber_decapsulate}, vault }
let engine = null;                     // SnapsaSecurity instance
let me = null;                         // my user id
let api = null;                        // snapFetch(path, opts) -> Response
let identity = null;                   // { pub:b64, sec:b64, hash }
let uploaded = false;
let moduleError = null;
let startPromise = null;
let restoreState = 'none';           // 'none' | 'needed' (backup exists, waiting for the recovery PIN) | 'unknown' (offline, could not check)
let backupOn = null;                 // null = not checked yet
const sessions = new Map();            // chatId -> { hs, role }
const queues = new Map();              // chatId -> promise chain (one operation at a time per chat)
const status = new Map();              // peerId -> 'checking' | 'secure' | 'insecure' | 'failed'
const reasons = new Map();             // peerId -> short plain reason
const listeners = new Set();

const emit = () => listeners.forEach((f) => { try { f(); } catch {} });
function setStatus(peerId, s, reason) {
  const key = String(peerId);
  if (status.get(key) === s && reasons.get(key) === reason) return;
  status.set(key, s); reasons.set(key, reason || '');
  emit();
}
const serial = (chatId, fn) => {
  const prev = queues.get(chatId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(chatId, next);
  return next;
};
async function realDeps() {
  const [wasm, vault] = await Promise.all([
    import('./IroncladLoader').then((l) => l.loadIronclad()),
    import('./native/SnapsaVault'),
  ]);
  return { wasm, vault };
}
async function jget(path, opts) {
  const r = await api(path, opts);
  let data = null; try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data };
}

// ───────── start-up ─────────
export function e2eStart(userId, snapFetch) {
  if (me && String(me) !== String(userId)) { engine = null; identity = null; uploaded = false; sessions.clear(); status.clear(); reasons.clear(); startPromise = null; }
  me = String(userId); api = snapFetch;
  if (startPromise) return startPromise;
  startPromise = (async () => {
    try {
      if (!deps) deps = await realDeps();
      if (!engine) engine = new deps.wasm.SnapsaSecurity();
      let saved = await deps.vault.kvGet('secure', `identity:${me}`);
      if (saved) { try { identity = JSON.parse(saved); } catch { identity = null; } }
      if (!identity) {
        // A new phone / reinstall. If this account has a recovery backup we must NOT make a new key (that would lock the old messages
        // for good). We wait for the person to enter their recovery PIN, or to choose to start fresh.
        let meta = null;
        try { meta = await jget('/snapsa/e2e/backup/meta'); } catch {}
        if (!meta || !meta.ok) { restoreState = 'unknown'; startPromise = null; emit(); return; }       // offline: ask again later
        if (meta.data && meta.data.exists) { restoreState = 'needed'; emit(); return; }
        await makeFreshIdentity();
      }
      restoreState = 'none';
      moduleError = null;
      await uploadKey();
    } catch (e) {
      moduleError = e && e.message ? e.message : String(e);
      console.warn('[E2E] could not start', moduleError);
      status.forEach((_, k) => status.set(k, 'failed'));
      emit();
    }
  })();
  return startPromise;
}
async function makeFreshIdentity() {
  const kp = deps.wasm.generate_kyber_keypair();
  const pub = b64(kp.publicKey);
  identity = { pub, sec: b64(kp.secretKey), hash: await sha256hex(pub) };
  await deps.vault.kvSet('secure', `identity:${me}`, JSON.stringify(identity));
}
async function uploadKey() {
  if (uploaded || !identity || !api) return;
  try {
    const r = await jget('/snapsa/e2e/key', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ publicKey: identity.pub }) });
    if (r.ok) uploaded = true;
  } catch {}
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (restoreState === 'unknown' && me && api) e2eStart(me, api); uploadKey().then(() => { status.forEach((s, k) => { if (s === 'insecure') prepare(k); }); }); });
  window.addEventListener('snapsa:forceLogout', () => { engine = null; identity = null; uploaded = false; sessions.clear(); status.clear(); reasons.clear(); startPromise = null; me = null; });
}

// ───────── chat sessions ─────────
const sessKey = (chatId) => `session:${me}:${chatId}`;
async function persist(chatId) {
  try { await deps.vault.kvSet('secure', sessKey(chatId), JSON.stringify({ hs: sessions.get(chatId).hs, data: b64(engine.export_session(chatId)) })); } catch {}
  scheduleBackup();
}
// returns { hs } or null when a secure session can not be set up (and says why in `why`)
async function ensureSession(peerId) {
  const chatId = chatIdOf(me, peerId);
  if (moduleError) return { why: 'Encryption did not start: ' + String(moduleError).slice(0, 90) };
  if (restoreState === 'needed') return { why: 'Enter your recovery PIN to open your old encrypted messages' };
  if (!engine || !identity) { await startPromise; if (!engine || !identity) return { why: restoreState === 'needed' ? 'Enter your recovery PIN to open your old encrypted messages' : restoreState === 'unknown' ? 'You are offline, so encryption could not start yet' : 'Encryption did not start: ' + String(moduleError || 'unknown').slice(0, 90) }; }
  if (engine.has_session(chatId) && sessions.has(chatId)) { try { engine.renew_auth(chatId); } catch {} return sessions.get(chatId); }
  // saved session on this phone?
  const raw = await deps.vault.kvGet('secure', sessKey(chatId));
  if (raw) {
    try {
      const o = JSON.parse(raw);
      engine.import_session(chatId, unb64(o.data));
      sessions.set(chatId, { hs: o.hs });
      return sessions.get(chatId);
    } catch {}
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { why: 'You are offline and no secret chat key is saved yet' };
  // is there already a handshake?
  let hs = await jget(`/snapsa/e2e/handshake/${peerId}`);
  if (hs.status === 404) {
    const pk = await jget(`/snapsa/e2e/key/${peerId}`);
    if (!pk.ok) return { why: pk.status === 404 ? 'This person has not updated Snapsa yet, so there is no key to lock the chat with' : 'Could not reach the key service' };
    let enc;
    try { enc = deps.wasm.kyber_encapsulate(unb64(pk.data.publicKey)); } catch (e) { return { why: 'Their key could not be used' }; }
    const posted = await jget(`/snapsa/e2e/handshake/${peerId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ciphertext: b64(enc.ciphertext), responderKeyHash: pk.data.keyHash }) });
    if (!posted.ok) return { why: 'Could not start the secret chat' };
    hs = posted;
    // if two people wrote at the same time, the server keeps the first handshake; use whichever won
    if (String(posted.data.initiatorId) === me && posted.data.ciphertext === b64(enc.ciphertext)) {
      engine.establish_session(chatId, enc.sharedSecret, true);
      sessions.set(chatId, { hs: posted.data.id });
      await persist(chatId);
      return sessions.get(chatId);
    }
  } else if (!hs.ok) {
    return { why: 'Could not reach the key service' };
  }
  const d = hs.data;
  if (String(d.responderId) === me) {
    if (d.responderKeyHash !== identity.hash) return { why: 'This chat was locked with an older key of yours' };
    let secret;
    try { secret = deps.wasm.kyber_decapsulate(unb64(d.ciphertext), unb64(identity.sec)); } catch { return { why: 'Could not open the chat key' }; }
    engine.establish_session(chatId, secret, false);
    sessions.set(chatId, { hs: d.id });
    await persist(chatId);
    return sessions.get(chatId);
  }
  // I started this chat before but this phone has lost the session (reinstall / cleared data)
  return { why: 'This chat was locked on another install of Snapsa. Ask them to message you again after reinstalling' };
}

async function prepare(peerId) {
  const key = String(peerId);
  if (!me) return;
  if (!status.has(key)) setStatus(key, 'checking');
  try {
    await startPromise;
    const chatId = chatIdOf(me, key);
    const s = await serial(chatId, () => ensureSession(key));
    if (s && s.hs) setStatus(key, 'secure'); else setStatus(key, moduleError ? 'failed' : 'insecure', s && s.why);
  } catch (e) { setStatus(key, 'insecure', 'Could not set up encryption'); }
}
export const e2ePrepare = prepare;
export const e2eStatusOf = (peerId) => status.get(String(peerId)) || 'checking';
export const e2eReasonOf = (peerId) => reasons.get(String(peerId)) || '';

// ───────── encrypt / decrypt ─────────
// Returns { v:1, hs, ct:[…] } or null when it could not be encrypted (caller then sends normally and the pill warns).
export async function e2eEncrypt(peerId, text, opts = {}) {
  const key = String(peerId);
  try {
    if (!me) return null;
    await startPromise;
    const chatId = chatIdOf(me, key);
    const out = await serial(chatId, async () => {
      const s = await ensureSession(key);
      if (!s || !s.hs) { setStatus(key, moduleError ? 'failed' : 'insecure', s && s.why); return null; }
      const parts = splitUtf8(String(text));
      if (parts.length > MAX_CHUNKS) return null;
      const aad = te.encode(chatId);
      const ct = parts.map((p) => b64(engine.encrypt(chatId, p, aad)));
      await persist(chatId);
      const msg = { v: 1, hs: s.hs, ct };
      if (!opts.noCache) await deps.vault.kvSet('plain', `${chatId}:${await sha256hex(ct.join('.'))}`, String(text));   // your own copy: you can not unlock what you locked
      setStatus(key, 'secure');
      return msg;
    });
    return out;
  } catch (e) {
    console.warn('[E2E] encrypt failed', e);
    setStatus(key, 'insecure', 'Encryption failed for this message');
    return null;
  }
}

// Returns the readable text, or null if it can not be opened on this phone.
export async function e2eDecrypt(peerId, e2e, opts = {}) {
  const key = String(peerId);
  try {
    if (!e2e || !Array.isArray(e2e.ct) || !me) return null;
    const chatId = chatIdOf(me, key);
    const id = `${chatId}:${await sha256hex(e2e.ct.join('.'))}`;
    const cached = opts.noCache ? null : await deps.vault.kvGet('plain', id);
    if (cached != null) return cached;
    await startPromise;
    return await serial(chatId, async () => {
      const again = opts.noCache ? null : await deps.vault.kvGet('plain', id);
      if (again != null) return again;
      const s = await ensureSession(key);
      if (!s || !s.hs || s.hs !== e2e.hs) return null;
      const aad = te.encode(chatId);
      let out = '';
      const bytes = [];
      for (const c of e2e.ct) bytes.push(engine.decrypt(chatId, unb64(c), aad));
      const total = bytes.reduce((n, b) => n + b.length, 0);
      const all = new Uint8Array(total);
      let o = 0; for (const b of bytes) { all.set(b, o); o += b.length; }
      out = td.decode(all);
      await persist(chatId);
      if (!opts.noCache) await deps.vault.kvSet('plain', id, out);
      return out;
    });
  } catch (e) { return null; }
}

// ───────── for call encryption ─────────
export function e2eIdentitySecret() { return identity ? unb64(identity.sec) : null; }
const peerPub = new Map();
export async function e2ePeerPublic(peerId) {
  const k = String(peerId);
  if (peerPub.has(k)) return peerPub.get(k);
  try {
    await startPromise;
    const r = await jget(`/snapsa/e2e/key/${k}`);
    if (!r.ok) return null;
    const u = unb64(r.data.publicKey); peerPub.set(k, u); return u;
  } catch { return null; }
}

export const LOCKED_TEXT = '🔒 Encrypted message (can not be opened on this phone)';

// Opens every end-to-end message in a list. Mutates copies, never the originals.
export async function e2eOpenMessages(peerId, list) {
  if (!Array.isArray(list)) return list;
  const out = [];
  for (const m of list) {
    let x = m;
    if (x && x.e2e && !x.unsent) {
      const t = await e2eDecrypt(peerId, x.e2e);
      x = { ...x, text: t != null ? t : LOCKED_TEXT, _e2e: true, _e2eLocked: t == null };
    }
    // pink badge: copies of deleted / ghosted / edited messages are locked the same way
    if (x && x.kept && x.kept.e2e) {
      const t = await e2eDecrypt(peerId, x.kept.e2e);
      x = { ...x, kept: { ...x.kept, text: t != null ? t : LOCKED_TEXT } };
    }
    if (x && Array.isArray(x.editHistory)) {
      const hist = [];
      for (const e of x.editHistory) hist.push(e.e2e ? { ...e, text: (await e2eDecrypt(peerId, e.e2e)) ?? LOCKED_TEXT } : e);
      x = { ...x, editHistory: hist };
    }
    out.push(x);
  }
  return out;
}
// Chat list previews (the last message of each chat)
export async function e2eOpenThreads(threads) {
  if (!Array.isArray(threads)) return threads;
  const out = [];
  for (const t of threads) {
    const lm = t && t.lastMessage;
    if (lm && lm.e2e && !lm.unsent) {
      const peerId = String(lm.senderId) === me ? lm.receiverId : lm.senderId;
      const txt = await e2eDecrypt(peerId, lm.e2e);
      out.push({ ...t, lastMessage: { ...lm, text: txt != null ? txt : '🔒 Encrypted message', _e2e: true } });
    } else out.push(t);
  }
  return out;
}

// ───────── recovery backup (recovery PIN) ─────────
// Your keys and the messages you have already read are locked with a key made from your recovery PIN (PBKDF2, 600,000 rounds,
// then AES-256-GCM) BEFORE they leave the phone. The server keeps only the locked box and never gets the PIN.
const BACKUP_ITER = 600000;
export const BACKUP_MIN_PIN = 8;
async function pinKey(pin, salt, iter) {
  const base = await crypto.subtle.importKey('raw', te.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
async function gz(u8, dir) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = new Blob([u8]).stream().pipeThrough(dir === 'c' ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function buildPayload() {
  const sec = await deps.vault.kvAll('secure');
  const pl = await deps.vault.kvAll('plain');
  const out = { v: 1, me, secure: {}, plain: {} };
  for (const [k, v] of Object.entries(sec)) if (k === `identity:${me}` || k.startsWith(`session:${me}:`)) out.secure[k] = v;
  for (const [k, v] of Object.entries(pl)) if (k.split(':')[0].split('_').includes(me)) out.plain[k] = v;
  return out;
}
async function sealBackup(key, salt, iter) {
  const raw = te.encode(JSON.stringify(await buildPayload()));
  const z = await gz(raw, 'c');
  const body = z || raw;
  const plain = new Uint8Array(body.length + 1); plain[0] = z ? 1 : 0; plain.set(body, 1);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const blob = new Uint8Array(12 + ct.length); blob.set(iv); blob.set(ct, 12);
  return { blob: b64(blob), salt: b64(salt), iter };
}
async function putBackup(key, salt, iter) {
  const body = await sealBackup(key, salt, iter);
  const r = await jget('/snapsa/e2e/backup', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r;
}
async function loadBackupKey() {
  const raw = await deps.vault.kvGet('secure', `backupkey:${me}`);
  if (!raw) return null;
  try { const o = JSON.parse(raw); return { key: await crypto.subtle.importKey('raw', unb64(o.key), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']), salt: unb64(o.salt), iter: o.iter }; } catch { return null; }
}
let backupTimer = null;
function scheduleBackup() {
  if (!me || !deps || backupOn === false) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(async () => {
    try {
      const k = await loadBackupKey();
      backupOn = !!k;
      if (k && (typeof navigator === 'undefined' || navigator.onLine !== false)) await putBackup(k.key, k.salt, k.iter);
    } catch {}
  }, 120000);
}
export async function e2eBackupInfo() {
  try {
    await startPromise;
    const r = await jget('/snapsa/e2e/backup/meta');
    const k = deps && me ? await loadBackupKey() : null;
    return { ok: r.ok, exists: !!(r.data && r.data.exists), updatedAt: r.data && r.data.updatedAt, size: r.data && r.data.size, thisPhone: !!k };
  } catch { return { ok: false }; }
}
export async function e2eBackupCreate(pin) {
  try {
    if (!pin || pin.length < BACKUP_MIN_PIN) return { ok: false, error: `Use at least ${BACKUP_MIN_PIN} characters` };
    await startPromise;
    if (!identity) return { ok: false, error: 'Encryption is not ready yet' };
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await pinKey(pin, salt, BACKUP_ITER);
    const r = await putBackup(key, salt, BACKUP_ITER);
    if (!r.ok) return { ok: false, error: r.data && r.data.code === 'TOO_BIG' ? 'Your history is too big to back up' : 'Could not upload the backup. Check your connection' };
    const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', key));
    await deps.vault.kvSet('secure', `backupkey:${me}`, JSON.stringify({ salt: b64(salt), iter: BACKUP_ITER, key: b64(rawKey) }));
    backupOn = true;
    return { ok: true };
  } catch (e) { return { ok: false, error: 'Could not create the backup' }; }
}
export async function e2eBackupDisable() {
  try {
    const r = await jget('/snapsa/e2e/backup', { method: 'DELETE' });
    if (r.ok) { await deps.vault.kvDelete('secure', `backupkey:${me}`); backupOn = false; clearTimeout(backupTimer); }
    return { ok: r.ok };
  } catch { return { ok: false }; }
}
export async function e2eRestore(pin) {
  try {
    if (!deps) deps = await realDeps();
    const r = await jget('/snapsa/e2e/backup');
    if (!r.ok) return { ok: false, error: 'Could not get your backup. Check your connection' };
    const blob = unb64(r.data.blob);
    let plain;
    try {
      const key = await pinKey(pin || '', unb64(r.data.salt), r.data.iter);
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.subarray(0, 12) }, key, blob.subarray(12)));
      var restoredKey = key;
    } catch { return { ok: false, error: 'That PIN is not right' }; }
    let body = plain.subarray(1);
    if (plain[0] === 1) body = await gz(body, 'd');
    const pay = JSON.parse(td.decode(body));
    if (String(pay.me) !== String(me)) return { ok: false, error: 'This backup belongs to another account' };
    for (const [k, v] of Object.entries(pay.secure || {})) await deps.vault.kvSet('secure', k, v);
    for (const [k, v] of Object.entries(pay.plain || {})) await deps.vault.kvSet('plain', k, v);
    const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', restoredKey));
    await deps.vault.kvSet('secure', `backupkey:${me}`, JSON.stringify({ salt: r.data.salt, iter: r.data.iter, key: b64(rawKey) }));
    const saved = await deps.vault.kvGet('secure', `identity:${me}`);
    if (!saved) return { ok: false, error: 'The backup has no key in it' };
    identity = JSON.parse(saved); sessions.clear(); status.clear(); reasons.clear(); uploaded = false; backupOn = true;
    restoreState = 'none'; moduleError = null;
    await uploadKey();
    emit();
    return { ok: true, messages: Object.keys(pay.plain || {}).length };
  } catch (e) { return { ok: false, error: 'Could not restore the backup' }; }
}
// "Start fresh": old messages stay locked, new ones work. The old backup is kept until you delete it.
export async function e2eSkipRestore() {
  try { if (!deps) deps = await realDeps(); await makeFreshIdentity(); restoreState = 'none'; moduleError = null; uploaded = false; await uploadKey(); emit(); return true; } catch { return false; }
}
export const e2eRestoreState = () => restoreState;
export function useE2ERestoreState() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return restoreState;
}

// ───────── what the user sees ─────────
export function useE2EStatus(peerId) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!peerId) return undefined;
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    prepare(peerId);
    return () => { listeners.delete(f); };
  }, [peerId]);
  return peerId ? { state: e2eStatusOf(peerId), reason: e2eReasonOf(peerId) } : { state: 'checking', reason: '' };
}

let styled = false;
function ensureStyle() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = '@keyframes snapsaE2EStrobe{0%,100%{opacity:1;box-shadow:0 0 14px 2px rgba(255,176,0,.9)}50%{opacity:.25;box-shadow:0 0 0 0 rgba(255,176,0,0)}}';
  document.head.appendChild(st);
}
// Floating pin at the bottom of the chat. Green = locked. Strobing amber = not locked (messages still send).
// Red = the encryption module itself failed.
export function E2EPill({ peerId, onTap, bottom = 92 }) {
  ensureStyle();
  const { state, reason } = useE2EStatus(peerId);
  const secure = state === 'secure';
  const failed = state === 'failed';
  const checking = state === 'checking';
  const bg = secure ? '#16a34a' : failed ? '#dc2626' : checking ? '#64748b' : '#f59e0b';
  const label = secure ? 'End-to-end encrypted' : failed ? 'Encryption broken: not encrypted' : checking ? 'Checking encryption…' : 'Not encrypted';
  return h('div', {
    role: 'status', 'aria-live': 'polite',
    onClick: () => onTap && onTap(secure ? 'Only you and this person can read these messages. Snapsa can not.' : (reason || 'Messages you send now are NOT end-to-end encrypted.')),
    style: {
      position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: `calc(env(safe-area-inset-bottom, 0px) + ${bottom}px)`,
      zIndex: 60, display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 999, background: bg,
      color: secure || checking ? '#fff' : '#111', fontSize: 11, fontWeight: 700, letterSpacing: 0.2, userSelect: 'none', cursor: 'pointer',
      boxShadow: '0 2px 10px rgba(0,0,0,.35)', animation: (!secure && !checking) ? 'snapsaE2EStrobe 1s infinite' : 'none',
      pointerEvents: 'auto', whiteSpace: 'nowrap',
    },
  }, h('span', { 'aria-hidden': true }, secure ? '🔒' : '🔓'), label);
}

// For tests only
export const __test = { setDeps: (d) => { deps = d; }, reset: () => { engine = null; identity = null; uploaded = false; sessions.clear(); status.clear(); reasons.clear(); startPromise = null; me = null; moduleError = null; queues.clear(); } };
