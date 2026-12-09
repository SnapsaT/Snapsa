// src/SnapsaRecovery.jsx
// Recovery PIN screens for end-to-end messages.
//  - <E2ERecoveryPrompt/>  : shown automatically on a new phone / after reinstall when this account has a backup.
//  - <E2EBackupCard/>      : the card in "My data" where you turn the backup on, change the PIN or turn it off.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { e2eBackupInfo, e2eBackupCreate, e2eBackupDisable, e2eRestore, e2eSkipRestore, useE2ERestoreState, BACKUP_MIN_PIN } from './SnapsaE2E';

const box = { width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.18)', color: 'white', borderRadius: 12, padding: '12px 14px', fontSize: 16, margin: '6px 0' };
const btn = (bg) => ({ width: '100%', background: bg, border: 'none', color: 'white', fontWeight: 800, fontSize: 15, padding: '13px 0', borderRadius: 12, cursor: 'pointer', marginTop: 8 });

export function E2ERecoveryPrompt({ showToast }) {
  const state = useE2ERestoreState();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (state !== 'needed') return null;
  const go = async () => {
    setBusy(true); setErr('');
    const r = await e2eRestore(pin);
    setBusy(false);
    if (r.ok) { showToast?.(`✅ Your encrypted messages are back (${r.messages} restored)`, 'success'); setTimeout(() => { try { window.location.reload(); } catch {} }, 600); }
    else setErr(r.error || 'Could not restore');
  };
  const fresh = async () => {
    if (!window.confirm('Start fresh? Your old end-to-end messages will stay locked and can not be opened on this phone. New messages will work normally.')) return;
    setBusy(true); await e2eSkipRestore(); setBusy(false);
  };
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 100001, background: 'rgba(0,0,0,.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 420, background: '#14141f', borderRadius: 18, padding: 20, color: 'white' }}>
        <div style={{ fontSize: 34, textAlign: 'center' }}>🔐</div>
        <p style={{ fontWeight: 800, fontSize: 17, textAlign: 'center', margin: '6px 0' }}>Get your encrypted messages back</p>
        <p style={{ color: '#a9a3c2', fontSize: 13, lineHeight: 1.5, textAlign: 'center', margin: '0 0 10px' }}>This is a new phone (or a fresh install). Enter the recovery PIN you made, and your private chats will open here.</p>
        <input type="password" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Recovery PIN" style={box} />
        {err ? <p style={{ color: '#fca5a5', fontSize: 13, margin: '4px 0' }}>{err}</p> : null}
        <button disabled={busy || !pin} onClick={go} style={{ ...btn('linear-gradient(135deg,#c21bff,#7a00e6)'), opacity: busy || !pin ? .6 : 1 }}>{busy ? 'Working…' : 'Restore my messages'}</button>
        <button disabled={busy} onClick={fresh} style={{ ...btn('none'), color: '#a9a3c2', fontWeight: 600, fontSize: 13 }}>I do not have it. Start fresh</button>
        <p style={{ color: '#7d7796', fontSize: 11.5, lineHeight: 1.45, textAlign: 'center', margin: '8px 0 0' }}>Snapsa can not see your PIN and can not reset it.</p>
      </div>
    </div>, document.body);
}

export function E2EBackupCard({ showToast, S }) {
  const [info, setInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const refresh = () => e2eBackupInfo().then(setInfo);
  useEffect(() => { refresh(); }, []);
  const save = async () => {
    setErr('');
    if (pin.length < BACKUP_MIN_PIN) { setErr(`Use at least ${BACKUP_MIN_PIN} characters`); return; }
    if (pin !== pin2) { setErr('The two PINs are not the same'); return; }
    setBusy(true); const r = await e2eBackupCreate(pin); setBusy(false);
    if (r.ok) { setOpen(false); setPin(''); setPin2(''); showToast?.('✅ Recovery backup is on', 'success'); refresh(); } else setErr(r.error);
  };
  const off = async () => {
    if (!window.confirm('Turn the backup off and delete it? You will not be able to get your encrypted messages back on a new phone.')) return;
    setBusy(true); const r = await e2eBackupDisable(); setBusy(false);
    if (r.ok) { showToast?.('Backup deleted', 'info'); refresh(); } else showToast?.('Could not delete the backup', 'error');
  };
  const on = info && info.exists;
  return (
    <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'rgba(168,85,247,.08)', border: '1px solid rgba(168,85,247,.3)' }}>
      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 4 }}>🔐 Recovery PIN for encrypted messages</div>
      <p style={{ fontSize: 12, lineHeight: 1.5, margin: '4px 0', color: '#d7cfee' }}>
        {on ? `Backup is ON${info.updatedAt ? ' (last saved ' + new Date(info.updatedAt).toLocaleString() + ')' : ''}. If you log in on a new phone, enter your PIN and your private chats open there.`
            : 'Backup is OFF. If you lose this phone or reinstall Snapsa, your old encrypted messages can not be opened again.'}
      </p>
      <p style={{ fontSize: 11.5, lineHeight: 1.5, margin: '4px 0', color: '#a9a3c2' }}>Your messages are locked with your PIN on this phone before upload. Snapsa never sees the PIN, so we can not reset it. Use a phrase you will remember: the longer, the safer.</p>
      {!open && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button onClick={() => setOpen(true)} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: (S && S.pink) || '#c21bff', color: 'white', fontWeight: 700, cursor: 'pointer' }}>{on ? 'Change PIN' : 'Turn on backup'}</button>
          {on && <button disabled={busy} onClick={off} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(255,255,255,.25)', background: 'none', color: 'white', cursor: 'pointer' }}>Turn off</button>}
        </div>
      )}
      {open && (
        <div style={{ marginTop: 8 }}>
          <input type="password" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder={`Recovery PIN (at least ${BACKUP_MIN_PIN} characters)`} style={box} />
          <input type="password" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value)} placeholder="Type it again" style={box} />
          {err ? <p style={{ color: '#fca5a5', fontSize: 13, margin: '4px 0' }}>{err}</p> : null}
          <button disabled={busy} onClick={save} style={btn('linear-gradient(135deg,#c21bff,#7a00e6)')}>{busy ? 'Locking your backup…' : 'Save backup'}</button>
          <button onClick={() => { setOpen(false); setErr(''); }} style={{ ...btn('none'), color: '#a9a3c2', fontWeight: 600, fontSize: 13 }}>Cancel</button>
        </div>
      )}
    </div>
  );
}
