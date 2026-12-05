// src/bubbleTheme.js — chat bubble colours that keep changing all day, the same on BOTH phones in a chat.
// The colours walk through a Snapsa palette (hot chocolate → brown → caramel → gold → pearl → mint → green → teal → sky → blue → indigo →
// violet → magenta → hot pink → rose → red → orange → back to hot chocolate) and then start over, again and again.
// Colour is worked out from the clock, so both people see the same thing without anything being sent.
import { useEffect, useState } from 'react';

// [name, hue, saturation, lightness] — kept dark/rich enough that white text is always readable
const PALETTE = [
  ['Hot chocolate', 22, 48, 24], ['Brown', 26, 50, 32], ['Caramel', 30, 68, 40], ['Gold', 43, 82, 38],
  ['Pearl', 40, 14, 46], ['Mint', 160, 52, 36], ['Green', 135, 58, 34], ['Teal', 178, 70, 30],
  ['Sky', 200, 80, 42], ['Blue', 220, 78, 46], ['Indigo', 248, 62, 46], ['Violet', 275, 62, 44],
  ['Magenta', 305, 66, 40], ['Hot pink', 330, 84, 46], ['Rose', 348, 66, 44], ['Red', 2, 74, 42], ['Orange', 20, 88, 44],
];
const STEP_MS = 6 * 60 * 1000;                         // one colour to the next every 6 minutes (full circle ≈ 1h 42m)

const mix = (a, b, t) => a + (b - a) * t;
const hueMix = (a, b, t) => { let d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };

function colourAt(pos) {
  const n = PALETTE.length, p = ((pos % n) + n) % n, i = Math.floor(p), t = p - i;
  const A = PALETTE[i], B = PALETTE[(i + 1) % n];
  const h = hueMix(A[1], B[1], t), s = mix(A[2], B[2], t), l = mix(A[3], B[3], t);
  return { name: t < 0.5 ? A[0] : B[0], h, s, l };
}
const toTheme = (c) => ({
  name: c.name,
  bg: `linear-gradient(135deg, hsl(${c.h.toFixed(0)} ${c.s.toFixed(0)}% ${(c.l + 6).toFixed(0)}%) 0%, hsl(${((c.h + 14) % 360).toFixed(0)} ${c.s.toFixed(0)}% ${Math.max(14, c.l - 10).toFixed(0)}%) 100%)`,
  border: `1px solid hsla(${c.h.toFixed(0)} ${c.s.toFixed(0)}% ${Math.min(80, c.l + 26).toFixed(0)}% / .55)`,
  glow: `0 0 16px hsla(${c.h.toFixed(0)} ${c.s.toFixed(0)}% ${Math.min(70, c.l + 14).toFixed(0)}% / .38)`,
});

// Two colours that are far apart on the circle: one for each person in the chat.
export function bubbleThemeNow(now = Date.now()) {
  const pos = now / STEP_MS, half = PALETTE.length / 2;
  return { a: toTheme(colourAt(pos)), b: toTheme(colourAt(pos + half)) };
}

export function useBubbleTheme() {
  const [t, setT] = useState(() => bubbleThemeNow());
  useEffect(() => {
    const tick = () => setT(bubbleThemeNow());
    const i = setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', tick); };
  }, []);
  return t;
}

// Who gets which colour: decided from the two user ids, so both phones agree (my bubbles are the same colour on my phone and on theirs).
export const bubblePair = (theme, myId, otherId) => (String(myId) < String(otherId) ? { mine: theme.a, theirs: theme.b } : { mine: theme.b, theirs: theme.a });
