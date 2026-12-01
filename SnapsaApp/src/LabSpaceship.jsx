import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MeshReflectorMaterial, Stars } from '@react-three/drei';
import * as THREE from 'three';
import { getDeckGridTextures, getMetalHullTextures } from './LabTextures.js';

/**
 * Custom Fresnel atmosphere exoplanet visible through the panoramic viewport.
 */
function ExoplanetBackdrop() {
  const planetRef = useRef();

  const atmosMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.BackSide,
        uniforms: {
          uColor: { value: new THREE.Color('#38f3ff') }
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            float rim = pow(0.68 - dot(vNormal, vViewDir), 3.4);
            gl_FragColor = vec4(uColor, clamp(rim * 0.95, 0.0, 0.9));
          }
        `
      }),
    []
  );

  useFrame((_, delta) => {
    if (planetRef.current) {
      planetRef.current.rotation.y += delta * 0.018;
    }
  });

  return (
    <group position={[-6, 3.2, -26]}>
      {/* Planet Core */}
      <mesh ref={planetRef}>
        <sphereGeometry args={[7.2, 42, 32]} />
        <meshStandardMaterial
          color="#0e2a4a"
          emissive="#09213f"
          emissiveIntensity={0.45}
          roughness={0.78}
          metalness={0.15}
        />
      </mesh>
      {/* Atmospheric Rim Halo */}
      <mesh material={atmosMat}>
        <sphereGeometry args={[7.85, 36, 28]} />
      </mesh>
      {/* Orbital Ring */}
      <mesh rotation={[1.25, 0.28, 0.1]}>
        <ringGeometry args={[9.4, 12.6, 64]} />
        <meshBasicMaterial
          color="#46c8ff"
          transparent
          opacity={0.18}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * Glowing Cryo-Quantum Server Pillar with pulsing plasma core.
 */
function CryoServerPillar({ position }) {
  const coreRef = useRef();

  useFrame((state) => {
    if (coreRef.current) {
      const pulse = 1.15 + Math.sin(state.clock.elapsedTime * 2.4 + position[0]) * 0.35;
      coreRef.current.material.emissiveIntensity = pulse;
      coreRef.current.rotation.y = state.clock.elapsedTime * 0.55;
    }
  });

  return (
    <group position={position}>
      {/* Base Plinth */}
      <mesh position={[0, 0.16, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.56, 0.66, 0.32, 8]} />
        <meshStandardMaterial color="#162235" roughness={0.32} metalness={0.78} />
      </mesh>
      {/* Top Cap */}
      <mesh position={[0, 3.45, 0]} castShadow>
        <cylinderGeometry args={[0.64, 0.52, 0.38, 8]} />
        <meshStandardMaterial color="#162235" roughness={0.32} metalness={0.78} />
      </mesh>
      {/* Glass Containment Cylinder */}
      <mesh position={[0, 1.82, 0]}>
        <cylinderGeometry args={[0.42, 0.42, 3.0, 24, 1, true]} />
        <meshPhysicalMaterial
          color="#7be9ff"
          transparent
          opacity={0.16}
          roughness={0.06}
          metalness={0.05}
          clearcoat={1}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {/* Swirling Quantum Core Rod */}
      <mesh ref={coreRef} position={[0, 1.82, 0]}>
        <cylinderGeometry args={[0.14, 0.14, 2.85, 8]} />
        <meshStandardMaterial
          color="#38f3ff"
          emissive="#2ce8ff"
          emissiveIntensity={1.3}
          roughness={0.2}
          wireframe
        />
      </mesh>
      {/* Structural Struts */}
      {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((ang, i) => (
        <mesh
          key={i}
          position={[Math.cos(ang) * 0.48, 1.82, Math.sin(ang) * 0.48]}
          castShadow
        >
          <cylinderGeometry args={[0.045, 0.045, 3.1, 8]} />
          <meshStandardMaterial color="#253650" roughness={0.35} metalness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

export function SpaceshipLab({ highQuality = true }) {
  const hullTextures = useMemo(() => getMetalHullTextures(), []);
  const deckTextures = useMemo(() => getDeckGridTextures(), []);

  // Curved structural ribs arching across the lab ceiling
  const ribAngles = [-0.85, -0.42, 0, 0.42, 0.85];

  return (
    <group>
      {/* Deep Space Backdrop */}
      <Stars
        radius={45}
        depth={30}
        count={highQuality ? 2200 : 1100}
        factor={3.2}
        saturation={0.4}
        fade
        speed={0.3}
      />
      <ExoplanetBackdrop />

      {/* Main Circular Laboratory Deck */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <circleGeometry args={[11.2, 64]} />
        {highQuality ? (
          <MeshReflectorMaterial
            map={deckTextures.map}
            bumpMap={deckTextures.bumpMap}
            bumpScale={0.012}
            blur={[260, 70]}
            resolution={512}
            mixBlur={0.85}
            mixStrength={22}
            roughness={0.42}
            depthScale={1.0}
            minDepthThreshold={0.45}
            maxDepthThreshold={1.35}
            color="#8aa8cc"
            metalness={0.62}
            mirror={0.36}
          />
        ) : (
          <meshPhysicalMaterial
            map={deckTextures.map}
            bumpMap={deckTextures.bumpMap}
            bumpScale={0.012}
            color="#1a2c44"
            roughness={0.28}
            metalness={0.75}
            clearcoat={0.48}
            clearcoatRoughness={0.22}
          />
        )}
      </mesh>

      {/* Glowing Plasma Floor Conduit Rings */}
      {[2.05, 5.8, 9.6].map((r, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
          <ringGeometry args={[r, r + 0.045, 64]} />
          <meshBasicMaterial
            color={i === 1 ? '#42ffb8' : '#38f3ff'}
            transparent
            opacity={0.55}
          />
        </mesh>
      ))}

      {/* Curved Spaceship Hull Wall (Back & Sides, leaving -Z open for Panoramic Viewport!) */}
      <mesh position={[0, 2.75, 0]} rotation={[0, -Math.PI * 0.65, 0]}>
        <cylinderGeometry args={[10.8, 11.1, 5.5, 48, 1, true, 0, Math.PI * 1.3]} />
        <meshStandardMaterial
          map={hullTextures.map}
          bumpMap={hullTextures.bumpMap}
          bumpScale={0.02}
          roughness={0.42}
          metalness={0.76}
          side={THREE.BackSide}
        />
      </mesh>

      {/* Panoramic Viewport Lower Sill & Mullion Pillars along -Z */}
      <mesh position={[0, 0.42, -9.2]} rotation={[0, Math.PI * 0.65, 0]}>
        <cylinderGeometry args={[10.6, 10.9, 0.85, 36, 1, true, 0, Math.PI * 0.7]} />
        <meshStandardMaterial
          map={hullTextures.map}
          roughness={0.38}
          metalness={0.82}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Viewport Window Frame Ribs */}
      {[-5.8, -2.1, 2.1, 5.8].map((x, idx) => (
        <mesh key={idx} position={[x, 2.8, -8.5]} rotation={[0.12, 0, 0]} castShadow>
          <boxGeometry args={[0.26, 5.4, 0.34]} />
          <meshStandardMaterial color="#1a263a" roughness={0.32} metalness={0.85} />
        </mesh>
      ))}

      {/* Arched Overhead Structural Ribs + LED Light Strips */}
      {ribAngles.map((ang, i) => (
        <group key={i} rotation={[0, ang, 0]}>
          <mesh position={[0, 4.9, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[9.4, 0.16, 10, 40, Math.PI]} />
            <meshStandardMaterial color="#1c2a40" roughness={0.35} metalness={0.82} />
          </mesh>
          <mesh position={[0, 4.78, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[9.24, 0.032, 8, 40, Math.PI * 0.6]} />
            <meshBasicMaterial color={i % 2 === 0 ? '#38f3ff' : '#9b6bff'} />
          </mesh>
        </group>
      ))}

      {/* Cryo-Quantum Server Pillars */}
      <CryoServerPillar position={[-6.2, 0, -4.5]} />
      <CryoServerPillar position={[6.2, 0, -4.5]} />
      <CryoServerPillar position={[-6.7, 0, 3.2]} />
      <CryoServerPillar position={[6.7, 0, 3.2]} />
    </group>
  );
}