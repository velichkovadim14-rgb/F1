import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { carbonTexture, numberTexture, tyreSidewallTexture } from './textures.js';

// Procedural modern open-wheel race car. Faces +Z, origin on the ground between the axles.

export const CAR_DIMS = { wheelbase: 3.6, frontAxle: 1.75, rearAxle: -1.85, track: 0.8, wheelR: 0.36 };

// Superellipse loft: sections [{z, w, h, y, x?, r?}]
function loft(sections, radial = 24, capStart = true, capEnd = true) {
  const pos = [], uv = [], idx = [];
  const n = sections.length;
  for (let i = 0; i < n; i++) {
    const s = sections[i];
    const r = s.r ?? 2.6;
    const e = 2 / r;
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      const c = Math.cos(th), sn = Math.sin(th);
      const x = (s.x || 0) + s.w * Math.sign(c) * Math.pow(Math.abs(c), e);
      let yy = sn;
      // flatter bottom
      if (sn < 0 && s.flat) yy = sn * s.flat;
      const y = s.y + s.h * Math.sign(yy) * Math.pow(Math.abs(yy), e);
      pos.push(x, y, s.z);
      uv.push(j / radial, i / (n - 1));
    }
  }
  const row = radial + 1;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
    // sections go from +z (nose) to -z (tail)
    idx.push(a, b, c, b, d, c);
  }
  const addCap = (i, flip) => {
    const s = sections[i];
    const center = pos.length / 3;
    pos.push(s.x || 0, s.y, s.z); uv.push(0.5, i / (n - 1));
    for (let j = 0; j < radial; j++) {
      const a = i * row + j, b = a + 1;
      if (flip) idx.push(center, b, a); else idx.push(center, a, b);
    }
  };
  if (capStart) addCap(0, true);
  if (capEnd) addCap(n - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function liveryTexture(team) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  // u: around (0 right side, .25 top, .5 left, .75 bottom), v: nose(0) -> tail(1)
  g.fillStyle = team.primary; g.fillRect(0, 0, S, S);
  // top spine stripe
  g.fillStyle = team.secondary;
  g.fillRect(S * 0.21, 0, S * 0.08, S);
  g.fillRect(S * 0.71, 0, S * 0.08, S);
  // nose tip
  g.fillRect(0, 0, S, S * 0.1);
  // side swooshes (both sides)
  g.fillStyle = team.accent;
  for (const base of [0, 0.5]) {
    g.beginPath();
    g.moveTo(S * (base + 0.02), S * 0.35);
    g.lineTo(S * (base + 0.2), S * 0.5);
    g.lineTo(S * (base + 0.2), S * 0.62);
    g.lineTo(S * (base + 0.02), S * 0.47);
    g.closePath(); g.fill();
    if (base === 0) { g.save(); }
  }
  g.fillStyle = team.secondary;
  g.fillRect(0, S * 0.66, S, S * 0.04);
  // subtle gradient sheen
  const lg = g.createLinearGradient(0, 0, 0, S);
  lg.addColorStop(0, 'rgba(255,255,255,0.05)'); lg.addColorStop(1, 'rgba(0,0,0,0.15)');
  g.fillStyle = lg; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function sidepodLivery(team) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = team.primary; g.fillRect(0, 0, S, S);
  g.fillStyle = team.secondary;
  g.beginPath(); g.moveTo(0, S * 0.2); g.lineTo(S, S * 0.55); g.lineTo(S, S * 0.75); g.lineTo(0, S * 0.4); g.fill();
  g.fillStyle = team.accent;
  g.fillRect(0, S * 0.85, S, S * 0.05);
  // team name
  g.save();
  g.fillStyle = team.accent === '#111111' || team.accent === '#0a0a0a' || team.accent === '#101820' ? '#ffffff' : team.accent;
  g.font = 'italic 900 22px Arial';
  g.translate(S * 0.04, S * 0.62); g.rotate(Math.PI / 2);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const sharedMats = {};
function getShared() {
  if (sharedMats.carbon) return sharedMats;
  sharedMats.carbon = new THREE.MeshPhysicalMaterial({ map: carbonTexture(), color: 0x9a9a9a, roughness: 0.35, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  sharedMats.matte = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.7, metalness: 0.1 });
  sharedMats.tyre = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.92, metalness: 0.0 });
  sharedMats.rim = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.25, metalness: 0.95 });
  sharedMats.chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.1, metalness: 1.0 });
  sharedMats.visor = new THREE.MeshPhysicalMaterial({ color: 0x111111, roughness: 0.05, metalness: 0.9, clearcoat: 1 });
  sharedMats.light = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1010, emissiveIntensity: 0.6 });
  sharedMats.halo = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.3, metalness: 0.8 });
  return sharedMats;
}

const COMPOUND_COLORS = { soft: '#e10600', medium: '#ffd400', hard: '#f0f0f0', inter: '#16a34a', wet: '#2563eb' };

export function buildCar(team, opts = {}) {
  const S = getShared();
  const group = new THREE.Group();
  group.name = 'car-' + team.id;

  const paint = new THREE.MeshPhysicalMaterial({ map: liveryTexture(team), roughness: 0.3, metalness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.04 });
  const podPaint = new THREE.MeshPhysicalMaterial({ map: sidepodLivery(team), roughness: 0.3, metalness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.04 });
  const second = new THREE.MeshPhysicalMaterial({ color: team.secondary, roughness: 0.3, metalness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.05 });
  const primary = new THREE.MeshPhysicalMaterial({ color: team.primary, roughness: 0.3, metalness: 0.35, clearcoat: 1.0, clearcoatRoughness: 0.05 });

  const buckets = new Map();
  const add = (mat, geo, m) => {
    if (m) geo.applyMatrix4(m);
    let g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  };
  const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // --- Chassis / nose / engine cover ---
  add(paint, loft([
    { z: 2.95, w: 0.07, h: 0.045, y: 0.2, r: 2.4 },
    { z: 2.7, w: 0.10, h: 0.07, y: 0.23, r: 2.4 },
    { z: 2.2, w: 0.15, h: 0.11, y: 0.30, r: 2.6 },
    { z: 1.6, w: 0.21, h: 0.16, y: 0.38, r: 2.8 },
    { z: 1.0, w: 0.26, h: 0.2, y: 0.43, r: 3.0 },
    { z: 0.45, w: 0.3, h: 0.24, y: 0.47, r: 3.2, flat: 0.9 },
    { z: -0.2, w: 0.33, h: 0.26, y: 0.48, r: 3.2, flat: 0.9 },
    { z: -0.75, w: 0.3, h: 0.33, y: 0.52, r: 3.0, flat: 0.9 },
    { z: -1.3, w: 0.23, h: 0.28, y: 0.5, r: 2.8 },
    { z: -1.9, w: 0.14, h: 0.19, y: 0.44, r: 2.6 },
    { z: -2.35, w: 0.07, h: 0.1, y: 0.4, r: 2.4 },
  ], 28));
  // cockpit opening
  add(S.matte, loft([
    { z: 0.35, w: 0.02, h: 0.02, y: 0.735, r: 2 },
    { z: 0.25, w: 0.2, h: 0.03, y: 0.735, r: 2.2 },
    { z: -0.1, w: 0.25, h: 0.035, y: 0.74, r: 2.4 },
    { z: -0.45, w: 0.2, h: 0.03, y: 0.76, r: 2.2 },
    { z: -0.5, w: 0.02, h: 0.02, y: 0.76, r: 2 },
  ], 16));
  // airbox / roll hoop
  add(paint, loft([
    { z: -0.42, w: 0.07, h: 0.12, y: 0.86, r: 2.2 },
    { z: -0.55, w: 0.11, h: 0.15, y: 0.88, r: 2.4 },
    { z: -0.85, w: 0.1, h: 0.13, y: 0.83, r: 2.4 },
    { z: -1.3, w: 0.06, h: 0.07, y: 0.74, r: 2.2 },
  ], 16));
  add(S.matte, new THREE.CircleGeometry(0.07, 16), M(0, 0.9, -0.415, 0, 0, 0, 0.9, 1.4, 1));
  // T-cam
  add(S.matte, box(0.14, 0.03, 0.06), M(0, 1.04, -0.6));
  // shark fin
  const fin = new THREE.Shape();
  fin.moveTo(0, 0); fin.lineTo(1.3, 0); fin.lineTo(1.3, 0.1); fin.quadraticCurveTo(0.4, 0.28, 0, 0.3); fin.closePath();
  add(paint, new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: false }), M(0.006, 0.68, -0.75, 0, Math.PI / 2, 0));

  // --- Sidepods ---
  for (const sd of [-1, 1]) {
    add(podPaint, loft([
      { z: 0.35, x: sd * 0.5, w: 0.2, h: 0.13, y: 0.43, r: 3.2, flat: 0.8 },
      { z: 0.1, x: sd * 0.56, w: 0.24, h: 0.18, y: 0.41, r: 3.4, flat: 0.8 },
      { z: -0.5, x: sd * 0.55, w: 0.24, h: 0.18, y: 0.38, r: 3.2, flat: 0.8 },
      { z: -1.1, x: sd * 0.45, w: 0.17, h: 0.13, y: 0.33, r: 2.8, flat: 0.8 },
      { z: -1.65, x: sd * 0.3, w: 0.08, h: 0.07, y: 0.27, r: 2.4 },
    ], 20));
    // inlet
    add(S.matte, new THREE.PlaneGeometry(0.34, 0.2), M(sd * 0.52, 0.44, 0.355, 0, 0, 0));
    // mirrors
    add(S.carbon, box(0.02, 0.02, 0.2), M(sd * 0.38, 0.72, 0.35, 0, 0, sd * -0.4));
    add(primary, box(0.14, 0.06, 0.05), M(sd * 0.47, 0.78, 0.36));
    add(S.chrome, new THREE.PlaneGeometry(0.12, 0.045), M(sd * 0.47, 0.78, 0.334, 0, Math.PI, 0));
    // bargeboard / floor edge wings
    add(S.carbon, box(0.01, 0.12, 0.6), M(sd * 0.75, 0.13, 0.25, 0, sd * 0.05, 0));
  }

  // --- Floor ---
  const floor = new THREE.Shape();
  floor.moveTo(-0.3, 1.2); floor.lineTo(0.3, 1.2); floor.lineTo(0.78, 0.4); floor.lineTo(0.8, -1.3);
  floor.lineTo(0.55, -1.75); floor.lineTo(0.5, -2.3); floor.lineTo(-0.5, -2.3); floor.lineTo(-0.55, -1.75);
  floor.lineTo(-0.8, -1.3); floor.lineTo(-0.78, 0.4); floor.closePath();
  add(S.carbon, new THREE.ExtrudeGeometry(floor, { depth: 0.03, bevelEnabled: false }), M(0, 0.06, 0, Math.PI / 2, 0, 0));
  // diffuser
  for (let i = -2; i <= 2; i++) add(S.carbon, box(0.01, 0.2, 0.45), M(i * 0.2, 0.17, -2.25, -0.35, 0, 0));
  add(S.carbon, box(1.0, 0.012, 0.45), M(0, 0.24, -2.25, -0.35, 0, 0));

  // --- Front wing ---
  const fwZ = 2.75;
  add(S.carbon, box(1.9, 0.014, 0.34), M(0, 0.1, fwZ));
  for (let k = 0; k < 3; k++) {
    for (const sd of [-1, 1]) {
      add(k === 2 ? second : S.carbon, box(0.62, 0.012, 0.13 - k * 0.02), M(sd * 0.62, 0.135 + k * 0.045, fwZ - 0.08 - k * 0.09, -0.35 - k * 0.15, 0, sd * 0.05));
    }
  }
  for (const sd of [-1, 1]) {
    add(second, box(0.012, 0.24, 0.52), M(sd * 0.95, 0.2, fwZ - 0.05));
    // nose pylons
    add(S.carbon, box(0.012, 0.13, 0.12), M(sd * 0.08, 0.16, 2.65));
  }

  // --- Rear wing ---
  const rwZ = -2.42;
  add(S.carbon, box(1.0, 0.016, 0.32), M(0, 0.92, rwZ, 0.18, 0, 0));
  for (const sd of [-1, 1]) {
    add(primary, box(0.016, 0.62, 0.62), M(sd * 0.51, 0.82, rwZ - 0.03));
    add(second, box(0.018, 0.08, 0.6), M(sd * 0.51, 1.1, rwZ - 0.03));
  }
  add(second, box(1.0, 0.015, 0.04), M(0, 1.12, rwZ - 0.03 + 0.31));
  // beam wing
  add(S.carbon, box(0.9, 0.014, 0.18), M(0, 0.45, rwZ + 0.05, 0.2, 0, 0));
  // swan neck pylon
  add(S.carbon, box(0.03, 0.5, 0.1), M(0, 0.66, rwZ + 0.12, -0.25, 0, 0));
  // rain light
  add(S.light, box(0.12, 0.05, 0.02), M(0, 0.36, -2.46));

  // --- Halo ---
  const haloCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.26, 0.76, -0.45), new THREE.Vector3(-0.27, 0.9, -0.22),
    new THREE.Vector3(-0.21, 0.94, 0.12), new THREE.Vector3(0, 0.955, 0.28),
    new THREE.Vector3(0.21, 0.94, 0.12), new THREE.Vector3(0.27, 0.9, -0.22),
    new THREE.Vector3(0.26, 0.76, -0.45),
  ]);
  add(S.halo, new THREE.TubeGeometry(haloCurve, 40, 0.022, 8, false));
  add(S.halo, new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(0, 0.955, 0.28), new THREE.Vector3(0, 0.73, 0.52)), 4, 0.02, 8, false));

  // --- Suspension ---
  const arm = (a, b, mat = S.carbon, r = 0.012) => {
    const d = new THREE.Vector3().subVectors(b, a);
    const geo = new THREE.CylinderGeometry(r, r, d.length(), 6);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    add(mat, geo, m);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const sd of [-1, 1]) {
    const fz = CAR_DIMS.frontAxle, rz = CAR_DIMS.rearAxle;
    arm(V(sd * 0.15, 0.42, fz + 0.25), V(sd * 0.66, 0.44, fz));
    arm(V(sd * 0.15, 0.42, fz - 0.35), V(sd * 0.66, 0.44, fz));
    arm(V(sd * 0.15, 0.25, fz + 0.2), V(sd * 0.66, 0.24, fz));
    arm(V(sd * 0.15, 0.25, fz - 0.4), V(sd * 0.66, 0.24, fz));
    arm(V(sd * 0.18, 0.33, fz + 0.05), V(sd * 0.66, 0.36, fz + 0.06)); // track rod
    arm(V(sd * 0.2, 0.45, rz + 0.3), V(sd * 0.62, 0.46, rz));
    arm(V(sd * 0.2, 0.25, rz + 0.35), V(sd * 0.62, 0.24, rz));
    arm(V(sd * 0.15, 0.3, rz - 0.3), V(sd * 0.62, 0.3, rz));
  }

  // --- Number on nose ---
  const numMat = new THREE.MeshBasicMaterial({ map: numberTexture(team.number, '#ffffff'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

  // merge buckets
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), numMat);
  num.position.set(0, 0.555, 1.35); num.rotation.x = -Math.PI / 2 + 0.17; num.rotation.z = Math.PI;
  group.add(num);

  // --- DRS flap (animated) ---
  const flapPivot = new THREE.Group();
  flapPivot.position.set(0, 1.03, rwZ - 0.1);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.014, 0.22), S.carbon);
  flap.position.set(0, 0, 0.1);
  flap.castShadow = true;
  flapPivot.add(flap);
  flapPivot.rotation.x = 0.55;
  group.add(flapPivot);

  // --- Driver ---
  const helmetMat = new THREE.MeshPhysicalMaterial({ color: team.secondary, roughness: 0.25, metalness: 0.4, clearcoat: 1 });
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), helmetMat);
  helmet.position.set(0, 0.8, -0.2);
  helmet.scale.set(1, 1, 1.12);
  helmet.castShadow = true;
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 8, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.38, Math.PI * 0.18), S.visor);
  visor.rotation.y = 0;
  helmet.add(visor);
  group.add(helmet);

  // --- Wheels ---
  const compound = opts.compound || 'soft';
  const wheels = [];
  const mkWheel = (front, sd) => {
    const W = front ? 0.3 : 0.4, R = CAR_DIMS.wheelR, Ri = 0.235;
    const pivot = new THREE.Group();
    const spin = new THREE.Group();
    pivot.add(spin);
    const prof = [
      new THREE.Vector2(Ri, -W / 2), new THREE.Vector2(R - 0.035, -W / 2), new THREE.Vector2(R - 0.008, -W / 2 + 0.02),
      new THREE.Vector2(R, -W / 2 + 0.06), new THREE.Vector2(R, W / 2 - 0.06), new THREE.Vector2(R - 0.008, W / 2 - 0.02),
      new THREE.Vector2(R - 0.035, W / 2), new THREE.Vector2(Ri, W / 2),
    ];
    const tyreGeo = new THREE.LatheGeometry(prof, 32);
    tyreGeo.rotateZ(Math.PI / 2);
    const tyre = new THREE.Mesh(tyreGeo, S.tyre);
    tyre.castShadow = true;
    spin.add(tyre);
    const sideMat = new THREE.MeshStandardMaterial({ map: tyreSidewallTexture(COMPOUND_COLORS[compound]), roughness: 0.85, transparent: false });
    for (const s of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(Ri, R - 0.03, 32, 1), sideMat);
      // planar uv for ring: remap so texture spans [-R, R]
      const uvA = ring.geometry.attributes.uv, pA = ring.geometry.attributes.position;
      for (let i = 0; i < uvA.count; i++) uvA.setXY(i, pA.getX(i) / (2 * R) + 0.5, pA.getY(i) / (2 * R) + 0.5);
      ring.rotation.y = s * Math.PI / 2;
      ring.position.x = s * (W / 2 + 0.001);
      spin.add(ring);
      const cover = new THREE.Mesh(new THREE.CircleGeometry(Ri, 24), s === sd ? S.rim : S.matte);
      cover.rotation.y = s * Math.PI / 2;
      cover.position.x = s * (W / 2 - 0.03);
      spin.add(cover);
      // a marker on the cover so the spin is visible
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.035), second);
      mark.rotation.y = s * Math.PI / 2;
      mark.position.x = s * (W / 2 - 0.028);
      spin.add(mark);
    }
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(Ri, Ri, W - 0.06, 24, 1, true), S.rim);
    rim.rotation.z = Math.PI / 2;
    spin.add(rim);
    // brake duct
    const duct = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.26), S.carbon);
    duct.position.x = -sd * (W / 2 - 0.02);
    pivot.add(duct);
    pivot.position.set(sd * (front ? 0.8 : 0.78), R, front ? CAR_DIMS.frontAxle : CAR_DIMS.rearAxle);
    group.add(pivot);
    const wheel = { pivot, spin, front, side: sd, sideMat };
    wheels.push(wheel);
    return wheel;
  };
  mkWheel(true, 1); mkWheel(true, -1); mkWheel(false, 1); mkWheel(false, -1);

  group.userData = { wheels, flapPivot, helmet, team, rainLight: S.light, paint };

  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return group;
}

export function setCompound(car, compound) {
  const col = COMPOUND_COLORS[compound] || COMPOUND_COLORS.soft;
  for (const w of car.userData.wheels) w.sideMat.map = tyreSidewallTexture(col), w.sideMat.needsUpdate = true;
}

// Animate wheels, steering and DRS flap
export function animateCar(car, { steer = 0, spinDelta = 0, drs = false, dt = 0.016 }) {
  const ud = car.userData;
  for (const w of ud.wheels) {
    w.spin.rotation.x += spinDelta;
    if (w.front) w.pivot.rotation.y = steer;
  }
  const target = drs ? 0.0 : 0.55;
  ud.flapPivot.rotation.x += (target - ud.flapPivot.rotation.x) * Math.min(1, dt * 14);
}
