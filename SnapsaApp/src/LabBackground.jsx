// LabBackground.jsx — the alien lab as the app background (no sound, not touchable).
import React, { Suspense, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { LabScene } from './LabScene.jsx';

class LabBoundary extends React.Component {
  constructor(p) { super(p); this.state = { bad: false }; }
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch() {}
  render() { return this.state.bad ? this.props.fallback : this.props.children; }
}

const isPhone = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export default function LabBackground({ fallback = null }) {
  const [high] = useState(() => !isPhone());
  const [visible, setVisible] = useState(true);
  const [ready, setReady] = useState(false);

  // stop drawing when the app is in the background (saves battery)
  useEffect(() => {
    const f = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none', background: '#030712', overflow: 'hidden' }}>
      {fallback}
      <LabBoundary fallback={null}>
        <div style={{ position: 'absolute', inset: 0, opacity: ready ? 1 : 0, transition: 'opacity .8s ease' }}>
          <Canvas
            frameloop={visible ? 'always' : 'never'}
            shadows={high ? 'soft' : false}
            dpr={high ? [1, 1.6] : [1, 1.25]}
            camera={{ position: [0.4, 3.2, 7], fov: 50, near: 0.1, far: 90 }}
            gl={{ antialias: high, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.1 }}
            style={{ pointerEvents: 'none' }}
            onCreated={() => setTimeout(() => setReady(true), 400)}
          >
            <Suspense fallback={null}>
              <LabScene activePreset="overview" selectedScientist={null} onSelectScientist={() => {}} highQuality={high} />
            </Suspense>
          </Canvas>
        </div>
      </LabBoundary>
      {/* soft dark layer so text and buttons stay easy to read */}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(3,7,18,.55) 0%, rgba(3,7,18,.30) 45%, rgba(3,7,18,.62) 100%)' }} />
    </div>
  );
}
