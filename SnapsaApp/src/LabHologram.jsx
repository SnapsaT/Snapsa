import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createSnapsaScreen } from './LabScreens.js';

/**
 * Central SNAPSA Quantum Hologram Pedestal with GLSL beam cone,
 * gyroscopic orbital rings, floating curved SNAPSA screens, and rising data motes.
 */
export function HologramCore({ highQuality = true }) {
  const crystalRef = useRef();
  const ring1Ref = useRef();
  const ring2Ref = useRef();
  const ring3Ref = useRef();
  const floatScreensRef = useRef();
  const particlesRef = useRef();

  const holoScreenA = useMemo(() => createSnapsaScreen('core'), []);
  const holoScreenB = useMemo(() => createSnapsaScreen('telemetry'), []);
  const accumRef = useRef(0);

  // Volumetric shader cone for authentic holographic projection beam
  const beamShader = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#38f3ff') }
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float fadeY = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
            float scan = 0.72 + 0.28 * sin(vUv.y * 55.0 - uTime * 5.0);
            float alpha = fadeY * scan * 0.24;
            gl_FragColor = vec4(uColor, alpha);
          }
        `
      }),
    []
  );

  // Rising instanced data particles
  const particleCount = highQuality ? 55 : 28;
  const particleData = useMemo(() => {
    const arr = [];
    for (let i = 0; i < particleCount; i++) {
      arr.push({
        angle: Math.random() * Math.PI * 2,
        radius: 0.25 + Math.random() * 1.1,
        speed: 0.25 + Math.random() * 0.45,
        offset: Math.random() * 2.2,
        scale: 0.6 + Math.random() * 1.1
      });
    }
    return arr;
  }, [particleCount]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    beamShader.uniforms.uTime.value = t;

    if (crystalRef.current) {
      crystalRef.current.rotation.y = t * 0.65;
      crystalRef.current.position.y = 1.65 + Math.sin(t * 2.1) * 0.06;
    }
    if (ring1Ref.current) {
      ring1Ref.current.rotation.x = t * 0.45;
      ring1Ref.current.rotation.y = t * 0.35;
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.y = -t * 0.52;
      ring2Ref.current.rotation.z = t * 0.38;
    }
    if (ring3Ref.current) {
      ring3Ref.current.rotation.z = -t * 0.3;
      ring3Ref.current.rotation.x = Math.sin(t * 0.6) * 0.4;
    }
    if (floatScreensRef.current) {
      floatScreensRef.current.rotation.y = t * 0.14;
    }

    // Update instanced rising data motes
    if (particlesRef.current) {
      particleData.forEach((p, i) => {
        const y = 0.85 + ((t * p.speed + p.offset) % 1.85);
        const a = p.angle + t * 0.35;
        dummy.position.set(Math.cos(a) * p.radius, y, Math.sin(a) * p.radius);
        dummy.scale.setScalar(0.015 * p.scale);
        dummy.updateMatrix();
        particlesRef.current.setMatrixAt(i, dummy.matrix);
      });
      particlesRef.current.instanceMatrix.needsUpdate = true;
    }

    accumRef.current += delta;
    if (accumRef.current > 0.12) {
      accumRef.current = 0;
      holoScreenA.draw(t + 0.5);
      holoScreenB.draw(t + 2.2);
    }
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Central Octagonal Pedestal */}
      <mesh position={[0, 0.38, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.38, 1.62, 0.76, 8]} />
        <meshStandardMaterial color="#132035" roughness={0.28} metalness={0.82} />
      </mesh>
      {/* Pedestal Top Emitter Rim */}
      <mesh position={[0, 0.78, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.92, 1.24, 32]} />
        <meshBasicMaterial color="#38f3ff" transparent opacity={0.75} />
      </mesh>
      {/* Emitter Lens */}
      <mesh position={[0, 0.77, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.9, 32]} />
        <meshBasicMaterial color="#0c3c5c" transparent opacity={0.85} />
      </mesh>

      {/* Volumetric Hologram Light Cone */}
      <mesh position={[0, 1.68, 0]} material={beamShader}>
        <cylinderGeometry args={[1.55, 0.78, 1.82, 32, 1, true]} />
      </mesh>

      {/* Central SNAPSA Quantum Crystal Emblem */}
      <group ref={crystalRef} position={[0, 1.65, 0]}>
        <mesh>
          <octahedronGeometry args={[0.28, 0]} />
          <meshPhysicalMaterial
            color="#42ffb8"
            emissive="#18d8c8"
            emissiveIntensity={1.2}
            roughness={0.08}
            metalness={0.2}
            transparent
            opacity={0.86}
          />
        </mesh>
        <mesh scale={1.28}>
          <octahedronGeometry args={[0.28, 0]} />
          <meshBasicMaterial color="#38f3ff" wireframe transparent opacity={0.45} />
        </mesh>
      </group>

      {/* Gyroscopic Hologram Rings */}
      <group position={[0, 1.65, 0]}>
        <mesh ref={ring1Ref}>
          <torusGeometry args={[0.62, 0.014, 10, 48]} />
          <meshBasicMaterial color="#38f3ff" transparent opacity={0.85} />
        </mesh>
        <mesh ref={ring2Ref}>
          <torusGeometry args={[0.82, 0.012, 10, 56]} />
          <meshBasicMaterial color="#42ffb8" transparent opacity={0.72} />
        </mesh>
        <mesh ref={ring3Ref}>
          <torusGeometry args={[1.05, 0.01, 10, 64]} />
          <meshBasicMaterial color="#9b6bff" transparent opacity={0.65} />
        </mesh>
      </group>

      {/* Orbiting Floating Holographic SNAPSA Screens */}
      <group ref={floatScreensRef} position={[0, 1.82, 0]}>
        {[
          { angle: 0.4, tex: holoScreenA.texture },
          { angle: 2.5, tex: holoScreenB.texture },
          { angle: 4.6, tex: holoScreenA.texture }
        ].map((item, idx) => (
          <group
            key={idx}
            position={[Math.cos(item.angle) * 1.38, Math.sin(idx * 2) * 0.14, Math.sin(item.angle) * 1.38]}
            rotation={[0, -item.angle + Math.PI / 2, 0]}
          >
            <mesh>
              <planeGeometry args={[0.82, 0.48]} />
              <meshBasicMaterial
                map={item.tex}
                transparent
                opacity={0.82}
                side={THREE.DoubleSide}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
      </group>

      {/* Instanced Rising Quantum Data Motes */}
      <instancedMesh ref={particlesRef} args={[null, null, particleCount]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color="#42ffb8" transparent opacity={0.8} />
      </instancedMesh>
    </group>
  );
}