// src/MyData.jsx — "My data": see and download everything Snapsa stores about you (your own Decentralized ID view).
// 🚩 marks things that are kept but may not really be necessary.
import { useState } from 'react';
import { ArrowLeft, Download, ChevronDown, ChevronRight, Flag, ShieldCheck } from 'lucide-react';
import { E2EBackupCard } from './SnapsaRecovery';

const NEED = {
  needed: { label: 'Needed',  color: '#22c55e' },
  useful: { label: 'Useful',  color: '#22E4FF' },
  review: { label: 'Review',  color: '#FFD600' },
};

export default function MyDataScreen({ onClose, snapFetch, showToast, S }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState({});
  const [onlyFlags, setOnlyFlags] = useState(false);

  const load = async () => {
    setBusy(true); setErr('');
    try {
      const res = await snapFetch('/snapsa/my-data');
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not load your data');
      setData(d);
    } catch (e) {
      setErr(typeof navigator !== 'undefined' && navigator.onLine === false ? 'You need to be online to see this.' : (e.message || 'Could not load your data'));
    } finally { setBusy(false); }
  };

  const download = async () => {
    if (!data) return;
    try {
      const { saveTextFile } = await import('./native/SaveFileSafe');
      const r = await saveTextFile(`snapsa-my-data-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
      if (r.ok) showToast?.(`✅ Your data copy was saved to ${r.where}`, 'success');
      else if (!r.cancelled) showToast?.('Could not save the file. Your phone refused. Check Snapsa storage permission in phone settings', 'error');
    } catch { showToast?.('Could not save the file', 'error'); }
  };

  const secs = (data?.sections || []).filter((s) => !onlyFlags || s.flag);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'transparent', position: 'relative', zIndex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: `1px solid ${S.border}` }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><ArrowLeft size={20} style={{ color: 'white' }} /></button>
        <h2 style={{ color: 'white', fontWeight: 700 }}>My data</h2>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 90px' }}>
        <div style={{ background: S.card, border: `1px solid ${S.border}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <ShieldCheck size={18} style={{ color: S.cyan }} />
            <b style={{ color: 'white', fontSize: 14 }}>Your data, your copy</b>
          </div>
          <p style={{ color: S.gray, fontSize: 12.5, lineHeight: 1.5, margin: 0 }}>
            See everything Snapsa keeps about you and how it is stored. Passwords, keys and tokens are never shown. A 🚩 means the data is kept but may not really be necessary.
          </p>
        </div>

        {!data && (
          <button onClick={load} disabled={busy} style={{ width: '100%', padding: '14px 0', borderRadius: 12, background: S.pink, color: 'white', fontWeight: 700, fontSize: 14, border: 'none', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
            {busy ? 'Collecting your data…' : 'Show my data'}
          </button>
        )}
        {err && <p style={{ color: '#ef4444', fontSize: 13, marginTop: 10 }}>{err}</p>}

        {data && (
          <>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              {[['Groups', data.summary.sections], ['Records', data.summary.records], ['🚩 Flagged', data.summary.flagged]].map(([k, v]) => (
                <div key={k} style={{ flex: 1, background: S.card, border: `1px solid ${S.border}`, borderRadius: 12, padding: '10px 6px', textAlign: 'center' }}>
                  <div style={{ color: 'white', fontWeight: 800, fontSize: 18 }}>{v}</div>
                  <div style={{ color: S.gray, fontSize: 11 }}>{k}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <button onClick={download} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '12px 0', borderRadius: 12, background: S.pink, color: 'white', fontWeight: 700, fontSize: 13, border: 'none', cursor: 'pointer' }}>
                <Download size={15} /> Download copy
              </button>
              <button onClick={() => setOnlyFlags((v) => !v)} style={{ flex: 1, padding: '12px 0', borderRadius: 12, background: onlyFlags ? '#FFD600' : S.card, color: onlyFlags ? '#000' : 'white', fontWeight: 700, fontSize: 13, border: `1px solid ${S.border}`, cursor: 'pointer' }}>
                🚩 {onlyFlags ? 'Show all' : 'Only flagged'}
              </button>
            </div>

            {secs.map((s) => {
              const n = NEED[s.necessity] || NEED.useful;
              const isOpen = !!open[s.id];
              return (
                <div key={s.id} style={{ background: S.card, border: `1px solid ${s.flag ? '#FFD60088' : S.border}`, borderRadius: 14, marginBottom: 10, overflow: 'hidden' }}>
                  <button onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ color: 'white', fontWeight: 700, fontSize: 14 }}>{s.flag ? '🚩 ' : ''}{s.title}</div>
                      <div style={{ color: S.gray, fontSize: 11.5, marginTop: 2 }}>{s.count} record{s.count === 1 ? '' : 's'} · <span style={{ color: n.color, fontWeight: 700 }}>{n.label}</span></div>
                    </div>
                    {isOpen ? <ChevronDown size={16} style={{ color: S.gray }} /> : <ChevronRight size={16} style={{ color: S.gray }} />}
                  </button>
                  {isOpen && (
                    <div style={{ padding: '0 14px 14px' }}>
                      <p style={{ color: S.gray, fontSize: 12, margin: '0 0 6px' }}><b style={{ color: 'white' }}>What:</b> {s.purpose}</p>
                      <p style={{ color: S.gray, fontSize: 12, margin: '0 0 6px' }}><b style={{ color: 'white' }}>Why:</b> {s.why}</p>
                      {s.flag && s.flagWhy && <p style={{ color: '#FFD600', fontSize: 12, margin: '0 0 6px' }}>🚩 {s.flagWhy}</p>}
                      {s.fieldNotes?.filter((f) => f.flag).map((f) => (
                        <p key={f.field} style={{ color: '#FFD600', fontSize: 11.5, margin: '0 0 4px' }}><Flag size={10} style={{ display: 'inline', marginRight: 4 }} /><b>{f.field}</b>: {f.why}</p>
                      ))}
                      <pre style={{ background: 'rgba(0,0,0,.35)', color: '#d7cfee', fontSize: 10.5, lineHeight: 1.45, padding: 10, borderRadius: 10, maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '8px 0 0' }}>
                        {JSON.stringify(s.records.slice(0, 5), null, 1)}
                        {s.shown > 5 ? `\n… and ${s.shown - 5} more in the download` : ''}
                        {s.truncated ? `\n(The download holds the newest ${s.shown} of ${s.count}.)` : ''}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
            {!secs.length && <p style={{ color: S.gray, fontSize: 13, textAlign: 'center', padding: 20 }}>Nothing flagged.</p>}

            <E2EBackupCard showToast={showToast} S={S} />
            {data.storage && (
              <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'rgba(34,197,94,.08)', border: '1px solid rgba(34,197,94,.3)' }}>
                <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>🔒 How your content is really stored</div>
                {['messages', 'posts', 'stories'].map((k) => data.storage[k] && (
                  <p key={k} style={{ fontSize: 12, lineHeight: 1.5, margin: '4px 0', color: '#d7cfee' }}><strong style={{ textTransform: 'capitalize' }}>{k}:</strong> {data.storage[k].summary}</p>
                ))}
                {(data.storage.howItWorks || []).map((t, i) => <p key={'h' + i} style={{ fontSize: 11.5, lineHeight: 1.5, margin: '6px 0', color: S.gray }}>{t}</p>)}
                <div style={{ fontWeight: 700, fontSize: 12, marginTop: 8 }}>Not covered yet</div>
                {(data.storage.honestLimits || []).map((t, i) => <p key={'l' + i} style={{ fontSize: 11.5, lineHeight: 1.5, margin: '3px 0', color: S.gray }}>• {t}</p>)}
              </div>
            )}
            <p style={{ color: S.gray, fontSize: 11.5, lineHeight: 1.5, marginTop: 14 }}>
              {(data.alsoGoodToKnow || []).map((t) => `• ${t}`).join('\n')}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
