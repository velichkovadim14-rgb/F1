import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { asphaltTextures, grassTexture, noiseGroundTexture, kerbTexture, checkerTexture, adBoardTexture, BRAND_COUNT, gridBoxTexture } from './textures.js';
import { PHYS } from './physics.js';

const DS = 2; // sample spacing (m)

function smoothstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, oct = 4) {
  let f = 0, amp = 0.5, fr = 1;
  for (let i = 0; i < oct; i++) { f += amp * vnoise(x * fr, z * fr); amp *= 0.5; fr *= 2.03; }
  return f;
}

function periodicCatmull(arr, t) {
  const n = arr.length;
  const x = ((t % 1) + 1) % 1 * n;
  const i = Math.floor(x), f = x - i;
  const p0 = arr[(i - 1 + n) % n], p1 = arr[i % n], p2 = arr[(i + 1) % n], p3 = arr[(i + 2) % n];
  return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

export class Track {
  constructor(def, env, cond = {}) {
    this.def = def;
    this.env = env;
    this.cond = cond;
    this.halfW = def.width / 2;
    this.wet = cond.weather === 'rain';
    this.computeSamples();
    this.computeWalls();
    this.computeKerbs();
    this.computeRacingLine();
    this.computeZones();
    this.buildSpatialHash();
  }

  computeSamples() {
    const d = this.def;
    const pts = d.points.map((p) => new THREE.Vector3(p[0] * d.scale, 0, p[1] * d.scale));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const L0 = curve.getLength();
    const N = Math.round(L0 / DS);
    const sp = curve.getSpacedPoints(N); // N+1 points, last == first
    this.N = N;
    this.length = L0;
    this.ds = L0 / N;
    const px = new Float32Array(N), pz = new Float32Array(N), py = new Float32Array(N);
    for (let i = 0; i < N; i++) { px[i] = sp[i].x; pz[i] = sp[i].z; py[i] = periodicCatmull(d.elevation, i / N); }
    const tx = new Float32Array(N), tz = new Float32Array(N), nx = new Float32Array(N), nz = new Float32Array(N);
    const heading = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = px[b] - px[a], dz = pz[b] - pz[a];
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      tx[i] = dx; tz[i] = dz; nx[i] = dz; nz[i] = -dx;
      heading[i] = Math.atan2(dx, dz);
    }
    // signed curvature (positive = turning left)
    const k = new Float32Array(N);
    const W = 3;
    for (let i = 0; i < N; i++) {
      let dh = heading[(i + W) % N] - heading[(i - W + N) % N];
      while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
      k[i] = dh / (2 * W * this.ds);
    }
    this.k = this.smoothArr(k, 4, 2);
    // slope (for pitch)
    const slope = new Float32Array(N);
    for (let i = 0; i < N; i++) slope[i] = (py[(i + 1) % N] - py[(i - 1 + N) % N]) / (2 * this.ds);
    Object.assign(this, { px, pz, py, tx, tz, nx, nz, heading, slope });
    this.startIndex = Math.round(d.startOffset / this.ds) % N;
    this.startS = this.startIndex * this.ds;
    // bounds
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (let i = 0; i < N; i++) { minX = Math.min(minX, px[i]); maxX = Math.max(maxX, px[i]); minZ = Math.min(minZ, pz[i]); maxZ = Math.max(maxZ, pz[i]); }
    this.bounds = { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
    let maxR = 0;
    for (let i = 0; i < N; i++) maxR = Math.max(maxR, Math.hypot(px[i] - this.bounds.cx, pz[i] - this.bounds.cz));
    this.bounds.maxR = maxR;
  }

  smoothArr(a, radius, passes = 1) {
    const N = a.length;
    let src = a;
    for (let p = 0; p < passes; p++) {
      const out = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        let s = 0;
        for (let j = -radius; j <= radius; j++) s += src[(i + j + N) % N];
        out[i] = s / (2 * radius + 1);
      }
      src = out;
    }
    return src;
  }
  minFilter(a, radius) {
    const N = a.length, out = new Float32Array(N);
    for (let i = 0; i < N; i++) { let m = 1e9; for (let j = -radius; j <= radius; j++) m = Math.min(m, a[(i + j + N) % N]); out[i] = m; }
    return out;
  }

  computeWalls() {
    const N = this.N, W = this.def.walls, hw = this.halfW;
    const wl = new Float32Array(N), wr = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const k = this.k[i];
      const R = 1 / Math.max(Math.abs(k), 1e-5);
      const inner = Math.max(hw + 2.2, R * 0.8 - 2);
      wl[i] = k > 0 ? Math.min(W, inner) : W;
      wr[i] = k < 0 ? Math.min(W, inner) : W;
    }
    this.wallL = this.smoothArr(this.minFilter(wl, 25), 12, 2);
    this.wallR = this.smoothArr(this.minFilter(wr, 25), 12, 2);
    this.shoulder = this.def.street ? 0 : 2.5;
  }

  computeKerbs() {
    const N = this.N;
    const raw = new Uint8Array(N);
    for (let i = 0; i < N; i++) raw[i] = Math.abs(this.k[i]) > 1 / 240 ? 1 : 0;
    const ext = new Uint8Array(N);
    const E = 10;
    for (let i = 0; i < N; i++) if (raw[i]) for (let j = -E; j <= E; j++) ext[(i + j + N) % N] = 1;
    this.kerb = ext;
    this.kerbW = 1.3;
    // gravel traps on the outside of fast corners (not on street circuits)
    const gr = new Uint8Array(N);
    if (!this.def.street) {
      for (let i = 0; i < N; i++) {
        if (Math.abs(this.k[i]) > 1 / 160) for (let j = -6; j <= 30; j++) gr[(i + j + N) % N] = this.k[i] > 0 ? 2 : 1; // 1 = left outer, 2 = right outer
      }
    }
    this.gravel = gr;
  }

  computeRacingLine() {
    const N = this.N, lim = this.halfW - 1.3;
    const off = new Float32Array(N);
    const { px, pz, nx, nz } = this;
    const X = new Float32Array(N), Z = new Float32Array(N);
    const step = 4;
    for (let it = 0; it < 400; it++) {
      for (let i = 0; i < N; i++) { X[i] = px[i] + nx[i] * off[i]; Z[i] = pz[i] + nz[i] * off[i]; }
      for (let i = 0; i < N; i++) {
        const a = (i - step + N) % N, b = (i + step) % N;
        const mx = (X[a] + X[b]) / 2, mz = (Z[a] + Z[b]) / 2;
        let o = (mx - px[i]) * nx[i] + (mz - pz[i]) * nz[i];
        o = off[i] + (o - off[i]) * 0.6;
        off[i] = Math.max(-lim, Math.min(lim, o));
      }
    }
    this.raceOff = this.smoothArr(off, 3, 2);
    // curvature of racing line
    const hx = new Float32Array(N);
    for (let i = 0; i < N; i++) { X[i] = px[i] + nx[i] * this.raceOff[i]; Z[i] = pz[i] + nz[i] * this.raceOff[i]; }
    const rk = new Float32Array(N);
    const segLen = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const b = (i + 1) % N;
      segLen[i] = Math.hypot(X[b] - X[i], Z[b] - Z[i]);
      hx[i] = Math.atan2(X[b] - X[i], Z[b] - Z[i]);
    }
    const W = 3;
    for (let i = 0; i < N; i++) {
      let dh = hx[(i + W) % N] - hx[(i - W + N) % N];
      while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
      rk[i] = dh / (2 * W * this.ds);
    }
    this.raceK = this.smoothArr(rk, 3, 2);
    this.raceSeg = segLen;
    this.computeSpeedProfile();
  }

  // Reference speed profile along the racing line for a generic car.
  computeSpeedProfile() {
    const N = this.N;
    const mu = PHYS.mu * (this.wet ? PHYS.wetGrip : 1) * 0.97;
    const g = 9.81, m = PHYS.mass;
    const c = 0.5 * 1.225 * PHYS.clA / m;
    const dragK = 0.5 * 1.225 * PHYS.cdA / m;
    const vTop = 95;
    const vc = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const k = Math.abs(this.raceK[i]);
      const den = k - mu * c;
      vc[i] = den <= 0 ? vTop : Math.min(vTop, Math.sqrt(mu * g / den));
    }
    const v = Float32Array.from(vc);
    // forward (acceleration) and backward (braking) passes, twice round the loop
    for (let lap = 0; lap < 2; lap++) {
      for (let j = 0; j < N; j++) {
        const i = (j + 1) % N, p = j;
        const vp = v[p];
        const acc = Math.min(PHYS.power / (m * Math.max(vp, 5)), mu * g * 0.95) - dragK * vp * vp;
        v[i] = Math.min(v[i], Math.sqrt(Math.max(0, vp * vp + 2 * Math.max(acc, 0) * this.ds)));
      }
    }
    const vf = Float32Array.from(v);
    for (let lap = 0; lap < 2; lap++) {
      for (let j = N - 1; j >= 0; j--) {
        const i = j, nI = (j + 1) % N;
        const vn = v[nI];
        const dec = mu * (g + c * vn * vn) * 0.92 + dragK * vn * vn;
        v[i] = Math.min(v[i], Math.sqrt(vn * vn + 2 * dec * this.ds));
      }
    }
    this.vRef = v;
    this.brakeZone = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (v[i] < vf[i] - 0.8) this.brakeZone[i] = 2;
      else if (vc[i] < vTop * 0.98 && v[i] < vTop * 0.98 && Math.abs(v[i] - vc[i]) < 4) this.brakeZone[i] = 1;
    }
  }

  computeZones() {
    const N = this.N;
    // sectors
    this.sectorS = [0, this.length / 3, (2 * this.length) / 3];
    // DRS zones on long straights
    const straight = new Uint8Array(N);
    for (let i = 0; i < N; i++) straight[i] = Math.abs(this.raceK[i]) < 1 / 700 ? 1 : 0;
    let start = 0;
    while (start < N && straight[start]) start++;
    const zones = [];
    let runStart = -1;
    for (let j = 0; j <= N; j++) {
      const i = (start + j) % N;
      if (straight[i] && j < N) { if (runStart < 0) runStart = j; }
      else if (runStart >= 0) {
        const len = (j - runStart) * this.ds;
        if (len > 380) zones.push({ a: ((start + runStart) % N + Math.round(110 / this.ds)) % N, b: ((start + j) % N - Math.round(80 / this.ds) + N) % N, len });
        runStart = -1;
      }
    }
    zones.sort((a, b) => b.len - a.len);
    this.drsZones = zones.slice(0, 3);
  }

  inDrsZone(i) {
    for (const z of this.drsZones) {
      if (z.a <= z.b ? (i >= z.a && i <= z.b) : (i >= z.a || i <= z.b)) return true;
    }
    return false;
  }

  buildSpatialHash() {
    this.cell = 40;
    this.hash = new Map();
    for (let i = 0; i < this.N; i++) {
      const key = Math.floor(this.px[i] / this.cell) + ',' + Math.floor(this.pz[i] / this.cell);
      if (!this.hash.has(key)) this.hash.set(key, []);
      this.hash.get(key).push(i);
    }
  }

  // nearest sample within `radius` (returns {i, d2} or null)
  nearest(x, z, radius = 120) {
    const c = this.cell, r = Math.ceil(radius / c);
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    let best = -1, bd = radius * radius;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const l = this.hash.get((cx + a) + ',' + (cz + b));
      if (!l) continue;
      for (const i of l) {
        const dx = this.px[i] - x, dz = this.pz[i] - z, d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; best = i; }
      }
    }
    return best < 0 ? null : { i: best, d2: bd };
  }
  distanceToTrack(x, z, radius = 160) {
    const n = this.nearest(x, z, radius);
    return n ? Math.sqrt(n.d2) : radius;
  }

  // Project a world position onto the track. hint = previous index for local search
  project(x, z, hint = -1, out = {}) {
    const N = this.N;
    let best = -1, bd = Infinity;
    if (hint >= 0) {
      for (let j = -30; j <= 30; j++) {
        const i = (hint + j + N) % N;
        const dx = this.px[i] - x, dz = this.pz[i] - z, d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; best = i; }
      }
      if (bd > 60 * 60) best = -1;
    }
    if (best < 0) {
      const n = this.nearest(x, z, 400);
      if (n) best = n.i; else {
        for (let i = 0; i < N; i++) { const dx = this.px[i] - x, dz = this.pz[i] - z, d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; best = i; } }
      }
    }
    const i = best;
    const dx = x - this.px[i], dz = z - this.pz[i];
    let along = dx * this.tx[i] + dz * this.tz[i];
    const lat = dx * this.nx[i] + dz * this.nz[i];
    let idx = i, frac = along / this.ds;
    if (frac < 0) { idx = (i - 1 + N) % N; frac += 1; }
    frac = Math.min(Math.max(frac, 0), 1);
    const j = (idx + 1) % N;
    out.i = i;
    out.lat = lat;
    out.s = (idx + frac) * this.ds;
    out.y = this.py[idx] + (this.py[j] - this.py[idx]) * frac;
    out.slope = this.slope[i];
    out.heading = this.heading[i];
    return out;
  }

  surfaceAt(i, lat) {
    const a = Math.abs(lat), hw = this.halfW;
    if (a <= hw) return 'road';
    if (this.kerb[i] && a <= hw + this.kerbW) return 'kerb';
    if (a <= hw + this.shoulder) return 'runoff';
    const g = this.gravel[i];
    if (g && ((g === 1 && lat > 0) || (g === 2 && lat < 0)) && a < (lat > 0 ? this.wallL[i] : this.wallR[i]) - 1.5) return 'gravel';
    return this.def.street ? 'runoff' : 'grass';
  }

  // Interpolated position at distance s with lateral offset
  pointAt(s, lat, out = new THREE.Vector3()) {
    const N = this.N;
    s = ((s % this.length) + this.length) % this.length;
    const f = s / this.ds, i = Math.floor(f) % N, t = f - Math.floor(f), j = (i + 1) % N;
    const x = this.px[i] + (this.px[j] - this.px[i]) * t, z = this.pz[i] + (this.pz[j] - this.pz[i]) * t;
    const nx = this.nx[i] + (this.nx[j] - this.nx[i]) * t, nz = this.nz[i] + (this.nz[j] - this.nz[i]) * t;
    out.set(x + nx * lat, this.py[i] + (this.py[j] - this.py[i]) * t, z + nz * lat);
    return out;
  }
  headingAt(s) {
    const N = this.N;
    s = ((s % this.length) + this.length) % this.length;
    const f = s / this.ds, i = Math.floor(f) % N, t = f - Math.floor(f), j = (i + 1) % N;
    let a = this.heading[i], b = this.heading[j];
    let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }
  sampleArr(arr, s) {
    const N = this.N;
    s = ((s % this.length) + this.length) % this.length;
    const f = s / this.ds, i = Math.floor(f) % N, t = f - Math.floor(f);
    return arr[i] + (arr[(i + 1) % N] - arr[i]) * t;
  }

  // ---------- Geometry ----------
  ribbon(indices, offA, offB, yA, yB, { uA = 0, uB = 1, vScale = 10, closed = false } = {}) {
    const pos = [], uv = [], idx = [];
    let v = 0;
    const n = indices.length;
    for (let k = 0; k < n; k++) {
      const i = indices[k];
      if (k > 0) v += this.ds / vScale;
      const a = typeof offA === 'function' ? offA(i) : offA;
      const b = typeof offB === 'function' ? offB(i) : offB;
      const ya = typeof yA === 'function' ? yA(i) : yA;
      const yb = typeof yB === 'function' ? yB(i) : yB;
      pos.push(this.px[i] + this.nx[i] * a, this.py[i] + ya, this.pz[i] + this.nz[i] * a);
      pos.push(this.px[i] + this.nx[i] * b, this.py[i] + yb, this.pz[i] + this.nz[i] * b);
      const ua = typeof uA === 'function' ? uA(i) : uA, ub = typeof uB === 'function' ? uB(i) : uB;
      uv.push(ua, v, ub, v);
    }
    const segs = closed ? n : n - 1;
    for (let k = 0; k < segs; k++) {
      const a0 = k * 2, b0 = a0 + 1, a1 = ((k + 1) % n) * 2, b1 = a1 + 1;
      idx.push(a0, a1, b0, b0, a1, b1);
    }
    if (closed) {
      // duplicate the first column at the end for continuous uv
      const a0 = (n - 1) * 2;
      const base = pos.length / 3;
      const i = indices[0];
      v += this.ds / vScale;
      const a = typeof offA === 'function' ? offA(i) : offA, b = typeof offB === 'function' ? offB(i) : offB;
      const ya = typeof yA === 'function' ? yA(i) : yA, yb = typeof yB === 'function' ? yB(i) : yB;
      pos.push(this.px[i] + this.nx[i] * a, this.py[i] + ya, this.pz[i] + this.nz[i] * a);
      pos.push(this.px[i] + this.nx[i] * b, this.py[i] + yb, this.pz[i] + this.nz[i] * b);
      const ua = typeof uA === 'function' ? uA(i) : uA, ub = typeof uB === 'function' ? uB(i) : uB;
      uv.push(ua, v, ub, v);
      idx.splice(idx.length - 6, 6, a0, base, a0 + 1, a0 + 1, base, base + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  runs(flagFn) {
    const N = this.N, out = [];
    let start = 0;
    while (start < N && flagFn(start)) start++;
    if (start === N) { const all = []; for (let i = 0; i < N; i++) all.push(i); return [{ idx: all, closed: true }]; }
    let cur = null;
    for (let j = 1; j <= N; j++) {
      const i = (start + j) % N;
      if (flagFn(i)) { if (!cur) cur = []; cur.push(i); }
      else if (cur) { out.push({ idx: cur, closed: false }); cur = null; }
    }
    if (cur) out.push({ idx: cur, closed: false });
    return out;
  }

  build(quality) {
    const group = new THREE.Group();
    const N = this.N, hw = this.halfW;
    const all = []; for (let i = 0; i < N; i++) all.push(i);
    const wet = this.wet;
    const env = this.env;

    // ---- Road ----
    const asp = asphaltTextures();
    const roadMat = new THREE.MeshStandardMaterial({
      map: asp.map, roughnessMap: asp.roughness,
      color: wet ? 0x5a5c60 : 0xb4b4b4,
      roughness: wet ? 0.18 : 0.92, metalness: wet ? 0.15 : 0.0,
      envMapIntensity: wet ? 1.6 : 0.6,
    });
    const road = new THREE.Mesh(this.ribbon(all, -hw, hw, 0, 0, { uA: 0, uB: this.def.width / 14, vScale: 14, closed: true }), roadMat);
    road.receiveShadow = true;
    group.add(road);
    this.roadMat = roadMat;

    // racing groove / rubber line (darker)
    const grooveMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, transparent: true, opacity: wet ? 0.12 : 0.28, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const groove = new THREE.Mesh(this.ribbon(all, (i) => this.raceOff[i] - 0.9, (i) => this.raceOff[i] + 0.9, 0.005, 0.005, { closed: true }), grooveMat);
    groove.receiveShadow = true;
    group.add(groove);

    // white edge lines
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const lines = mergeGeometries([
      this.ribbon(all, -hw + 0.15, -hw + 0.45, 0.01, 0.01, { closed: true }),
      this.ribbon(all, hw - 0.45, hw - 0.15, 0.01, 0.01, { closed: true }),
    ]);
    const lineMesh = new THREE.Mesh(lines, lineMat);
    lineMesh.receiveShadow = true;
    group.add(lineMesh);

    // shoulders / runoff tarmac
    const runMat = new THREE.MeshStandardMaterial({ map: asp.map, color: new THREE.Color(env.runoff).multiplyScalar(1.6), roughness: wet ? 0.3 : 0.95, envMapIntensity: wet ? 1.2 : 0.5 });
    if (this.def.street) {
      // pavement up to walls
      const g = mergeGeometries([
        this.ribbon(all, hw, (i) => this.wallL[i], 0.0, 0.0, { closed: true, uB: 1, vScale: 6 }),
        this.ribbon(all, (i) => -this.wallR[i], -hw, 0.0, 0.0, { closed: true, uB: 1, vScale: 6 }),
      ]);
      const m = new THREE.Mesh(g, runMat); m.receiveShadow = true; group.add(m);
    } else {
      const g = mergeGeometries([
        this.ribbon(all, hw - 0.05, hw + this.shoulder, -0.01, -0.02, { closed: true, uB: 0.3, vScale: 14 }),
        this.ribbon(all, -hw - this.shoulder, -hw + 0.05, -0.02, -0.01, { closed: true, uB: 0.3, vScale: 14 }),
      ]);
      const m = new THREE.Mesh(g, runMat); m.receiveShadow = true; group.add(m);
      // mown grass verges between shoulder and barrier
      if (!env.dunes) {
        const vergeMat = new THREE.MeshStandardMaterial({ map: grassTexture(env.ground, env.ground2), roughness: 0.95 });
        const vg = mergeGeometries([
          this.ribbon(all, hw + this.shoulder - 0.05, (i) => this.wallL[i] + 2, -0.04, -0.06, { closed: true, uB: 1.5, vScale: 28 }),
          this.ribbon(all, (i) => -this.wallR[i] - 2, -hw - this.shoulder + 0.05, -0.06, -0.04, { closed: true, uB: 1.5, vScale: 28 }),
        ]);
        const vm = new THREE.Mesh(vg, vergeMat); vm.receiveShadow = true; group.add(vm);
      }
      // gravel traps
      const gravMat = new THREE.MeshStandardMaterial({ map: noiseGroundTexture(env.gravel, 'gravel'), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const gGeos = [];
      for (const r of this.runs((i) => this.gravel[i] === 1)) gGeos.push(this.ribbon(r.idx, hw + this.shoulder, (i) => this.wallL[i] - 1.5, -0.03, -0.05, { uB: 3, vScale: 12 }));
      for (const r of this.runs((i) => this.gravel[i] === 2)) gGeos.push(this.ribbon(r.idx, (i) => -this.wallR[i] + 1.5, -hw - this.shoulder, -0.05, -0.03, { uB: 3, vScale: 12 }));
      if (gGeos.length) { const gm = new THREE.Mesh(mergeGeometries(gGeos), gravMat); gm.receiveShadow = true; group.add(gm); }
    }

    // ---- Kerbs ----
    const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTexture(), roughness: wet ? 0.25 : 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const kGeos = [];
    const kw = this.kerbW;
    for (const r of this.runs((i) => this.kerb[i])) {
      kGeos.push(this.ribbon(r.idx, hw - 0.05, hw + kw * 0.5, 0.012, 0.07, { vScale: 6 }));
      kGeos.push(this.ribbon(r.idx, hw + kw * 0.5, hw + kw, 0.07, 0.02, { vScale: 6 }));
      kGeos.push(this.ribbon(r.idx, -hw - kw, -hw - kw * 0.5, 0.02, 0.07, { vScale: 6 }));
      kGeos.push(this.ribbon(r.idx, -hw - kw * 0.5, -hw + 0.05, 0.07, 0.012, { vScale: 6 }));
    }
    if (kGeos.length) { const km = new THREE.Mesh(mergeGeometries(kGeos), kerbMat); km.receiveShadow = true; group.add(km); }

    // ---- Walls with advertising ----
    const wallH = 1.15;
    const segLen = Math.round(80 / this.ds);
    const brandGeos = new Map();
    for (let s = 0, b = 0; s < N; s += segLen, b++) {
      const idx = []; for (let i = s; i <= Math.min(s + segLen, N); i++) idx.push(i % N);
      const brand = (b * 5 + (this.def.id.length)) % BRAND_COUNT;
      const kL = 'L' + brand, kR = 'R' + ((brand + 3) % BRAND_COUNT);
      if (!brandGeos.has(kL)) brandGeos.set(kL, []);
      brandGeos.get(kL).push(this.ribbon(idx, (i) => this.wallL[i], (i) => this.wallL[i], 0, wallH, { uA: 0, uB: 1, vScale: 8 }));
      if (!brandGeos.has(kR)) brandGeos.set(kR, []);
      brandGeos.get(kR).push(this.ribbon(idx, (i) => -this.wallR[i], (i) => -this.wallR[i], wallH, 0, { uA: 1, uB: 0, vScale: 8 }));
    }
    for (const [key, geos] of brandGeos) {
      const tex = adBoardTexture(parseInt(key.slice(1), 10)).clone();
      tex.needsUpdate = true;
      tex.repeat.set(key[0] === 'R' ? -1 : 1, 1);
      // ribbon uv: u across height, v along -> rotate mapping so text runs along the wall
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, side: THREE.DoubleSide });
      mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = ( mapTransform * vec3( uv.y, uv.x, 1.0 ) ).xy;\n#endif'); };
      const m = new THREE.Mesh(mergeGeometries(geos), mat);
      m.castShadow = true; m.receiveShadow = true;
      group.add(m);
    }
    // wall top caps
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.7 });
    const caps = mergeGeometries([
      this.ribbon(all, (i) => this.wallL[i], (i) => this.wallL[i] + 0.35, wallH, wallH, { closed: true }),
      this.ribbon(all, (i) => -this.wallR[i] - 0.35, (i) => -this.wallR[i], wallH, wallH, { closed: true }),
      this.ribbon(all, (i) => this.wallL[i] + 0.35, (i) => this.wallL[i] + 0.35, wallH, 0, { closed: true }),
      this.ribbon(all, (i) => -this.wallR[i] - 0.35, (i) => -this.wallR[i] - 0.35, 0, wallH, { closed: true }),
    ]);
    const capMesh = new THREE.Mesh(caps, capMat); capMesh.castShadow = true; capMesh.receiveShadow = true;
    group.add(capMesh);

    // catch fences on street circuits
    if (this.def.street) {
      const fc = document.createElement('canvas'); fc.width = 64; fc.height = 64;
      const fg = fc.getContext('2d');
      fg.strokeStyle = 'rgba(200,200,200,0.9)'; fg.lineWidth = 2;
      for (let i = -64; i < 128; i += 16) { fg.beginPath(); fg.moveTo(i, 0); fg.lineTo(i + 64, 64); fg.stroke(); fg.beginPath(); fg.moveTo(i + 64, 0); fg.lineTo(i, 64); fg.stroke(); }
      const ft = new THREE.CanvasTexture(fc); ft.wrapS = ft.wrapT = THREE.RepeatWrapping; ft.repeat.set(1, 3);
      const fenceMat = new THREE.MeshStandardMaterial({ map: ft, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.4 });
      const fg2 = mergeGeometries([
        this.ribbon(all, (i) => this.wallL[i] + 0.2, (i) => this.wallL[i] + 0.2, wallH, wallH + 3.2, { closed: true, vScale: 1.2 }),
        this.ribbon(all, (i) => -this.wallR[i] - 0.2, (i) => -this.wallR[i] - 0.2, wallH + 3.2, wallH, { closed: true, vScale: 1.2 }),
      ]);
      group.add(new THREE.Mesh(fg2, fenceMat));
    }

    // ---- Start / finish line & grid ----
    const si = this.startIndex;
    const sIdx = []; for (let j = 0; j <= 1; j++) sIdx.push((si + j) % N);
    const checker = checkerTexture();
    const chkMat = new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const chk = new THREE.Mesh(this.ribbon([si, (si + 1) % N], -hw, hw, 0.015, 0.015, { uA: 0, uB: 1, vScale: this.ds * 1.0 }), chkMat);
    chk.receiveShadow = true;
    group.add(chk);
    // grid slots
    this.gridSlots = [];
    const gridMat = new THREE.MeshBasicMaterial({ map: gridBoxTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, color: 0xdddddd });
    for (let k = 0; k < 22; k++) {
      const s = this.startS - 10 - k * 8;
      const lat = (k % 2 === 0 ? 1 : -1) * hw * 0.32;
      const p = this.pointAt(s, lat);
      const h = this.headingAt(s);
      this.gridSlots.push({ s, lat, pos: p.clone(), heading: h });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.5), gridMat);
      plane.rotation.order = 'YXZ';
      plane.rotation.set(-Math.PI / 2, h, 0);
      plane.position.set(p.x, p.y + 0.02, p.z);
      plane.translateY(-1.5);
      group.add(plane);
    }

    // ---- Start gantry with lights ----
    const gantry = new THREE.Group();
    const gp = this.pointAt(this.startS + 1, 0);
    gantry.position.copy(gp);
    gantry.rotation.y = this.headingAt(this.startS);
    const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.4, metalness: 0.8 });
    const span = hw + 2.5;
    for (const sd of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 0.6), steel);
      pillar.position.set(sd * span, 4, 0); pillar.castShadow = true; gantry.add(pillar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.6, 1.4, 0.8), steel);
    beam.position.set(0, 7.6, 0); beam.castShadow = true; gantry.add(beam);
    const signTex = (() => {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#0b0d12'; g.fillRect(0, 0, 1024, 128);
      g.fillStyle = '#e10600'; g.fillRect(0, 110, 1024, 18);
      g.fillStyle = '#fff'; g.font = 'italic 900 70px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(this.def.name.toUpperCase() + '  GRAND PRIX', 512, 58);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.6 });
    for (const sd of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(span * 2, 1.3), signMat);
      sign.position.set(0, 7.6, sd * 0.41); sign.rotation.y = sd > 0 ? 0 : Math.PI; gantry.add(sign);
    }
    this.startLights = [];
    const housing = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.5 });
    for (let l = 0; l < 5; l++) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.5), housing);
      box.position.set((l - 2) * 1.0, 6.0, -0.2); gantry.add(box);
      const mat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff0000, emissiveIntensity: 0 });
      for (let r = 0; r < 2; r++) {
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), mat);
        lamp.position.set((l - 2) * 1.0, 6.35 - r * 0.6, -0.46);
        lamp.rotation.y = Math.PI; gantry.add(lamp);
      }
      this.startLights.push(mat);
    }
    group.add(gantry);

    // ---- Racing line visualisation ----
    const rlGeo = this.ribbon(all, (i) => this.raceOff[i] - 0.22, (i) => this.raceOff[i] + 0.22, 0.025, 0.025, { closed: true });
    const cols = new Float32Array(rlGeo.attributes.position.count * 3);
    const cGreen = new THREE.Color(0x22e05a), cYel = new THREE.Color(0xffd000), cRed = new THREE.Color(0xff1a1a);
    for (let v = 0; v < rlGeo.attributes.position.count; v++) {
      const i = Math.floor(v / 2) % N;
      const z = this.brakeZone[i];
      const c = z === 2 ? cRed : z === 1 ? cYel : cGreen;
      cols[v * 3] = c.r; cols[v * 3 + 1] = c.g; cols[v * 3 + 2] = c.b;
    }
    rlGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.racingLineMesh = new THREE.Mesh(rlGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.racingLineMesh.renderOrder = 2;
    group.add(this.racingLineMesh);

    // ---- Terrain ----
    group.add(this.buildTerrain(quality));

    this.group = group;
    return group;
  }

  baseHeight(x, z) {
    const env = this.env, b = this.bounds;
    let h = 0;
    if (env.hills) {
      const dx = x - b.cx, dz = z - b.cz;
      const r = Math.hypot(dx, dz);
      const far = smoothstep(b.maxR + 100, b.maxR + 900, r);
      h += (fbm(x * 0.004, z * 0.004) - 0.45) * env.hills * (0.25 + far);
      if (env.mountains) {
        const m = smoothstep(b.maxR + 350, b.maxR + 1600, r);
        h += m * m * 420 * (0.55 + fbm(x * 0.0018, z * 0.0018));
      }
    }
    if (env.dunes) h += (Math.sin(x * 0.012 + Math.sin(z * 0.008) * 2) * 0.5 + 0.5) * 9 * smoothstep(0, 300, this.distanceToTrack(x, z, 300));
    if (env.sea) {
      const seaZ = b.maxZ + 70;
      h -= smoothstep(seaZ - 40, seaZ + 60, z) * 25;
    }
    if (env.city) {
      const seaZ = b.maxZ + 140;
      h -= smoothstep(seaZ - 10, seaZ + 20, z) * 8;
    }
    return h;
  }

  terrainHeight(x, z) {
    const n = this.nearest(x, z, 160);
    const base = this.baseHeight(x, z);
    if (!n) return base;
    const d = Math.sqrt(n.d2);
    const wl = Math.max(this.wallL[n.i], this.wallR[n.i]);
    const t = smoothstep(wl + 4, wl + 120, d);
    return (this.py[n.i] - 0.12) * (1 - t) + base * t;
  }

  buildTerrain(quality) {
    const b = this.bounds, env = this.env;
    const margin = env.mountains ? 2200 : 1400;
    const sizeX = (b.maxX - b.minX) + margin * 2, sizeZ = (b.maxZ - b.minZ) + margin * 2;
    const res = quality.scenery >= 1 ? 320 : 220;
    const geo = new THREE.PlaneGeometry(sizeX, sizeZ, res, res);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const cx = b.cx, cz = b.cz;
    const colors = new Float32Array(pos.count * 3);
    const cBase = new THREE.Color(env.ground), cAlt = new THREE.Color(env.ground2);
    const cRock = new THREE.Color(env.mountains ? 0x6d6a66 : env.ground2), cSnow = new THREE.Color(0xf4f6fa);
    const tmp = new THREE.Color();
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v) + cx, z = pos.getZ(v) + cz;
      const h = this.terrainHeight(x, z);
      pos.setXYZ(v, x, h, z);
      const nz = fbm(x * 0.01, z * 0.01, 3);
      tmp.copy(cBase).lerp(cAlt, nz);
      if (env.mountains) {
        if (h > 90) tmp.lerp(cRock, smoothstep(90, 160, h));
        if (h > 230) tmp.lerp(cSnow, smoothstep(230, 300, h));
      }
      if (env.sea && h < -3) tmp.lerp(new THREE.Color(0xd8c9a0), 0.7);
      colors[v * 3] = tmp.r; colors[v * 3 + 1] = tmp.g; colors[v * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    // world-space uv for detail texture
    const uv = geo.attributes.uv;
    for (let v = 0; v < pos.count; v++) uv.setXY(v, pos.getX(v) / 30, pos.getZ(v) / 30);
    const tex = noiseGroundTexture('#9a9a9a', 'ground-detail');
    const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.terrainSize = { sizeX, sizeZ };
    return mesh;
  }
}
