import * as THREE from 'three';

// Procedurally generated canvas textures (no external assets needed).
const cache = new Map();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function rand(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

function toTex(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

export function asphaltTextures() {
  return cached('asphalt', () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    const [r, rg] = canvas(S, S);
    const R = rand(7);
    g.fillStyle = '#323336'; g.fillRect(0, 0, S, S);
    rg.fillStyle = '#c8c8c8'; rg.fillRect(0, 0, S, S);
    const img = g.getImageData(0, 0, S, S);
    const rimg = rg.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) {
      const n = (R() - 0.5) * 22 + (R() < 0.03 ? 26 : 0) - (R() < 0.03 ? 18 : 0);
      img.data[i * 4] += n; img.data[i * 4 + 1] += n; img.data[i * 4 + 2] += n + 1;
      const rn = (R() - 0.5) * 60;
      rimg.data[i * 4] += rn; rimg.data[i * 4 + 1] += rn; rimg.data[i * 4 + 2] += rn;
    }
    g.putImageData(img, 0, 0);
    rg.putImageData(rimg, 0, 0);
    // subtle patches / repairs
    for (let i = 0; i < 18; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '20,20,22' : '80,80,84'},${0.05 + R() * 0.08})`;
      const w = 40 + R() * 160, h = 20 + R() * 120;
      g.fillRect(R() * S, R() * S, w, h);
    }
    return { map: toTex(c, { repeat: [1, 1] }), roughness: toTex(r, { srgb: false }) };
  });
}

export function grassTexture(base = '#4c7a2c', base2 = '#3d6a22') {
  return cached('grass' + base + base2, () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    const R = rand(11);
    // mowing stripes
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? base : base2;
      g.fillRect(0, (i * S) / 8, S, S / 8);
    }
    const img = g.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) {
      const n = (R() - 0.5) * 30;
      img.data[i * 4] += n * 0.6; img.data[i * 4 + 1] += n; img.data[i * 4 + 2] += n * 0.4;
    }
    g.putImageData(img, 0, 0);
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '30,60,10' : '120,150,60'},0.25)`;
      g.fillRect(R() * S, R() * S, 1 + R() * 2, 2 + R() * 4);
    }
    return toTex(c);
  });
}

export function noiseGroundTexture(base = '#c9a46a', key = 'ground') {
  return cached(key + base, () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    const R = rand(23);
    g.fillStyle = base; g.fillRect(0, 0, S, S);
    for (let o = 0; o < 4; o++) {
      const sz = 8 << o;
      for (let i = 0; i < (S * S) / (sz * sz) * 2; i++) {
        g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + R() * 0.04})`;
        g.beginPath(); g.arc(R() * S, R() * S, sz * (0.5 + R()), 0, Math.PI * 2); g.fill();
      }
    }
    const img = g.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) {
      const n = (R() - 0.5) * 22;
      img.data[i * 4] += n; img.data[i * 4 + 1] += n; img.data[i * 4 + 2] += n;
    }
    g.putImageData(img, 0, 0);
    return toTex(c);
  });
}

export function kerbTexture() {
  return cached('kerb', () => {
    const [c, g] = canvas(64, 256);
    g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 64, 256);
    g.fillStyle = '#d4141c'; g.fillRect(0, 0, 64, 128);
    // grime
    const R = rand(5);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${R() * 0.08})`; g.fillRect(R() * 64, R() * 256, 2, 2); }
    return toTex(c);
  });
}

export function checkerTexture() {
  return cached('checker', () => {
    const [c, g] = canvas(256, 64);
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
    return toTex(c);
  });
}

export function carbonTexture() {
  return cached('carbon', () => {
    const S = 128;
    const [c, g] = canvas(S, S);
    g.fillStyle = '#121214'; g.fillRect(0, 0, S, S);
    const cell = 8;
    for (let y = 0; y < S / cell; y++) for (let x = 0; x < S / cell; x++) {
      const grad = (x + y) % 2 === 0;
      const lg = g.createLinearGradient(x * cell, y * cell, x * cell + (grad ? cell : 0), y * cell + (grad ? 0 : cell));
      lg.addColorStop(0, '#0d0d0f'); lg.addColorStop(0.5, '#2a2b30'); lg.addColorStop(1, '#0d0d0f');
      g.fillStyle = lg; g.fillRect(x * cell, y * cell, cell, cell);
    }
    return toTex(c, { repeat: [6, 6] });
  });
}

export function softParticleTexture() {
  return cached('soft', () => {
    const [c, g] = canvas(64, 64);
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    return toTex(c);
  });
}

const BRANDS = [
  ['NEXUS', '#ffffff', '#0a0a0a'], ['VOLTRA', '#00e5ff', '#101828'], ['HELIOS ENERGY', '#ffcc00', '#1a1a1a'],
  ['APEX', '#e10600', '#ffffff'], ['KRONOS WATCHES', '#ffffff', '#0b3d2e'], ['ZENITH AIR', '#ffffff', '#1d4ed8'],
  ['PULSE', '#111111', '#a3e635'], ['ORION TELECOM', '#ffffff', '#7c3aed'], ['TITAN TYRES', '#fde047', '#111111'],
  ['AQUA', '#ffffff', '#0284c7'], ['FUSION FUEL', '#ffffff', '#dc2626'], ['QUANTUM', '#111', '#f5f5f5'],
];

export function adBoardTexture(i) {
  const b = BRANDS[i % BRANDS.length];
  return cached('ad' + i, () => {
    const [c, g] = canvas(512, 64);
    g.fillStyle = b[2]; g.fillRect(0, 0, 512, 64);
    g.fillStyle = b[1];
    let fs = 40;
    g.font = `italic 900 ${fs}px Arial, sans-serif`;
    while (g.measureText(b[0]).width > 228 && fs > 16) { fs -= 2; g.font = `italic 900 ${fs}px Arial, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(b[0], 128, 34); g.fillText(b[0], 384, 34);
    g.fillStyle = b[1]; g.globalAlpha = 0.5; g.fillRect(0, 60, 512, 4); g.globalAlpha = 1;
    return toTex(c);
  });
}
export const BRAND_COUNT = BRANDS.length;

export function crowdTexture() {
  return cached('crowd', () => {
    const [c, g] = canvas(512, 256);
    g.fillStyle = '#2a2a30'; g.fillRect(0, 0, 512, 256);
    const R = rand(99);
    const cols = ['#e11d48', '#f59e0b', '#fafafa', '#2563eb', '#16a34a', '#facc15', '#f97316', '#7c3aed', '#111', '#ef4444'];
    for (let row = 0; row < 16; row++) {
      for (let x = 0; x < 64; x++) {
        if (R() < 0.12) continue;
        g.fillStyle = cols[Math.floor(R() * cols.length)];
        const px = x * 8 + R() * 2, py = row * 16 + 4;
        g.fillRect(px, py + 4, 6, 8);
        g.fillStyle = '#d6a77a';
        g.beginPath(); g.arc(px + 3, py + 2, 2.5, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, row * 16 + 14, 512, 2);
    }
    return toTex(c);
  });
}

export function windowsTexture(lit, tint = '#9fd3ff', key = '') {
  return cached('win' + lit + tint + key, () => {
    const [c, g] = canvas(256, 512);
    const R = rand(lit ? 31 : 17);
    g.fillStyle = lit ? '#000000' : '#5c6670'; g.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 8; x++) {
      const on = R();
      if (lit) {
        if (on < 0.45) continue;
        const warm = R() < 0.6;
        g.fillStyle = warm ? `rgba(255,${190 + R() * 50},${120 + R() * 60},${0.5 + R() * 0.5})` : tint;
      } else {
        const v = 40 + R() * 50;
        g.fillStyle = `rgb(${v * 0.7},${v * 0.85},${v + 20})`;
      }
      g.fillRect(x * 32 + 4, y * 16 + 3, 24, 10);
    }
    return toTex(c, { srgb: true });
  });
}

export function numberTexture(num, color = '#ffffff', bg = 'rgba(0,0,0,0)') {
  return cached('num' + num + color + bg, () => {
    const [c, g] = canvas(128, 128);
    g.fillStyle = bg; g.fillRect(0, 0, 128, 128);
    g.fillStyle = color;
    g.font = 'italic 900 88px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(num), 64, 68);
    const t = toTex(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function tyreSidewallTexture(color) {
  return cached('tyre' + color, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#151515'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = color; g.lineWidth = 10;
    g.beginPath(); g.arc(128, 128, 104, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#e5e5e5';
    g.font = 'bold 22px Arial'; g.textAlign = 'center';
    for (let i = 0; i < 2; i++) {
      g.save(); g.translate(128, 128); g.rotate(i * Math.PI);
      g.fillText('T I T A N', 0, -78); g.restore();
    }
    const t = toTex(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function gridBoxTexture() {
  return cached('gridbox', () => {
    const [c, g] = canvas(128, 256);
    g.clearRect(0, 0, 128, 256);
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 8;
    g.beginPath(); g.moveTo(4, 120); g.lineTo(4, 4); g.lineTo(124, 4); g.lineTo(124, 120); g.stroke();
    const t = toTex(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

export function cloudTexture() {
  return cached('clouds', () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    const R = rand(3);
    g.clearRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) {
      const x = R() * S, y = R() * S, r = 20 + R() * 70;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        const rg = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        rg.addColorStop(0, 'rgba(255,255,255,0.35)');
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
    return toTex(c);
  });
}
