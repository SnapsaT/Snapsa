// src/SnapsaCallCrypto.js
// Real encryption for Snapsa calls, using the Rust SecureCallEngine.
//  - The caller makes a fresh call key (plus a post-quantum Kyber layer) and locks it inside the end-to-end chat
//    with the other person, so the server only relays a scrambled box it can not open.
//  - Every audio / video frame is then encrypted with its own key (AES-256-GCM) before it leaves the phone,
//    and decrypted on the other phone (WebRTC "insertable streams").
//  - If either phone can not do this, the call still works but is NOT encrypted, and the call screen says so.
import { e2eEncrypt, e2eDecrypt, e2ePeerPublic, e2eIdentitySecret } from './SnapsaE2E';

let eng = null;
let engPromise = null;
const counters = new Map();   // callId -> next frame number (shared by audio + video so numbers never repeat)

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; };

async function engine() {
  if (eng) return eng;
  if (!engPromise) engPromise = (async () => {
    const m = await (await import('./IroncladLoader')).loadIronclad();
    eng = new m.SecureCallEngine({ enablePqEncryption: true, enableAntiForensics: false });
    return eng;
  })();
  return engPromise;
}

export const callCryptoSupported = () => typeof RTCRtpSender !== 'undefined' && typeof RTCRtpSender.prototype.createEncodedStreams === 'function';

// Caller: returns the sealed call key to put in the offer, or null (call goes ahead unencrypted)
export async function callSealOffer(peerId, callId) {
  try {
    if (!callCryptoSupported()) return null;
    const e = await engine();
    const pk = await e2ePeerPublic(peerId);
    if (!pk) return null;
    const packet = e.create_call(callId, pk);
    const sealed = await e2eEncrypt(peerId, b64(packet), { noCache: true });
    if (!sealed) { e.end_call(callId); return null; }
    counters.set(callId, 0);
    return sealed;
  } catch (err) { console.warn('[call-crypto] seal failed', err); return null; }
}

// Callee: opens the sealed call key. true = this phone will encrypt too.
export async function callOpenOffer(peerId, callId, sealed) {
  try {
    if (!sealed || !callCryptoSupported()) return false;
    const e = await engine();
    const txt = await e2eDecrypt(peerId, sealed, { noCache: true });
    if (!txt) return false;
    const secret = e2eIdentitySecret();
    if (!secret) return false;
    e.accept_call(callId, unb64(txt), secret);
    counters.set(callId, 0);
    return true;
  } catch (err) { console.warn('[call-crypto] open failed', err); return false; }
}

export function endCallCrypto(callId) {
  try { eng && eng.end_call(callId); } catch {}
  counters.delete(callId);
}
export function killCallCrypto(callId) { try { eng && eng.trigger_kill_switch(callId); } catch {} }

// how many starting bytes of a frame must stay readable so the sender / receiver can still cut it into packets
const clearBytes = (kind, frame) => kind === 'audio' ? 1 : (frame.type === 'key' ? 10 : 3);

// Put the encrypt step on what a phone SENDS. isActive() is false until both sides agreed (frames then pass through untouched).
export function protectSender(sender, kind, callId, isActive) {
  try {
    if (!sender || typeof sender.createEncodedStreams !== 'function') return false;
    const { readable, writable } = sender.createEncodedStreams();
    readable.pipeThrough(new TransformStream({
      transform(frame, ctl) {
        if (!isActive()) { ctl.enqueue(frame); return; }
        try {
          const skip = clearBytes(kind, frame);
          const d = new Uint8Array(frame.data);
          const md = typeof frame.getMetadata === 'function' ? frame.getMetadata() : {};
          const n = counters.get(callId) || 0; counters.set(callId, n + 1);
          const enc = eng.encrypt_rtp(callId, d.subarray(Math.min(skip, d.length)), { sequenceNumber: n & 0xffff, timestamp: Number(frame.timestamp || md.rtpTimestamp || 0), ssrc: Number(md.synchronizationSource || 0) });
          const out = new Uint8Array(Math.min(skip, d.length) + enc.length);
          out.set(d.subarray(0, Math.min(skip, d.length))); out.set(enc, Math.min(skip, d.length));
          frame.data = out.buffer;
          ctl.enqueue(frame);
        } catch (e) { /* never send a frame that failed to encrypt */ }
      },
    })).pipeTo(writable).catch(() => {});
    return true;
  } catch (e) { console.warn('[call-crypto] sender hook failed', e); return false; }
}

// ...and the decrypt step on what a phone RECEIVES
export function protectReceiver(receiver, kind, callId, isActive) {
  try {
    if (!receiver || typeof receiver.createEncodedStreams !== 'function') return false;
    const { readable, writable } = receiver.createEncodedStreams();
    readable.pipeThrough(new TransformStream({
      transform(frame, ctl) {
        if (!isActive()) { ctl.enqueue(frame); return; }
        try {
          const skip = clearBytes(kind, frame);
          const d = new Uint8Array(frame.data);
          if (d.length <= skip) return;
          const plain = eng.decrypt_rtp(callId, d.subarray(skip));
          const out = new Uint8Array(skip + plain.length);
          out.set(d.subarray(0, skip)); out.set(plain, skip);
          frame.data = out.buffer;
          ctl.enqueue(frame);
        } catch (e) { /* a frame that does not verify is thrown away */ }
      },
    })).pipeTo(writable).catch(() => {});
    return true;
  } catch (e) { console.warn('[call-crypto] receiver hook failed', e); return false; }
}

// Ask for VP8 on video: the other video formats can not be encrypted frame by frame
export function preferVp8(pc) {
  try {
    pc.getTransceivers().forEach(t => {
      if (!t.receiver || !t.receiver.track || t.receiver.track.kind !== 'video' || !t.setCodecPreferences) return;
      const caps = RTCRtpReceiver.getCapabilities('video');
      if (!caps) return;
      const keep = caps.codecs.filter(c => /VP8|rtx|red|ulpfec/i.test(c.mimeType));
      if (keep.some(c => /VP8/i.test(c.mimeType))) t.setCodecPreferences(keep);
    });
  } catch {}
}
