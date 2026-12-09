// src/ScreenGuard.js
// Blocks screenshots, screen recording and the app-switcher preview while a protected screen (a burn-after-read message
// or story) is open. On Android this switches on the system's secure-window flag (FLAG_SECURE) through
// @capacitor/privacy-screen. It is switched on only while a protected screen is open and off again when it closes.
// If two protected screens are open at once, the protection stays on until the last one closes.
import { useEffect } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
// Registered by name, so the app still builds before the plugin is installed (it just can not block until it is).
const PrivacyScreen = registerPlugin('PrivacyScreen');

let openCount = 0;
let chain = Promise.resolve();      // enable/disable calls run one after another so they can not overtake each other

const run = (fn) => { chain = chain.then(fn).catch((e) => console.warn('[screen-guard]', e && e.message ? e.message : e)); return chain; };

async function turnOn() {
  await PrivacyScreen.enable({
    android: { dimBackground: true, privacyModeOnActivityHidden: 'splash' },
    ios: { blurEffect: 'dark', preventScreenshots: true },
  });
}

export function useScreenGuard(active) {
  useEffect(() => {
    if (!active || !Capacitor.isNativePlatform()) return undefined;
    openCount += 1;
    if (openCount === 1) run(turnOn);
    return () => {
      openCount = Math.max(0, openCount - 1);
      if (openCount === 0) run(() => PrivacyScreen.disable());
    };
  }, [active]);
}

// true when the phone can really block screenshots (the Android / iOS app). In a browser nothing can be blocked.
export const screenGuardAvailable = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };
