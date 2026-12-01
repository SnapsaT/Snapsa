import React, { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAlienSkinTextures, getEyeIrisTexture } from './LabTextures.js';

/**
 * Sculpts an organic pear-shaped alien cranium with cheek swells, brow ridge, and tapered chin.
 */
function createSculptedHeadGeometry() {
  const geo = new THREE.SphereGeometry(0.215, 36, 28);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);

    // Elongate cranium slightly upward & back
    const ny = v.y / 0.215;
    const nz = v.z / 0.215;
    const nx = v.x / 0.215;

    if (ny > 0.1) {
      v.x *= 1 + ny * 0.14;
      v.z *= 1 + ny * 0.12;
      v.y *= 1.12;
    } else {
      // Softly taper jaw/chin
      const jawTaper = 1 + ny * 0.34;
      v.x *= Math.max(0.54, jawTaper);
      v.z *= Math.max(0.68, 1 + ny * 0.16);
      v.y *= 0.94;
    }

    // Subtle brow ridge & orbital cheek definition on front (+Z)
    if (nz > 0.35) {
      const brow = Math.exp(-Math.pow((ny - 0.16) * 4.5, 2)) * 0.016;
      const cheek = Math.exp(-Math.pow((ny + 0.15) * 4.2, 2)) * Math.exp(-Math.pow((Math.abs(nx) - 0.42) * 3.0, 2)) * 0.018;
      // Slight eye socket indentation
      const eyeIndent =
        Math.exp(-Math.pow((ny - 0.02) * 5.2, 2)) *
        Math.exp(-Math.pow((Math.abs(nx) - 0.40) * 4.0, 2)) *
        -0.022;
      v.z += brow + cheek + eyeIndent;
    }

    // Cute tiny nasal bridge
    if (nz > 0.72 && Math.abs(nx) < 0.16 && ny > -0.22 && ny < 0.06) {
      v.z += 0.018 * Math.cos((nx / 0.16) * (Math.PI / 2));
    }

    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Organic sculpted alien torso profile via LatheGeometry.
 */
function createTorsoGeometry() {
  const pts = [
    new THREE.Vector2(0.0, -0.02),
    new THREE.Vector2(0.115, 0.0),
    new THREE.Vector2(0.135, 0.09),
    new THREE.Vector2(0.11, 0.21),
    new THREE.Vector2(0.125, 0.31),
    new THREE.Vector2(0.088, 0.39),
    new THREE.Vector2(0.055, 0.42)
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.scale(1.08, 1.0, 0.82);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Fluted alien ear/fin attachment.
 */
function createEarFrillGeometry() {
  const pts = [
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.045, 0.05),
    new THREE.Vector2(0.028, 0.13),
    new THREE.Vector2(0.004, 0.19)
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.scale(0.45, 1.0, 1.25);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Detailed 4-fingered articulated alien hand (palm + thumb + 3 tapered digits).
 */
function AlienHand({ side = 1, skinMaterial, fingerRefs }) {
  return (
    <group>
      {/* Sculpted palm */}
      <mesh material={skinMaterial} scale={[0.85, 1.05, 0.55]} castShadow>
        <sphereGeometry args={[0.028, 14, 12]} />
      </mesh>
      {/* Thumb */}
      <group position={[-side * 0.022, -0.008, 0.014]} rotation={[0.4, 0, side * 0.55]}>
        <mesh material={skinMaterial} position={[0, -0.016, 0]} castShadow>
          <capsuleGeometry args={[0.007, 0.022, 6, 10]} />
        </mesh>
      </group>
      {/* 3 long dexterous alien fingers */}
      {[-0.014, 0, 0.014].map((xOff, idx) => (
        <group
          key={idx}
          ref={(el) => {
            if (fingerRefs) fingerRefs.current[idx] = el;
          }}
          position={[xOff, -0.024, 0.004]}
        >
          <mesh material={skinMaterial} position={[0, -0.018, 0]} castShadow>
            <capsuleGeometry args={[0.0062, 0.026, 6, 10]} />
          </mesh>
          <mesh material={skinMaterial} position={[0, -0.036, 0.004]} rotation={[0.25, 0, 0]}>
            <sphereGeometry args={[0.0072, 10, 8]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function AlienScientist({
  profile,
  onSelect,
  isSelected,
  highQuality = true
}) {
  const rootRef = useRef();
  const bodyBounceRef = useRef();
  const spineRef = useRef();
  const headRef = useRef();
  const earLRef = useRef();
  const earRRef = useRef();
  const eyeLidLRef = useRef();
  const eyeLidRRef = useRef();
  const irisLRef = useRef();
  const irisRRef = useRef();

  const armLRef = useRef();
  const forearmLRef = useRef();
  const armRRef = useRef();
  const forearmRRef = useRef();
  const fingersLRef = useRef([]);
  const fingersRRef = useRef([]);

  const thighLRef = useRef();
  const shinLRef = useRef();
  const thighRRef = useRef();
  const shinRRef = useRef();

  const [hovered, setHovered] = useState(false);
  const waveBurstRef = useRef(0);
  const walkProgressRef = useRef(profile.initialProgress ?? 0);

  // Smooth closed patrol path for walking scientist
  const walkCurve = useMemo(() => {
    if (!profile.walkPath) return null;
    return new THREE.CatmullRomCurve3(
      profile.walkPath.map((p) => new THREE.Vector3(...p)),
      true,
      'catmullrom',
      0.5
    );
  }, [profile.walkPath]);

  const headGeo = useMemo(() => createSculptedHeadGeometry(), []);
  const torsoGeo = useMemo(() => createTorsoGeometry(), []);
  const earGeo = useMemo(() => createEarFrillGeometry(), []);

  const skinTextures = useMemo(
    () =>
      getAlienSkinTextures({
        id: profile.id,
        baseHex: profile.skinBase,
        mottleHex: profile.skinMottle,
        subsurfaceHex: profile.skinSubsurface,
        speckleHex: profile.skinSpeckle,
        seed: profile.seed
      }),
    [profile]
  );

  const irisTex = useMemo(
    () => getEyeIrisTexture(profile.eyeColor, profile.eyeRim),
    [profile.eyeColor, profile.eyeRim]
  );

  const skinMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        map: skinTextures.map,
        bumpMap: skinTextures.bumpMap,
        bumpScale: 0.0038,
        roughnessMap: skinTextures.roughnessMap,
        roughness: 0.56,
        metalness: 0.02,
        clearcoat: 0.24,
        clearcoatRoughness: 0.36,
        sheen: 0.45,
        sheenRoughness: 0.55,
        sheenColor: new THREE.Color(profile.skinSubsurface)
      }),
    [skinTextures, profile.skinSubsurface]
  );

  const suitMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(profile.suitColor),
        roughness: 0.32,
        metalness: 0.28,
        clearcoat: 0.42,
        clearcoatRoughness: 0.25
      }),
    [profile.suitColor]
  );

  const corneaMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.16,
        roughness: 0.02,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.46,
        reflectivity: 1.0,
        depthWrite: false
      }),
    []
  );

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTan = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);

    if (waveBurstRef.current > 0) {
      waveBurstRef.current = Math.max(0, waveBurstRef.current - dt);
    }
    const excited = waveBurstRef.current > 0;

    // 1. Natural blinking cycle (randomized per alien phase)
    const blinkCycle = (t + profile.seed * 0.37) % 4.3;
    const isBlinking = blinkCycle > 4.06;
    const blinkAmt = isBlinking ? Math.sin(((blinkCycle - 4.06) / 0.24) * Math.PI) : 0;
    const lidPitch = THREE.MathUtils.lerp(-0.48, 0.22, blinkAmt) + (excited ? -0.08 : 0);

    if (eyeLidLRef.current && eyeLidRRef.current) {
      eyeLidLRef.current.rotation.x = lidPitch;
      eyeLidRRef.current.rotation.x = lidPitch;
    }

    // Subtle iris saccade
    if (irisLRef.current && irisRRef.current) {
      const lookX = Math.sin(t * 1.4 + profile.seed) * 0.08;
      const lookY = Math.cos(t * 0.9 + profile.seed) * 0.04;
      irisLRef.current.rotation.y = lookX;
      irisRRef.current.rotation.y = lookX;
      irisLRef.current.rotation.x = lookY;
      irisRRef.current.rotation.x = lookY;
    }

    // Ear frill micro-twitch
    if (earLRef.current && earRRef.current) {
      const earWave = Math.sin(t * 3.1 + profile.seed) * 0.06 + (excited ? Math.sin(t * 14) * 0.14 : 0);
      earLRef.current.rotation.z = 0.42 + earWave;
      earRRef.current.rotation.z = -0.42 - earWave;
    }

    // 2. Mode-specific animation kinematics
    if (profile.mode === 'sit-type') {
      // Seated ergonomic posture & rhythmic multi-finger typing
      if (bodyBounceRef.current) {
        bodyBounceRef.current.position.y = -0.24 + Math.sin(t * 2.2 + profile.seed) * 0.005;
      }
      if (spineRef.current) {
        spineRef.current.rotation.x = 0.16 + Math.sin(t * 1.8) * 0.025;
        spineRef.current.rotation.y = Math.sin(t * 0.7 + profile.seed) * 0.06;
      }
      if (headRef.current) {
        headRef.current.rotation.x = -0.06 + Math.sin(t * 1.5 + profile.seed) * 0.05;
        headRef.current.rotation.y =
          Math.sin(t * 0.55 + profile.seed) * 0.22 + (excited ? Math.sin(t * 9) * 0.12 : 0);
      }

      // Seated thighs & knees
      if (thighLRef.current && thighRRef.current && shinLRef.current && shinRRef.current) {
        thighLRef.current.rotation.x = -1.32;
        thighRRef.current.rotation.x = -1.32;
        shinLRef.current.rotation.x = 1.38;
        shinRRef.current.rotation.x = 1.38;
      }

      // Typing arms + wrists + staggered finger taps
      if (armLRef.current && armRRef.current && forearmLRef.current && forearmRRef.current) {
        const tapL = Math.sin(t * 12 + profile.seed) * 0.045;
        const tapR = Math.cos(t * 13.5 + profile.seed) * 0.045;

        armLRef.current.rotation.set(-0.78 + tapL, 0.18, 0.24);
        forearmLRef.current.rotation.set(-0.82 - tapL * 1.3, 0, -0.14);

        if (excited) {
          armRRef.current.rotation.set(-1.35, -0.2, -0.75 + Math.sin(t * 11) * 0.25);
          forearmRRef.current.rotation.set(-0.5, 0, -0.25);
        } else {
          armRRef.current.rotation.set(-0.78 + tapR, -0.18, -0.24);
          forearmRRef.current.rotation.set(-0.82 - tapR * 1.3, 0, 0.14);
        }
      }

      // Finger articulation typing
      fingersLRef.current.forEach((f, idx) => {
        if (f) f.rotation.x = -0.35 + Math.sin(t * 15 + idx * 1.9 + profile.seed) * 0.28;
      });
      fingersRRef.current.forEach((f, idx) => {
        if (f) f.rotation.x = -0.35 + Math.cos(t * 16 + idx * 2.1 + profile.seed) * 0.28;
      });
    } else if (profile.mode === 'hologram') {
      // Standing beside central SNAPSA hologram & gesturing in mid-air
      if (bodyBounceRef.current) {
        bodyBounceRef.current.position.y = Math.sin(t * 1.6) * 0.01;
      }
      if (spineRef.current) {
        spineRef.current.rotation.x = 0.04;
        spineRef.current.rotation.y = Math.sin(t * 0.6) * 0.12;
      }
      if (headRef.current) {
        headRef.current.rotation.x = -0.18 + Math.sin(t * 1.2) * 0.04;
        headRef.current.rotation.y = Math.sin(t * 0.75) * 0.18;
      }
      if (thighLRef.current && thighRRef.current && shinLRef.current && shinRRef.current) {
        thighLRef.current.rotation.set(-0.06, 0, 0.04);
        thighRRef.current.rotation.set(0.06, 0, -0.04);
        shinLRef.current.rotation.x = 0.06;
        shinRRef.current.rotation.x = 0.04;
      }

      if (armLRef.current && armRRef.current && forearmLRef.current && forearmRRef.current) {
        const gesture = Math.sin(t * 1.9);
        armLRef.current.rotation.set(-0.75 + gesture * 0.14, 0.22, 0.25);
        forearmLRef.current.rotation.set(-0.7 + Math.cos(t * 2.3) * 0.18, 0, -0.2);

        armRRef.current.rotation.set(
          excited ? -1.45 : -0.95 - gesture * 0.18,
          -0.25,
          excited ? -0.8 + Math.sin(t * 11) * 0.25 : -0.32
        );
        forearmRRef.current.rotation.set(-0.62 + Math.sin(t * 2.8) * 0.22, 0, 0.18);
      }

      fingersLRef.current.forEach((f, idx) => {
        if (f) f.rotation.x = -0.25 + Math.sin(t * 3 + idx) * 0.18;
      });
      fingersRRef.current.forEach((f, idx) => {
        if (f) f.rotation.x = -0.4 + Math.cos(t * 3.4 + idx) * 0.22;
      });
    } else if (profile.mode === 'walk' && walkCurve && rootRef.current) {
      // Natural patrol walk with periodic inspection pauses
      const pauseWindow = Math.sin(t * 0.42);
      const moveFactor = pauseWindow > 0.65 ? 0 : 1;

      walkProgressRef.current = (walkProgressRef.current + dt * 0.036 * moveFactor) % 1;
      walkCurve.getPointAt(walkProgressRef.current, tmpPos);
      walkCurve.getTangentAt(walkProgressRef.current, tmpTan);

      rootRef.current.position.lerp(tmpPos, 0.22);
      const targetYaw = Math.atan2(tmpTan.x, tmpTan.z);
      // Shortest angle interpolation
      let diff = targetYaw - rootRef.current.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rootRef.current.rotation.y += diff * Math.min(1, dt * 5.5);

      const stepPhase = t * 5.2;
      const stride = moveFactor * 0.48;

      if (bodyBounceRef.current) {
        bodyBounceRef.current.position.y = moveFactor ? Math.abs(Math.sin(stepPhase)) * 0.026 : Math.sin(t * 2) * 0.006;
      }
      if (spineRef.current) {
        spineRef.current.rotation.x = moveFactor ? 0.08 : 0.02;
        spineRef.current.rotation.z = moveFactor ? Math.sin(stepPhase) * 0.04 : 0;
      }
      if (headRef.current) {
        headRef.current.rotation.y = moveFactor ? Math.sin(t * 1.1) * 0.12 : Math.sin(t * 1.8) * 0.35;
        headRef.current.rotation.x = moveFactor ? -0.02 : -0.14;
      }

      if (thighLRef.current && thighRRef.current && shinLRef.current && shinRRef.current) {
        const s = Math.sin(stepPhase);
        thighLRef.current.rotation.x = s * stride;
        thighRRef.current.rotation.x = -s * stride;
        shinLRef.current.rotation.x = moveFactor ? Math.max(0.05, -Math.cos(stepPhase) * 0.55) : 0.05;
        shinRRef.current.rotation.x = moveFactor ? Math.max(0.05, Math.cos(stepPhase) * 0.55) : 0.05;
      }

      if (armLRef.current && armRRef.current && forearmLRef.current && forearmRRef.current) {
        const swing = Math.sin(stepPhase) * 0.34 * moveFactor;
        armLRef.current.rotation.set(-swing - 0.08, 0, 0.14);
        forearmLRef.current.rotation.set(-0.28, 0, 0);

        if (excited) {
          armRRef.current.rotation.set(-1.38, -0.15, -0.75 + Math.sin(t * 11) * 0.26);
          forearmRRef.current.rotation.set(-0.45, 0, 0.1);
        } else {
          armRRef.current.rotation.set(swing - 0.18, 0, -0.14);
          forearmRRef.current.rotation.set(moveFactor ? -0.35 : -0.85, 0, 0);
        }
      }
    }
  });

  const handleClick = (e) => {
    e.stopPropagation();
    waveBurstRef.current = 1.6;
    onSelect?.(profile);
  };

  return (
    <group
      ref={rootRef}
      position={profile.position}
      rotation={profile.rotation}
      scale={profile.scale ?? 1}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
    >
      {/* Selection / Hover Ring on Floor */}
      {(isSelected || hovered) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.28, 0.34, 32]} />
          <meshBasicMaterial
            color={isSelected ? '#42ffb8' : '#38f3ff'}
            transparent
            opacity={0.75}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Articulated Body Root */}
      <group ref={bodyBounceRef}>
        {/* Pelvis / Hip Joint Center (y=0.47 standing) */}
        <group position={[0, 0.47, 0]}>
          {/* Suit Pelvis */}
          <mesh material={suitMaterial} scale={[1.05, 0.72, 0.86]} castShadow receiveShadow>
            <sphereGeometry args={[0.125, 20, 16]} />
          </mesh>

          {/* Left Leg */}
          <group ref={thighLRef} position={[0.072, -0.02, 0]}>
            <mesh material={suitMaterial} position={[0, -0.11, 0]} castShadow>
              <capsuleGeometry args={[0.044, 0.15, 8, 12]} />
            </mesh>
            <group ref={shinLRef} position={[0, -0.22, 0]}>
              <mesh material={suitMaterial} position={[0, -0.105, 0]} castShadow>
                <capsuleGeometry args={[0.036, 0.145, 8, 12]} />
              </mesh>
              {/* Alien Lab Boot */}
              <mesh position={[0, -0.215, 0.026]} scale={[0.92, 0.56, 1.45]} castShadow>
                <sphereGeometry args={[0.048, 14, 12]} />
                <meshStandardMaterial color="#182438" roughness={0.28} metalness={0.6} />
              </mesh>
            </group>
          </group>

          {/* Right Leg */}
          <group ref={thighRRef} position={[-0.072, -0.02, 0]}>
            <mesh material={suitMaterial} position={[0, -0.11, 0]} castShadow>
              <capsuleGeometry args={[0.044, 0.15, 8, 12]} />
            </mesh>
            <group ref={shinRRef} position={[0, -0.22, 0]}>
              <mesh material={suitMaterial} position={[0, -0.105, 0]} castShadow>
                <capsuleGeometry args={[0.036, 0.145, 8, 12]} />
              </mesh>
              <mesh position={[0, -0.215, 0.026]} scale={[0.92, 0.56, 1.45]} castShadow>
                <sphereGeometry args={[0.048, 14, 12]} />
                <meshStandardMaterial color="#182438" roughness={0.28} metalness={0.6} />
              </mesh>
            </group>
          </group>

          {/* Spine & Upper Body */}
          <group ref={spineRef} position={[0, 0.04, 0]}>
            {/* Sculpted Exo-Suit Torso */}
            <mesh geometry={torsoGeo} material={suitMaterial} castShadow receiveShadow />

            {/* Utility Belt + Glowing Reactor Buckle */}
            <mesh position={[0, 0.045, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.122, 0.015, 10, 28]} />
              <meshStandardMaterial color="#1f2d45" roughness={0.28} metalness={0.75} />
            </mesh>
            <mesh position={[0, 0.045, 0.115]}>
              <boxGeometry args={[0.052, 0.03, 0.02]} />
              <meshStandardMaterial
                color={profile.accentColor}
                emissive={profile.accentColor}
                emissiveIntensity={1.6}
              />
            </mesh>

            {/* Glowing SNAPSA Chest Insignia */}
            <mesh position={[0.055, 0.275, 0.105]} rotation={[-0.18, 0.25, 0]}>
              <cylinderGeometry args={[0.024, 0.024, 0.008, 6]} />
              <meshStandardMaterial
                color="#38f3ff"
                emissive="#38f3ff"
                emissiveIntensity={1.8}
                roughness={0.2}
              />
            </mesh>

            {/* Tech Collar */}
            <mesh position={[0, 0.39, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.072, 0.014, 10, 24]} />
              <meshStandardMaterial color="#273954" roughness={0.25} metalness={0.7} />
            </mesh>

            {/* Left Arm */}
            <group ref={armLRef} position={[0.145, 0.33, 0]}>
              <mesh material={suitMaterial} position={[0, -0.085, 0]} castShadow>
                <capsuleGeometry args={[0.032, 0.12, 8, 12]} />
              </mesh>
              <group ref={forearmLRef} position={[0, -0.175, 0]}>
                <mesh material={skinMaterial} position={[0, -0.075, 0]} castShadow>
                  <capsuleGeometry args={[0.026, 0.11, 8, 12]} />
                </mesh>
                <group position={[0, -0.155, 0]}>
                  <AlienHand side={1} skinMaterial={skinMaterial} fingerRefs={fingersLRef} />
                </group>
              </group>
            </group>

            {/* Right Arm */}
            <group ref={armRRef} position={[-0.145, 0.33, 0]}>
              <mesh material={suitMaterial} position={[0, -0.085, 0]} castShadow>
                <capsuleGeometry args={[0.032, 0.12, 8, 12]} />
              </mesh>
              <group ref={forearmRRef} position={[0, -0.175, 0]}>
                <mesh material={skinMaterial} position={[0, -0.075, 0]} castShadow>
                  <capsuleGeometry args={[0.026, 0.11, 8, 12]} />
                </mesh>
                <group position={[0, -0.155, 0]}>
                  <AlienHand side={-1} skinMaterial={skinMaterial} fingerRefs={fingersRRef} />
                </group>
              </group>
            </group>

            {/* Neck & Sculpted Alien Head */}
            <group position={[0, 0.42, 0]}>
              <mesh material={skinMaterial} position={[0, 0.035, 0]} castShadow>
                <cylinderGeometry args={[0.042, 0.052, 0.09, 16]} />
              </mesh>

              <group ref={headRef} position={[0, 0.21, 0.015]}>
                {/* Sculpted Cranium */}
                <mesh geometry={headGeo} material={skinMaterial} castShadow receiveShadow />

                {/* Expressive Multi-Layered Eyes (Left & Right) */}
                {[-1, 1].map((side) => {
                  const isLeft = side === 1;
                  return (
                    <group
                      key={side}
                      position={[side * 0.084, 0.008, 0.165]}
                      rotation={[0, side * 0.24, 0]}
                    >
                      {/* Sclera Base */}
                      <mesh>
                        <sphereGeometry args={[0.056, highQuality ? 24 : 18, highQuality ? 20 : 14]} />
                        <meshPhysicalMaterial
                          color="#f3f7ff"
                          roughness={0.14}
                          clearcoat={0.85}
                          clearcoatRoughness={0.08}
                        />
                      </mesh>

                      {/* Fibrous Iris & Pupil Dome facing +Z */}
                      <group ref={isLeft ? irisLRef : irisRRef}>
                        <mesh position={[0, 0, 0.032]}>
                          <sphereGeometry args={[0.042, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.48]} />
                          <meshStandardMaterial
                            map={irisTex}
                            roughness={0.22}
                            emissive={profile.eyeColor}
                            emissiveIntensity={0.22}
                          />
                        </mesh>
                        <mesh position={[0, 0, 0.044]}>
                          <circleGeometry args={[0.039, 24]} />
                          <meshStandardMaterial
                            map={irisTex}
                            roughness={0.18}
                            emissive={profile.eyeColor}
                            emissiveIntensity={0.28}
                          />
                        </mesh>
                      </group>

                      {/* Outer Wet Cornea Dome for realistic studio catchlights */}
                      <mesh material={corneaMaterial}>
                        <sphereGeometry args={[0.0595, highQuality ? 24 : 16, highQuality ? 20 : 14]} />
                      </mesh>

                      {/* Sculpted Upper Eyelid (animates for blinking) */}
                      <group ref={isLeft ? eyeLidLRef : eyeLidRRef} rotation={[-0.48, 0, 0]}>
                        <mesh material={skinMaterial}>
                          <sphereGeometry args={[0.0615, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
                        </mesh>
                      </group>
                    </group>
                  );
                })}

                {/* Gentle Expressive Smile Curve */}
                <mesh position={[0, -0.098, 0.172]} rotation={[0.12, 0, Math.PI]}>
                  <torusGeometry args={[0.032, 0.0042, 8, 18, Math.PI * 0.72]} />
                  <meshStandardMaterial color={profile.skinMottle} roughness={0.45} />
                </mesh>

                {/* Translucent Fluted Alien Ear-Frills */}
                <group ref={earLRef} position={[0.205, 0.03, -0.025]} rotation={[0.1, -0.25, 0.42]}>
                  <mesh geometry={earGeo} material={skinMaterial} castShadow />
                </group>
                <group ref={earRRef} position={[-0.205, 0.03, -0.025]} rotation={[0.1, 0.25, -0.42]}>
                  <mesh geometry={earGeo} material={skinMaterial} castShadow />
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}