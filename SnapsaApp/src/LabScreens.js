import * as THREE from 'three';

function drawSnapsaLogo(ctx, cx, cy, radius, accent = '#38f3ff') {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer glowing hexagon
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    const px = Math.cos(a) * radius;
    const py = Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Inner quantum S-wave
  ctx.beginPath();
  ctx.moveTo(radius * 0.42, -radius * 0.42);
  ctx.bezierCurveTo(-radius * 0.62, -radius * 0.42, -radius * 0.42, 0, 0, 0);
  ctx.bezierCurveTo(radius * 0.42, 0, radius * 0.62, radius * 0.42, -radius * 0.42, radius * 0.42);
  ctx.strokeStyle = '#42ffb8';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Core node
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.restore();
}

/**
 * Creates a live-updating high-resolution CanvasTexture for SNAPSA workstations & floating monitors.
 * variant: 'core' | 'neural' | 'telemetry'
 */
export function createSnapsaScreen(variant = 'core') {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 380;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const draw = (t = 0) => {
    const w = canvas.width;
    const h = canvas.height;

    // Deep glass display background
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#040b18');
    bg.addColorStop(0.5, '#081830');
    bg.addColorStop(1, '#040a16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(56, 243, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Header bar
    ctx.fillStyle = 'rgba(56, 243, 255, 0.12)';
    ctx.fillRect(14, 14, w - 28, 48);
    ctx.strokeStyle = 'rgba(56, 243, 255, 0.4)';
    ctx.strokeRect(14, 14, w - 28, 48);

    drawSnapsaLogo(ctx, 42, 38, 16);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px "Space Grotesk", sans-serif';
    ctx.fillText('SNAPSA', 72, 46);

    ctx.fillStyle = '#42ffb8';
    ctx.font = '600 13px "JetBrains Mono", monospace';
    const sub =
      variant === 'core'
        ? 'CORE ENGINE v9.4 // QUANTUM BUILD ACTIVE'
        : variant === 'neural'
          ? 'BIO-NEURAL MESH // SYNAPSE LATENCY 0.04ms'
          : 'ORBITAL TELEMETRY // EXO-LINK LOCKED';
    ctx.fillText(sub, 195, 43);

    if (variant === 'core') {
      // Left code matrix
      ctx.fillStyle = 'rgba(7, 19, 38, 0.85)';
      ctx.fillRect(14, 76, 300, 288);
      ctx.strokeStyle = 'rgba(56, 243, 255, 0.28)';
      ctx.strokeRect(14, 76, 300, 288);

      const lines = [
        'import { QuantumMesh } from "@snapsa/core";',
        'const nexus = QuantumMesh.boot({',
        '  coherence: 0.9998,',
        '  photonBus: "EXO-RING-7",',
        '  neuralSync: true',
        '});',
        '',
        'nexus.compileNodes(4096);',
        '// >> SNAPSA SHADER LINK OK',
        '// >> GRAV-BUFFER STABILIZED',
        'export default nexus.deploy();'
      ];

      ctx.font = '13px "JetBrains Mono", monospace';
      const activeRow = Math.floor(t * 2.5) % lines.length;
      lines.forEach((line, idx) => {
        ctx.fillStyle =
          idx === activeRow
            ? '#42ffb8'
            : line.startsWith('//')
              ? '#ffb84d'
              : '#9ed9ff';
        ctx.fillText(line, 26, 106 + idx * 23);
      });

      // Right live SNAPSA waveform + build progress
      ctx.fillStyle = 'rgba(7, 19, 38, 0.85)';
      ctx.fillRect(328, 76, 298, 288);
      ctx.strokeStyle = 'rgba(66, 255, 184, 0.28)';
      ctx.strokeRect(328, 76, 298, 288);

      drawSnapsaLogo(ctx, 477, 160, 44, '#42ffb8');

      // Animated sine waves
      for (let wave = 0; wave < 2; wave++) {
        ctx.beginPath();
        for (let px = 0; px <= 264; px += 4) {
          const norm = px / 264;
          const py =
            262 +
            Math.sin(norm * 10 + t * (3.2 + wave) + wave) * 20 * Math.sin(norm * Math.PI);
          if (px === 0) ctx.moveTo(345 + px, py);
          else ctx.lineTo(345 + px, py);
        }
        ctx.strokeStyle = wave === 0 ? '#38f3ff' : '#9b6bff';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      const pct = (96 + ((Math.sin(t * 0.7) + 1) * 1.9)).toFixed(1);
      ctx.fillStyle = '#38f3ff';
      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillText(`SNAPSA SYNTHESIS: ${pct}%`, 356, 336);
    } else if (variant === 'neural') {
      // Neural nodes & glowing edges
      const nodes = [
        [130, 150],
        [260, 118],
        [240, 260],
        [390, 185],
        [515, 130],
        [520, 275],
        [120, 295]
      ];
      ctx.strokeStyle = 'rgba(56, 243, 255, 0.35)';
      ctx.lineWidth = 2;
      nodes.forEach(([x1, y1], i) => {
        nodes.forEach(([x2, y2], j) => {
          if (j > i && Math.hypot(x1 - x2, y1 - y2) < 220) {
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        });
      });

      nodes.forEach(([nx, ny], i) => {
        const pulse = 7 + Math.sin(t * 4 + i) * 3;
        ctx.beginPath();
        ctx.arc(nx, ny, pulse, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? '#42ffb8' : '#38f3ff';
        ctx.fill();
      });

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px "JetBrains Mono", monospace';
      ctx.fillText('SNAPSA // ALIEN NEURAL COMPILER', 24, 348);
    } else {
      // Telemetry orbital rings & bar spectrum
      const cx = 175;
      const cy = 220;
      for (let r = 34; r <= 106; r += 24) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, t * 0.8, t * 0.8 + Math.PI * 1.45);
        ctx.strokeStyle = r === 58 ? '#42ffb8' : '#38f3ff';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      drawSnapsaLogo(ctx, cx, cy, 22);

      // Live vertical bars
      for (let b = 0; b < 14; b++) {
        const bh = 30 + (Math.sin(t * 5 + b * 0.7) * 0.5 + 0.5) * 165;
        ctx.fillStyle = b % 3 === 0 ? '#42ffb8' : '#38f3ff';
        ctx.fillRect(340 + b * 19, 315 - bh, 12, bh);
      }

      ctx.fillStyle = '#9ed9ff';
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillText('SNAPSA UPLINK // ZERO-PACKET LOSS', 340, 348);
    }

    // Bright border frame
    ctx.strokeStyle = 'rgba(56, 243, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    texture.needsUpdate = true;
  };

  draw(0);
  return { texture, draw };
}