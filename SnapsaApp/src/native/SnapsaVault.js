// src/native/SnapsaVault.js
// Snapsa's own encrypted phone store ("Snapsa Vault").
// On the phone it is a SQLCipher database (encrypted SQLite) whose secret is kept in the phone's
// secure key store. In a browser (no SQLCipher) it falls back to IndexedDB with every record
// encrypted (AES-GCM, non-exportable key).
// It holds: (1) saved copies of what the server sent (api_cache), (2) saved media such as voice
// notes (media_cache). Everything here also lives on the server, so clearing it only means the
// app has to fetch it again while online.
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

const DB_NAME = 'snapsa_vault';
const MAX_API_ENTRY = 3 * 1024 * 1024;     // one saved response
const MAX_MEDIA_ENTRY = 8 * 1024 * 1024;   // one saved voice note / media file
const MAX_TOTAL = 150 * 1024 * 1024;       // oldest entries go beyond this
const native = Capacitor.isNativePlatform();

let mode = null;          // 'sqlcipher' | 'idb'
let readyPromise = null;
let db = null;            // SQLCipher connection

// ───────────── start-up ─────────────
async function initSqlcipher() {
  const { CapacitorSQLite, SQLiteConnection } = await import('@capacitor-community/sqlite');
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  const stored = await CapacitorSQLite.isSecretStored();
  if (!stored.result) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const pass = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await CapacitorSQLite.setEncryptionSecret({ passphrase: pass });
  }
  const consistent = (await sqlite.checkConnectionsConsistency()).result;
  const isConn = (await sqlite.isConnection(DB_NAME, false)).result;
  const conn = consistent && isConn
    ? await sqlite.retrieveConnection(DB_NAME, false)
    : await sqlite.createConnection(DB_NAME, true, 'secret', 1, false);
  await conn.open();
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS api_cache (k TEXT PRIMARY KEY, path TEXT, body TEXT NOT NULL, saved_at INTEGER NOT NULL, size INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS media_cache (k TEXT PRIMARY KEY, mime TEXT, data TEXT NOT NULL, saved_at INTEGER NOT NULL, size INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS secure_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, saved_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS e2e_plain (k TEXT PRIMARY KEY, v TEXT NOT NULL, saved_at INTEGER NOT NULL);
  `);
  db = conn;
}

async function removeOldPlainCache() {
  // The old build kept readable copies in files; wipe them once.
  try {
    if (!native || localStorage.getItem('snapsa_vault_migrated')) return;
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    await Filesystem.rmdir({ path: 'snapsa-cache', directory: Directory.Data, recursive: true }).catch(() => {});
    localStorage.setItem('snapsa_vault_migrated', '1');
  } catch {}
}

function ready() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    if (native) {
      try { await initSqlcipher(); mode = 'sqlcipher'; removeOldPlainCache(); return; }
      catch (e) { console.warn('[Vault] SQLCipher not available, using encrypted IndexedDB', e); }
    }
    mode = 'idb';
  })();
  return readyPromise;
}

// ───────────── IndexedDB fallback (encrypted) ─────────────
let idbP = null;
const idb = () => idbP || (idbP = new Promise((resolve, reject) => {
  const r = indexedDB.open('snapsa-vault', 2);
  r.onupgradeneeded = () => { const d = r.result; for (const n of ['api', 'media', 'keys', 'secure', 'plain']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); };
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
const idbTx = async (store, m, fn) => {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, m);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r && r.result);
    tx.onerror = () => reject(tx.error);
  });
};
let keyP = null;
const aesKey = () => keyP || (keyP = (async () => {
  let k = await idbTx('keys', 'readonly', (s) => s.get('k'));
  if (!k) {
    k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await idbTx('keys', 'readwrite', (s) => s.put(k, 'k'));
  }
  return k;
})());
const seal = async (buf) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), buf);
  return { iv, ct };
};
const unseal = async ({ iv, ct }) => crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(), ct);
const enc = new TextEncoder();
const dec = new TextDecoder();

// ───────────── helpers ─────────────
const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
  fr.onerror = () => reject(fr.error);
  fr.readAsDataURL(blob);
});
const base64ToBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const hash = (s) => {
  let a = 5381, b = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = ((a << 5) + a) ^ c; b = (c + (b << 6) + (b << 16) - b) | 0; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
};

// ───────────── secret keys and readable copies of end-to-end messages ─────────────
// 'secure' = your encryption keys and chat sessions. 'plain' = readable copies of messages you already
// opened (an end-to-end message can only be unlocked once, so the phone keeps the readable copy).
// Neither is ever removed by "Clear" and neither is ever sent to the server.
const KV = { secure: 'secure_kv', plain: 'e2e_plain' };
export async function kvSet(kind, key, value) {
  try {
    await ready();
    const now = Date.now();
    if (mode === 'sqlcipher') {
      await db.run(`INSERT OR REPLACE INTO ${KV[kind]}(k,v,saved_at) VALUES(?,?,?)`, [key, value, now]);
    } else {
      const sl = await seal(enc.encode(value));
      await idbTx(kind, 'readwrite', (st) => st.put({ savedAt: now, ...sl }, key));
    }
    return true;
  } catch { return false; }
}
export async function kvGet(kind, key) {
  try {
    await ready();
    if (mode === 'sqlcipher') {
      const r = await db.query(`SELECT v FROM ${KV[kind]} WHERE k = ?`, [key]);
      return r.values && r.values[0] ? r.values[0].v : null;
    }
    const rec = await idbTx(kind, 'readonly', (st) => st.get(key));
    return rec ? dec.decode(await unseal(rec)) : null;
  } catch { return null; }
}
export async function kvDelete(kind, key) {
  try {
    await ready();
    if (mode === 'sqlcipher') await db.run(`DELETE FROM ${KV[kind]} WHERE k = ?`, [key]);
    else await idbTx(kind, 'readwrite', (st) => st.delete(key));
  } catch {}
}
export async function kvAll(kind) {      // everything in one table as { key: value } (used to build the recovery backup)
  const out = {};
  try {
    await ready();
    if (mode === 'sqlcipher') {
      const r = await db.query(`SELECT k, v FROM ${KV[kind]}`);
      for (const row of r.values || []) out[row.k] = row.v;
    } else {
      const keys = await idbTx(kind, 'readonly', (st) => st.getAllKeys());
      for (const k of keys || []) { const v = await kvGet(kind, k); if (v != null) out[k] = v; }
    }
  } catch {}
  return out;
}
export async function kvCount(kind) {
  try {
    await ready();
    if (mode === 'sqlcipher') return (await db.query(`SELECT COUNT(*) AS c FROM ${KV[kind]}`)).values?.[0]?.c || 0;
    return (await idbTx(kind, 'readonly', (st) => st.count())) || 0;
  } catch { return 0; }
}
export async function kvWipeAll() {   // only used on logout/account removal
  try {
    await ready();
    if (mode === 'sqlcipher') { await db.run('DELETE FROM secure_kv', []); await db.run('DELETE FROM e2e_plain', []); }
    else { await idbTx('secure', 'readwrite', (st) => st.clear()); await idbTx('plain', 'readwrite', (st) => st.clear()); }
  } catch {}
}

// ───────────── saved server responses ─────────────
export async function putApi(key, path, body) {
  try {
    if (!body || body.length > MAX_API_ENTRY) return;
    await ready();
    const now = Date.now();
    if (mode === 'sqlcipher') {
      await db.run('INSERT OR REPLACE INTO api_cache(k,path,body,saved_at,size) VALUES(?,?,?,?,?)', [key, path, body, now, body.length]);
    } else {
      const s = await seal(enc.encode(body));
      await idbTx('api', 'readwrite', (st) => st.put({ path, savedAt: now, size: body.length, ...s }, key));
    }
    schedulePrune();
  } catch {}
}

export async function getApi(key) {
  try {
    await ready();
    if (mode === 'sqlcipher') {
      const r = await db.query('SELECT path, body, saved_at FROM api_cache WHERE k = ?', [key]);
      const row = r.values && r.values[0];
      return row ? { path: row.path, body: row.body, savedAt: row.saved_at } : null;
    }
    const rec = await idbTx('api', 'readonly', (st) => st.get(key));
    if (!rec) return null;
    return { path: rec.path, savedAt: rec.savedAt, body: dec.decode(await unseal(rec)) };
  } catch { return null; }
}

// ───────────── saved media (voice notes etc.) ─────────────
const mediaKey = (url) => `m_${hash(String(url).split('#')[0])}`;

export async function putMedia(url, blob) {
  try {
    if (!url || !blob || blob.size > MAX_MEDIA_ENTRY || /^(blob|data):/.test(url)) return false;
    await ready();
    const k = mediaKey(url);
    const now = Date.now();
    const mime = blob.type || 'audio/webm';
    if (mode === 'sqlcipher') {
      await db.run('INSERT OR REPLACE INTO media_cache(k,mime,data,saved_at,size) VALUES(?,?,?,?,?)', [k, mime, await blobToBase64(blob), now, blob.size]);
    } else {
      const s = await seal(await blob.arrayBuffer());
      await idbTx('media', 'readwrite', (st) => st.put({ mime, savedAt: now, size: blob.size, ...s }, k));
    }
    schedulePrune();
    return true;
  } catch { return false; }
}

export async function getMediaBlob(url) {
  try {
    await ready();
    const k = mediaKey(url);
    if (mode === 'sqlcipher') {
      const r = await db.query('SELECT mime, data FROM media_cache WHERE k = ?', [k]);
      const row = r.values && r.values[0];
      return row ? new Blob([base64ToBytes(row.data)], { type: row.mime || 'audio/webm' }) : null;
    }
    const rec = await idbTx('media', 'readonly', (st) => st.get(k));
    return rec ? new Blob([await unseal(rec)], { type: rec.mime }) : null;
  } catch { return null; }
}

const urlCache = new Map(); // media url -> blob: url for this session
export async function mediaObjectUrl(url) {
  if (urlCache.has(url)) return urlCache.get(url);
  const blob = await getMediaBlob(url);
  if (!blob) return null;
  const o = URL.createObjectURL(blob);
  urlCache.set(url, o);
  return o;
}

// Save a media file from the network for next time (only when online).
const inflight = new Set();
export async function saveMediaFromNetwork(url) {
  if (!url || inflight.has(url) || /^(blob|data):/.test(url)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  inflight.add(url);
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > MAX_MEDIA_ENTRY) return;
    await putMedia(url, await res.blob());
  } catch {} finally { inflight.delete(url); }
}

// React: use for <audio src>. Plays the saved copy when there is one (works offline),
// otherwise the normal link, and saves a copy in the background for next time.
export function useVaultMedia(src) {
  const [out, setOut] = useState(() => (src && urlCache.get(src)) || src);
  useEffect(() => {
    let alive = true;
    if (!src || /^(blob|data):/.test(src)) { setOut(src); return undefined; }
    mediaObjectUrl(src).then((local) => {
      if (!alive) return;
      if (local) setOut(local);
      else { setOut(src); saveMediaFromNetwork(src); }
    });
    return () => { alive = false; };
  }, [src]);
  return out;
}

// ───────────── size, clear, tidy ─────────────
export async function getStats() {
  await ready();
  const z = { mode, e2eKeys: 0, e2eReadable: 0, apiBytes: 0, apiCount: 0, mediaBytes: 0, mediaCount: 0, total: 0 };
  try {
    if (mode === 'sqlcipher') {
      const a = (await db.query('SELECT COALESCE(SUM(size),0) AS s, COUNT(*) AS c FROM api_cache')).values?.[0] || {};
      const m = (await db.query('SELECT COALESCE(SUM(size),0) AS s, COUNT(*) AS c FROM media_cache')).values?.[0] || {};
      z.apiBytes = a.s || 0; z.apiCount = a.c || 0; z.mediaBytes = m.s || 0; z.mediaCount = m.c || 0;
    } else {
      for (const [store, kb, kc] of [['api', 'apiBytes', 'apiCount'], ['media', 'mediaBytes', 'mediaCount']]) {
        const all = await idbTx(store, 'readonly', (st) => st.getAll());
        z[kc] = all.length; z[kb] = all.reduce((n, r) => n + (r.size || 0), 0);
      }
    }
  } catch {}
  z.e2eKeys = await kvCount('secure'); z.e2eReadable = await kvCount('plain');
  z.total = z.apiBytes + z.mediaBytes;
  return z;
}

export async function clearAll() {
  await ready();
  try {
    if (mode === 'sqlcipher') {
      await db.run('DELETE FROM api_cache', []);
      await db.run('DELETE FROM media_cache', []);
      try { await db.execute('VACUUM;'); } catch {}
    } else {
      await idbTx('api', 'readwrite', (st) => st.clear());
      await idbTx('media', 'readwrite', (st) => st.clear());
    }
  } catch {}
  urlCache.forEach((o) => { try { URL.revokeObjectURL(o); } catch {} });
  urlCache.clear();
  window.dispatchEvent(new CustomEvent('snapsa:vaultCleared'));
}

let pruneT = null;
function schedulePrune() { if (!pruneT) pruneT = setTimeout(() => { pruneT = null; prune(); }, 20000); }
async function prune() {
  try {
    const st = await getStats();
    if (st.total <= MAX_TOTAL) return;
    let over = st.total - MAX_TOTAL * 0.8;
    if (mode === 'sqlcipher') {
      // media first (biggest), oldest first, then old responses
      for (const [table, col] of [['media_cache', 'size'], ['api_cache', 'size']]) {
        if (over <= 0) break;
        const rows = (await db.query(`SELECT k, ${col} AS s FROM ${table} ORDER BY saved_at ASC LIMIT 200`)).values || [];
        for (const r of rows) {
          if (over <= 0) break;
          await db.run(`DELETE FROM ${table} WHERE k = ?`, [r.k]);
          over -= r.s || 0;
        }
      }
    } else {
      await clearAll();
    }
  } catch {}
}

export const formatBytes = (n) => {
  if (!n) return '0 MB';
  if (n < 1024 * 1024) return `${Math.max(0.01, n / 1048576).toFixed(2)} MB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
};

if (typeof window !== 'undefined') {
  window.addEventListener('snapsa:forceLogout', () => { clearAll(); });
}
