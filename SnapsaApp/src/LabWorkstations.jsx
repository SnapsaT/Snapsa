import React, { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createSnapsaScreen } from './LabScreens.js';

/**
 * Curved futuristic alien workstation with dual SNAPSA monitors,
 * holographic keyboard surface, and levitating ergonomic pod chair.
 */
function AlienWorkstation({ position, rotation, primaryVariant = 'core', secondaryVariant = 'neural' }) {
  const screen1 = useMemo(() => createSnapsaScreen(primaryVariant), [primaryVariant]);
  const screen2 = useMemo(() => createSnapsaScreen(secondaryVariant), [secondaryVariant]);
  const accumRef = React.useRef(0);

  useFrame((state, delta) => {
    accumRef.current += delta;
    // Update live SNAPSA monitor canvas at ~10 FPS for silky mobile performance
    if (accumRef.current > 0.1) {
      accumRef.current = 0;
      const t = state.clock.elapsedTime;
      screen1.draw(t);
      screen2.draw(t + 1.7);
    }
  });

  return (
    <group position={position} rotation={rotation}>
      {/* Sleek Cantilevered Desk Base */}
      <mesh position={[0, 0.36, -0.15]} castShadow receiveShadow>
        <boxGeometry args={[1.45, 0.72, 0.22]} />
        <meshStandardMaterial color="#142033" roughness={0.32} metalness={0.8} />
      </mesh>

      {/* Main Curved Desk Surface */}
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.15, 0.065, 0.88]} />
        <meshPhysicalMaterial
          color="#121e31"
          roughness={0.18}
          metalness={0.72}
          clearcoat={0.85}
          clearcoatRoughness={0.12}
        />
      </mesh>

      {/* Glowing Cyan Desk Rim */}
      <mesh position={[0, 0.72, 0.445]}>
        <boxGeometry args={[2.12, 0.018, 0.015]} />
        <meshBasicMaterial color="#38f3ff" />
      </mesh>

      {/* Holographic Touch-Keyboard Pad right under alien fingertips */}
      <mesh position={[0, 0.758, 0.22]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.72, 0.26]} />
        <meshBasicMaterial color="#38f3ff" transparent opacity={0.34} />
      </mesh>
      <mesh position={[0, 0.761, 0.22]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.04, 0.055, 24]} />
        <meshBasicMaterial color="#42ffb8" />
      </mesh>

      {/* Left Primary SNAPSA Monitor */}
      <group position={[-0.48, 1.18, -0.22]} rotation={[0.05, 0.22, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.98, 0.6, 0.035]} />
          <meshStandardMaterial color="#0b1322" roughness={0.25} metalness={0.88} />
        </mesh>
        <mesh position={[0, 0, 0.02]}>
          <planeGeometry args={[0.92, 0.54]} />
          <meshBasicMaterial map={screen1.texture} toneMapped={false} />
        </mesh>
      </group>

      {/* Right Secondary SNAPSA Monitor */}
      <group position={[0.52, 1.16, -0.18]} rotation={[0.05, -0.26, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.88, 0.54, 0.035]} />
          <meshStandardMaterial color="#0b1322" roughness={0.25} metalness={0.88} />
        </mesh>
        <mesh position={[0, 0, 0.02]}>
          <planeGeometry args={[0.82, 0.48]} />
          <meshBasicMaterial map={screen2.texture} toneMapped={false} />
        </mesh>
      </group>

      {/* Levitating Ergonomic Alien Chair at z=+0.76 */}
      <group position={[0, 0, 0.76]}>
        {/* Anti-Grav Hover Base */}
        <mesh position={[0, 0.06, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.3, 0.08, 24]} />
          <meshStandardMaterial color="#162438" roughness={0.3} metalness={0.82} />
        </mesh>
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.22, 0.28, 24]} />
          <meshBasicMaterial color="#38f3ff" transparent opacity={0.7} />
        </mesh>
        {/* Support Strut */}
        <mesh position={[0, 0.24, 0]}>
          <cylinderGeometry args={[0.045, 0.055, 0.36, 16]} />
          <meshStandardMaterial color="#273a57" roughness={0.28} metalness={0.85} />
        </mesh>
        {/* Cushioned Seat */}
        <mesh position={[0, 0.42, 0]} scale={[1.1, 0.35, 1.05]} castShadow receiveShadow>
          <sphereGeometry args={[0.21, 20, 14]} />
          <meshPhysicalMaterial color="#18273e" roughness={0.45} clearcoat={0.2} />
        </mesh>
        {/* Curved Backrest */}
        <mesh position={[0, 0.68, 0.2]} rotation={[0.14, 0, 0]} castShadow>
          <boxGeometry args={[0.36, 0.42, 0.055]} />
          <meshPhysicalMaterial color="#18273e" roughness={0.45} clearcoat={0.25} />
        </mesh>
      </group>
    </group>
  );
}

export function Workstations() {
  return (
    <group>
      {/* Main SNAPSA Architecture Desk (Dr. Zyx) */}
      <AlienWorkstation
        position={[-3.8, 0, -1.6]}
        rotation={[0, 0.55, 0]}
        primaryVariant="core"
        secondaryVariant="telemetry"
      />
      {/* Bio-Neural Interface Desk (Veeva) */}
      <AlienWorkstation
        position={[3.9, 0, -1.4]}
        rotation={[0, -0.58, 0]}
        primaryVariant="neural"
        secondaryVariant="core"
      />
    </group>
  );
}