// src/MysteryBox.jsx — the Mystery Box opening screen.
// A box sits at the bottom. Tap it: it shakes, the lid flies off, light and sparkles burst out,
// the prize rises above the box, and a sound plays (made in code, no sound file needed).
import React, { useEffect, useRef, useState } from 'react';

const RARITY = {
  common:    { label: 'Common',    color: '#9ca3af', glow: 'rgba(156,163,175,.55)' },
  rare:      { label: 'Rare',      color: '#60a5fa', glow: 'rgba(96,165,250,.6)' },
  epic:      { label: 'Epic',      color: '#f97316', glow: 'rgba(249,115,22,.65)' },
  legendary: { label: 'LEGENDARY', color: '#f0abfc', glow: 'rgba(217,70,239,.8)' },
};
const CONFETTI = ['🎁', '⭐', '💎', '🌹', '🔥', '💖', '👑', '✨', '🪙', '🎉'];

/* ── sound: a low rumble while it shakes, a pop when it opens, a chime that grows with rarity ── */
function useBoxSound() {
  const ctxRef = useRef(null);
  const get = () => {
    try {
      if (!ctxRef.current) ctxRef.current = new (window.AudioContext || window.webkitAudioContext)();
      if (ctxRef.current.state === 'suspended') ctxRef.current.resume();
      return ctxRef.current;
    } catch { return null; }
  };
  const tone = (ctx, f, t0, dur, type = 'sine', vol = 0.18, slideTo = null) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + dur + 0.05);
  };
  const noise = (ctx, t0, dur, vol = 0.25) => {
    const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1800; s.buffer = buf; g.gain.value = vol;
    s.connect(f).connect(g).connect(ctx.destination); s.start(t0);
  };
  return {
    rumble() { const c = get(); if (!c) return; const t = c.currentTime; tone(c, 70, t, 0.9, 'sawtooth', 0.12, 140); tone(c, 95, t + 0.1, 0.8, 'triangle', 0.08, 180); },
    open(rarity) {
      const c = get(); if (!c) return; const t = c.currentTime + 0.02;
      noise(c, t, 0.35, 0.3);                       // the pop and whoosh
      tone(c, 220, t, 0.25, 'square', 0.1, 880);    // lid flying up
      const notes = { common: [523, 659, 784], rare: [523, 659, 784, 1047], epic: [523, 659, 784, 1047, 1319], legendary: [523, 659, 784, 1047, 1319, 1568, 2093] }[rarity] || [523, 659, 784];
      notes.forEach((f, i) => { tone(c, f, t + 0.18 + i * 0.09, 0.55, 'triangle', 0.16); tone(c, f * 2, t + 0.18 + i * 0.09, 0.4, 'sine', 0.05); });
      if (rarity === 'legendary') for (let i = 0; i < 8; i++) tone(c, 2400 + Math.random() * 1800, t + 0.7 + i * 0.07, 0.25, 'sine', 0.04);
    },
  };
}

export default function MysteryBoxOverlay({ open, onClose, onOpen, renderReward, fromName, existing }) {
  const [phase, setPhase] = useState('closed');       // closed → shaking → open
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const sound = useBoxSound();
  const confetti = useRef(Array.from({ length: 14 }, (_, i) => ({
    e: CONFETTI[i % CONFETTI.length], a: (i / 14) * Math.PI + Math.PI, r: 110 + Math.random() * 120, d: Math.random() * 0.25, s: 20 + Math.random() * 16,
  }))).current;

  useEffect(() => { if (open) { setPhase('closed'); setErr(''); setResult(existing?.reward ? { reward: existing.reward, rarity: existing.rarity || 'common' } : null); } }, [open]);
  if (!open) return null;

  const tapBox = async () => {
    if (phase !== 'closed') return;
    setPhase('shaking'); sound.rumble();
    try {
      const [data] = await Promise.all([onOpen(), new Promise(r => setTimeout(r, 1000))]);
      setResult({ reward: data.reward, rarity: data.rarity || 'common' });
      sound.open(data.rarity || 'common');
      setPhase('open');
    } catch (e) { setErr(e?.message || 'Could not open the box'); setPhase('closed'); }
  };

  const R = RARITY[result?.rarity] || RARITY.common;
  const isOpen = phase === 'open';

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'radial-gradient(circle at 50% 70%, #3b0a5e 0%, #12061f 60%, #07030f 100%)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden', paddingBottom: 'calc(90px + env(safe-area-inset-bottom,0px))' }}>
      <style>{`
        @keyframes mbShake { 0%,100%{transform:translateX(0) rotate(0)} 20%{transform:translateX(-7px) rotate(-3deg)} 40%{transform:translateX(7px) rotate(3deg)} 60%{transform:translateX(-5px) rotate(-2deg)} 80%{transform:translateX(5px) rotate(2deg)} }
        @keyframes mbFloat { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-8px)} }
        @keyframes mbLid { 0%{transform:translateY(0) rotate(0)} 100%{transform:translateY(-190px) rotate(-38deg) translateX(-40px);opacity:0} }
        @keyframes mbBeam { 0%{opacity:0;transform:scaleY(.2)} 40%{opacity:1} 100%{opacity:.75;transform:scaleY(1)} }
        @keyframes mbRise { 0%{transform:translateY(120px) scale(.2);opacity:0} 60%{transform:translateY(-14px) scale(1.15);opacity:1} 100%{transform:translateY(0) scale(1);opacity:1} }
        @keyframes mbPulse { 0%,100%{filter:drop-shadow(0 0 14px var(--g))} 50%{filter:drop-shadow(0 0 34px var(--g))} }
        @keyframes mbBurst { 0%{transform:translate(0,0) scale(.3);opacity:0} 15%{opacity:1} 100%{transform:translate(var(--x),var(--y)) scale(1) rotate(var(--rot));opacity:0} }
        @keyframes mbText { 0%{opacity:0;transform:translateY(14px)} 100%{opacity:1;transform:none} }
      `}</style>

      <button onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: 'calc(14px + env(safe-area-inset-top,0px))', right: 16, background: 'rgba(255,255,255,.12)', border: 'none', color: 'white', width: 38, height: 38, borderRadius: '50%', fontSize: 18 }}>✕</button>

      {/* prize area (above the box) */}
      <div style={{ flex: 1, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', position: 'relative', '--g': R.glow }}>
        {!isOpen && (
          <div style={{ textAlign: 'center', color: 'white', padding: '0 24px' }}>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{fromName ? `${fromName} sent you a Mystery Box` : 'Mystery Box'}</div>
            <div style={{ color: '#c4b5fd', fontSize: 14, marginTop: 6 }}>{phase === 'shaking' ? 'Opening…' : 'Tap the box to open it'}</div>
            {err && <div style={{ color: '#fca5a5', fontSize: 13, marginTop: 10 }}>{err}</div>}
          </div>
        )}
        {isOpen && result && (
          <>
            <div style={{ position: 'absolute', bottom: 0, width: 150, height: 360, background: `linear-gradient(to top, ${R.glow}, transparent)`, filter: 'blur(14px)', transformOrigin: 'bottom', animation: 'mbBeam .7s ease-out forwards' }} />
            {confetti.map((c, i) => (
              <span key={i} style={{ position: 'absolute', bottom: 0, left: '50%', fontSize: c.s, '--x': `${Math.cos(c.a) * c.r}px`, '--y': `${Math.sin(c.a) * c.r * 1.7}px`, '--rot': `${(i % 2 ? 1 : -1) * 220}deg`, animation: `mbBurst 1.5s ${c.d}s ease-out forwards`, opacity: 0 }}>{c.e}</span>
            ))}
            <div style={{ animation: 'mbRise .8s .15s cubic-bezier(.2,1.4,.4,1) both, mbPulse 2s 1s infinite', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 132, height: 132, borderRadius: '50%', background: `radial-gradient(circle, ${R.glow}, transparent 70%)` }}>
              {renderReward(result.reward)}
            </div>
            <div style={{ animation: 'mbText .5s .7s both', textAlign: 'center', marginTop: 14, padding: '0 24px' }}>
              <div style={{ color: R.color, fontWeight: 900, letterSpacing: 2, fontSize: 12 }}>{R.label}</div>
              <div style={{ color: 'white', fontWeight: 900, fontSize: 24, marginTop: 4 }}>{result.reward?.name}</div>
              <div style={{ color: '#c4b5fd', fontSize: 13, marginTop: 6 }}>
                {result.reward?.kind === 'coins' ? 'Added to your Snapsa Coins' : result.reward?.kind === 'badge' ? 'Your pink badge is active now' : 'Added to your gifts'}
              </div>
              <button onClick={onClose} style={{ marginTop: 18, background: 'linear-gradient(135deg,#a21caf,#ec4899)', border: 'none', color: 'white', fontWeight: 800, fontSize: 15, padding: '12px 36px', borderRadius: 999 }}>Awesome</button>
            </div>
          </>
        )}
      </div>

      {/* the box */}
      <div onClick={tapBox} style={{ position: 'relative', width: 170, height: 150, cursor: isOpen ? 'default' : 'pointer', animation: phase === 'shaking' ? 'mbShake .28s infinite' : phase === 'closed' ? 'mbFloat 2.2s ease-in-out infinite' : 'none', filter: 'drop-shadow(0 12px 22px rgba(0,0,0,.6))' }}>
        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 105, borderRadius: '6px 6px 14px 14px', background: 'linear-gradient(160deg,#7e22ce,#c026d3 55%,#ec4899)', border: '2px solid rgba(255,255,255,.25)', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 26, marginLeft: -13, background: 'linear-gradient(90deg,#fde68a,#fbbf24,#fde68a)' }} />
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to bottom, rgba(255,255,255,.18), transparent 40%)' }} />
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 10, textAlign: 'center', fontSize: 30, fontWeight: 900, color: 'rgba(255,255,255,.35)' }}>?</div>
        </div>
        <div style={{ position: 'absolute', top: 0, left: -8, right: -8, height: 52, animation: isOpen ? 'mbLid .6s ease-in forwards' : 'none' }}>
          <div style={{ position: 'absolute', inset: 0, borderRadius: 10, background: 'linear-gradient(160deg,#9333ea,#d946ef 60%,#f472b6)', border: '2px solid rgba(255,255,255,.3)' }}>
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 26, marginLeft: -13, background: 'linear-gradient(90deg,#fde68a,#fbbf24,#fde68a)' }} />
          </div>
          <div style={{ position: 'absolute', left: '50%', top: -22, marginLeft: -34, width: 68, height: 30, display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ width: 30, height: 28, borderRadius: '70% 30% 70% 30%', background: '#fbbf24', border: '2px solid #f59e0b' }} />
            <span style={{ width: 30, height: 28, borderRadius: '30% 70% 30% 70%', background: '#fbbf24', border: '2px solid #f59e0b' }} />
          </div>
        </div>
      </div>
    </div>
  );
}
