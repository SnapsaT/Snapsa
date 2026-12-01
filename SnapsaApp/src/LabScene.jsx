import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { SpaceshipLab } from './LabSpaceship.jsx';
import { Workstations } from './LabWorkstations.jsx';
import { HologramCore } from './LabHologram.jsx';
import { AlienScientist } from './LabAlien.jsx';

export const SCIENTIST_PROFILES = [
  {
    id: 'zyx',
    name: 'Dr. Zyx',
    role: 'Lead SNAPSA Architect',
    species: 'Zeta-Cyan Bio-Engineer',
    bio: 'Architecting SNAPSA’s core quantum compiler and zero-latency holographic shader pipeline at the main console.',
    task: 'Compiling @snapsa/core',
    bpm: '94 Hz',
    mode: 'sit-type',
    position: [-3.41, 0, -0.95],
    rotation: [0, 0.55 + Math.PI, 0],
    scale: 1.0,
    seed: 12,
    skinBase: '#45c7d4',
    skinMottle: '#20758c',
    skinSubsurface: '#6effe8',
    skinSpeckle: '#a6fff4',
    eyeColor: '#ffb732',
    eyeRim: '#2e1604',
    suitColor: '#1b2c47',
    accentColor: '#38f3ff',
    chirpPitch: 640
  },
  {
    id: 'kael',
    name: 'Kael-7',
    role: 'Quantum Holographer',
    species: 'Nebula-Indigo Savant',
    bio: 'Sculpts SNAPSA’s live 3D spatial interfaces directly inside the central quantum emitter field.',
    task: 'Tuning Holo-Mesh',
    bpm: '88 Hz',
    mode: 'hologram',
    position: [1.35, 0, 1.55],
    rotation: [0, -2.42, 0],
    scale: 1.04,
    seed: 29,
    skinBase: '#8a82e8',
    skinMottle: '#4c3fa6',
    skinSubsurface: '#c4b5ff',
    skinSpeckle: '#52ffda',
    eyeColor: '#42ffb8',
    eyeRim: '#083b2c',
    suitColor: '#212242',
    accentColor: '#42ffb8',
    chirpPitch: 740
  },
  {
    id: 'veeva',
    name: 'Veeva',
    role: 'Neural UI Engineer',
    species: 'Pearl-Mint Empath',
    bio: 'Calibrating SNAPSA’s adaptive bio-neural telemetry so every intergalactic node responds effortlessly.',
    task: 'Training Synapse UI',
    bpm: '102 Hz',
    mode: 'sit-type',
    position: [3.48, 0, -0.76],
    rotation: [0, -0.58 + Math.PI, 0],
    scale: 0.96,
    seed: 51,
    skinBase: '#78deb8',
    skinMottle: '#338a78',
    skinSubsurface: '#c8ffeb',
    skinSpeckle: '#ffdf8e',
    eyeColor: '#b37dff',
    eyeRim: '#240f4a',
    suitColor: '#19313d',
    accentColor: '#9b6bff',
    chirpPitch: 860
  },
  {
    id: 'pip',
    name: 'Pip',
    role: 'Systems Patrol Specialist',
    species: 'Solar-Coral Tinker',
    bio: 'Patrols the cryo-quantum pillars and checks SNAPSA server coherence across the orbital deck.',
    task: 'Inspecting Cryo-Bus',
    bpm: '116 Hz',
    mode: 'walk',
    position: [0, 0, 4.4],
    rotation: [0, 0, 0],
    scale: 0.93,
    seed: 77,
    initialProgress: 0.05,
    walkPath: [
      [0, 0, 4.4],
      [-3.5, 0, 3.6],
      [-5.1, 0, 0.9],
      [-1.8, 0, -3.5],
      [2.1, 0, -3.5],
      [5.0, 0, 0.9],
      [3.3, 0, 3.8]
    ],
    skinBase: '#e89d7c',
    skinMottle: '#a85144',
    skinSubsurface: '#ffd1b3',
    skinSpeckle: '#54ffd8',
    eyeColor: '#ffcf4d',
    eyeRim: '#3a1d06',
    suitColor: '#242942',
    accentColor: '#ffb84d',
    chirpPitch: 960
  }
];

export const CAMERA_PRESETS = {
  overview: { label: 'Lab Overview', pos: [0.4, 3.6, 7.6], target: [0, 1.15, -0.4] },
  core: { label: 'SNAPSA Core', pos: [2.6, 2.35, 3.3], target: [0, 1.45, 0] },
  zyx: { label: 'Dr. Zyx Desk', pos: [-1.75, 1.85, 0.75], target: [-3.6, 1.05, -1.35] },
  veeva: { label: 'Veeva Console', pos: [1.85, 1.85, 0.9], target: [3.65, 1.05, -1.15] },
  viewport: { label: 'Exoplanet View', pos: [0, 2.5, 3.6], target: [-1.5, 1.8, -10] }
};

// Slow cinematic drift around the lab (no touch controls, so the app stays fully usable on top)
function CameraRig() {
  const { camera } = useThree();
  const look = useRef(new THREE.Vector3(0, 1.4, -0.4));
  useFrame((state) => {
    const t = state.clock.elapsedTime * 0.07;
    const r = 6.2 + Math.sin(t * 0.7) * 0.9;
    camera.position.set(Math.sin(t) * r * 0.75, 2.6 + Math.sin(t * 1.3) * 0.5, Math.cos(t) * r * 0.55 + 3.2);
    camera.lookAt(look.current);
  });
  return null;
}

export function LabScene({
  activePreset,
  selectedScientist,
  onSelectScientist,
  highQuality
}) {
  return (
    <>
      <color attach="background" args={['#030712']} />
      <fog attach="fog" args={['#040915', 14, 42]} />

      <CameraRig />

      {/* Procedural Spaceship Studio IBL for realistic skin sheen, metal & wet eye catchlights */}
      <Environment resolution={highQuality ? 256 : 128}>
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#7be8ff"
          position={[0, 6, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[10, 4, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#ffb966"
          position={[-6, 2.5, 4]}
          rotation={[0, Math.PI / 3, 0]}
          scale={[5, 2, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.8}
          color="#9b6bff"
          position={[6, 3, -3]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[5, 2, 1]}
        />
      </Environment>

      {/* Cinematic Lighting Rig */}
      <ambientLight intensity={0.28} color="#8db8ff" />
      <hemisphereLight args={['#6be6ff', '#0b1326', 0.45]} />

      {/* Key Overhead Lab Light with crisp soft shadows */}
      <directionalLight
        position={[3.5, 6.8, 4.2]}
        intensity={1.65}
        color="#d8f4ff"
        castShadow
        shadow-mapSize-width={highQuality ? 2048 : 1024}
        shadow-mapSize-height={highQuality ? 2048 : 1024}
        shadow-camera-near={0.5}
        shadow-camera-far={22}
        shadow-camera-left={-7.5}
        shadow-camera-right={7.5}
        shadow-camera-top={7.5}
        shadow-camera-bottom={-7.5}
        shadow-bias={-0.0004}
      />

      {/* Central Hologram Bounce Fill */}
      <pointLight position={[0, 1.85, 0]} intensity={2.6} distance={7.5} color="#38f3ff" />
      {/* Warm Desk Console Glows */}
      <pointLight position={[-3.6, 1.35, -1.3]} intensity={1.1} distance={4.5} color="#42ffb8" />
      <pointLight position={[3.7, 1.35, -1.1]} intensity={1.1} distance={4.5} color="#a47aff" />

      {/* Subtle Ground Contact Shadows */}
      {highQuality && (
        <ContactShadows
          position={[0, 0.005, 0]}
          opacity={0.42}
          scale={16}
          blur={2.1}
          far={3.2}
          resolution={256}
          color="#02060f"
        />
      )}

      {/* Futuristic Laboratory Architecture & Space Backdrop */}
      <SpaceshipLab highQuality={highQuality} />
      <Workstations />
      <HologramCore highQuality={highQuality} />

      {/* Alien Scientific Team */}
      {SCIENTIST_PROFILES.map((profile) => (
        <AlienScientist
          key={profile.id}
          profile={profile}
          isSelected={selectedScientist?.id === profile.id}
          onSelect={onSelectScientist}
          highQuality={highQuality}
        />
      ))}
    </>
  );
}