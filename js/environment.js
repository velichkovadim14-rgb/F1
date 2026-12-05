import * as THREE from 'three';
import { Sky } from '../vendor/three/addons/objects/Sky.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { crowdTexture, windowsTexture, adBoardTexture, BRAND_COUNT, cloudTexture, softParticleTexture } from './textures.js';
import { fbm } from './track.js';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const TIME_SETTINGS = {
  day:    { elev: 52, azim: 140, sunCol: 0xfff4e0, sunI: 3.2, hemiSky: 0xbfd8ff, hemiGround: 0x5a5040, hemiI: 0.9, exposure: 0.55 },
  sunset: { elev: 5,  azim: 255, sunCol: 0xffa060, sunI: 2.6, hemiSky: 0xffb48a, hemiGround: 0x403040, hemiI: 0.7, exposure: 0.62 },
  night:  { elev: -12, azim: 200, sunCol: 0xdfe8ff, sunI: 1.6, hemiSky: 0x5a6a9a, hemiGround: 0x202028, hemiI: 0.85, exposure: 0.9 },
};

export class World {
  constructor(renderer, scene, track, env, cond, quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.track = track;
    this.env = env;
    this.cond = cond;
    this.quality = quality;
    this.time = 0;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.setupSkyAndLights();
    this.buildScenery();
    if (cond.weather === 'rain') this.setupRain();
  }

  setupSkyAndLights() {
    const { env, cond, scene, renderer } = this;
    const T = TIME_SETTINGS[cond.time] || TIME_SETTINGS.day;
    const cloudy = cond.weather !== 'clear';
    const rain = cond.weather === 'rain';
    this.T = T;

    const phi = THREE.MathUtils.degToRad(90 - T.elev), theta = THREE.MathUtils.degToRad(T.azim);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    this.sunDir = sunDir;
    const skyParams = {
      turbidity: cloudy ? 14 : env.sky.turbidity,
      rayleigh: cond.time === 'night' ? 0.3 : (cloudy ? 0.6 : env.sky.rayleigh),
      mie: cloudy ? 0.03 : env.sky.mie,
      mieG: env.sky.mieG,
    };
    const makeSky = (scale) => {
      const sk = new Sky(); sk.scale.setScalar(scale);
      const su = sk.material.uniforms;
      su.turbidity.value = skyParams.turbidity; su.rayleigh.value = skyParams.rayleigh;
      su.mieCoefficient.value = skyParams.mie; su.mieDirectionalG.value = skyParams.mieG;
      su.sunPosition.value.copy(sunDir);
      return sk;
    };
    // bake the sky into a cube map used as background (keeps HDR sky out of the bloom)
    const skyScene = new THREE.Scene();
    skyScene.add(makeSky(1000));
    const cubeRT = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(1, 5000, cubeRT);
    cubeCam.update(renderer, skyScene);
    this.skyRT = cubeRT;
    scene.background = cubeRT.texture;
    scene.backgroundIntensity = cond.time === 'sunset' ? 0.55 : cond.time === 'night' ? 1.0 : 0.42;
    const u = { turbidity: { value: skyParams.turbidity }, rayleigh: { value: skyParams.rayleigh }, mieCoefficient: { value: skyParams.mie }, mieDirectionalG: { value: skyParams.mieG } };

    // environment map from the sky
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(makeSky(1000));
    if (cond.time === 'night') {
      envScene.add(new THREE.HemisphereLight(0x8090c0, 0x101018, 1));
      const panelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 5.5) });
      for (let i = 0; i < 10; i++) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(80, 25), panelMat);
        const a = (i / 10) * Math.PI * 2;
        p.position.set(Math.cos(a) * 400, 180 + (i % 3) * 40, Math.sin(a) * 400);
        p.lookAt(0, 0, 0);
        envScene.add(p);
      }
      const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 16), new THREE.MeshBasicMaterial({ color: 0x15161a }));
      ground.rotation.x = -Math.PI / 2; ground.position.y = -5; envScene.add(ground);
    } else {
      const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(env.ground).multiplyScalar(0.5) }));
      ground.rotation.x = -Math.PI / 2; ground.position.y = -5; envScene.add(ground);
    }
    if (cloudy) {
      const grey = new THREE.Mesh(new THREE.SphereGeometry(800, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: rain ? 0x5a6068 : 0x9aa2ac, side: THREE.BackSide, transparent: true, opacity: 0.8 }));
      envScene.add(grey);
    }
    const envRT = pmrem.fromScene(envScene, 0.02, 1, 5000);
    scene.environment = envRT.texture;
    scene.environmentIntensity = cond.time === 'night' ? 0.55 : (rain ? 0.6 : 1.0);
    pmrem.dispose();

    // overcast: replace sky visually with a grey dome blend
    if (cloudy) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(15000, 32, 16), new THREE.MeshBasicMaterial({ color: rain ? 0x4d535b : 0x8d96a0, side: THREE.BackSide, transparent: true, opacity: rain ? 0.9 : 0.72, fog: false, depthWrite: false }));
      if (cond.time === 'night') dome.material.color.set(0x0c0e14);
      if (cond.time === 'sunset') dome.material.color.multiply(new THREE.Color(0xffc8a0));
      this.group.add(dome);
    }

    // stars at night
    if (cond.time === 'night' && !cloudy) {
      const N = 2500, pos = new Float32Array(N * 3);
      const R = rng(42);
      for (let i = 0; i < N; i++) {
        const th = R() * Math.PI * 2, ph = Math.acos(R() * 0.95);
        pos[i * 3] = Math.sin(ph) * Math.cos(th) * 9000; pos[i * 3 + 1] = Math.cos(ph) * 9000; pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 9000;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.group.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, fog: false })));
      // moon
      const moon = new THREE.Mesh(new THREE.SphereGeometry(120, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.5, 2.3), fog: false }));
      moon.position.set(-3000, 3500, -5000); this.group.add(moon);
    }

    // clouds layer
    const clouds = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshBasicMaterial({
      map: cloudTexture(), transparent: true, opacity: cloudy ? 0.9 : 0.35, depthWrite: false, fog: false,
      color: cond.time === 'night' ? 0x223 : (cond.time === 'sunset' ? 0xffc8a8 : 0xffffff),
    }));
    clouds.material.map = clouds.material.map.clone(); clouds.material.map.needsUpdate = true;
    clouds.material.map.repeat.set(8, 8);
    clouds.rotation.x = Math.PI / 2; clouds.position.y = 1800;
    this.clouds = clouds;
    this.group.add(clouds);

    // fog
    let fogCol = new THREE.Color(env.fog);
    if (cond.time === 'sunset') fogCol.lerp(new THREE.Color(0xf0a070), 0.55);
    if (cond.time === 'night') fogCol = new THREE.Color(env.city ? 0x141626 : 0x0b0e18);
    if (cloudy) fogCol.lerp(new THREE.Color(rain ? 0x6a7078 : 0xa0a8b0), cond.time === 'night' ? 0.1 : 0.6);
    const far = this.quality.drawDistance * (rain ? 0.55 : 1) * (env.mountains ? 2.2 : 1);
    scene.fog = new THREE.Fog(fogCol, rain ? 60 : 250, far);
    if (cloudy && cond.time !== 'night') scene.backgroundIntensity *= 1.4;

    // lights
    const hemi = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, T.hemiI * (cloudy ? 1.25 : 1));
    this.group.add(hemi);
    const sun = new THREE.DirectionalLight(T.sunCol, T.sunI * (cloudy ? (rain ? 0.3 : 0.45) : 1));
    if (cond.time === 'night') sun.color.set(0xeef2ff);
    this.sun = sun;
    const sd = cond.time === 'night' ? new THREE.Vector3(0.25, 1, 0.15).normalize() : sunDir.clone();
    if (cond.time === 'sunset') sd.y = Math.max(sd.y, 0.22), sd.normalize();
    this.lightDir = sd;
    sun.castShadow = !!this.quality.shadows;
    const sr = this.quality.shadowRes;
    sun.shadow.mapSize.set(sr, sr);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 600;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    this.group.add(sun);
    this.group.add(sun.target);
    renderer.toneMappingExposure = T.exposure * (cloudy ? 1.25 : 1);
  }

  // ---------------- Scenery ----------------
  buildScenery() {
    const { env, track } = this;
    const R = rng(track.def.id.length * 977 + 13);
    const q = this.quality.scenery;
    this.R = R;

    if (env.sea || env.city) this.buildWater();
    this.buildGrandstands(R);
    this.buildPitBuilding();
    this.buildBillboards(R);
    if (env.trees !== 'none') this.buildTrees(R, Math.round(1600 * env.treeDensity * q));
    if (env.buildings === 'harbor') this.buildHarbor(R, q);
    if (env.buildings === 'skyscrapers') this.buildCity(R, q);
    if (env.buildings === 'pagoda') this.buildPagodas(R);
    if (env.buildings === 'desert') this.buildDesert(R);
    if (env.buildings === 'chalet') this.buildChalets(R, q);
    if (this.cond.time === 'night' || env.city) this.buildLightPoles();
    this.buildTyreStacksAndMarshals(R);
  }

  isFree(x, z, r) {
    return this.track.distanceToTrack(x, z, r + this.track.def.walls + 12) > r + this.track.def.walls + 4;
  }

  buildWater() {
    const b = this.track.bounds;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    // procedural ripple normal map
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const h = (X, Y) => fbm(X / 32, Y / 32, 3);
      const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
      const i = (y * 256 + x) * 4;
      img.data[i] = 128 + dx * 500; img.data[i + 1] = 128 + dy * 500; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const nt = new THREE.CanvasTexture(c); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.set(60, 60);
    const col = this.env.city ? 0x0a1a2a : (this.env.sea || '#1a6fa3');
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.06, metalness: 0.5, normalMap: nt, normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.4 });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(12000, 6000), mat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(b.cx, this.env.city ? -4 : -1.2, b.maxZ + (this.env.city ? 140 : 70) + 3000);
    water.receiveShadow = true;
    this.water = water;
    this.group.add(water);
    // yachts
    if (this.env.sea) {
      const hull = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.3, metalness: 0.2 });
      const glass = new THREE.MeshStandardMaterial({ color: 0x1a2a3a, roughness: 0.1, metalness: 0.8 });
      const R = rng(5);
      for (let i = 0; i < 26; i++) {
        const y = new THREE.Group();
        const L = 18 + R() * 30;
        const h = new THREE.Mesh(new THREE.BoxGeometry(L * 0.22, 2.2, L), hull); h.position.y = 0.6; y.add(h);
        const bow = new THREE.Mesh(new THREE.ConeGeometry(L * 0.11 * 1.41, L * 0.3, 4), hull);
        bow.rotation.set(Math.PI / 2, Math.PI / 4, 0); bow.position.set(0, 0.6, L * 0.6); bow.scale.set(1, 1, 0.45); y.add(bow);
        const cab = new THREE.Mesh(new THREE.BoxGeometry(L * 0.16, 2, L * 0.45), glass); cab.position.set(0, 2.6, -L * 0.05); y.add(cab);
        const top = new THREE.Mesh(new THREE.BoxGeometry(L * 0.17, 0.4, L * 0.5), hull); top.position.set(0, 3.7, -L * 0.05); y.add(top);
        y.position.set(b.minX + R() * (b.maxX - b.minX), -1.2, b.maxZ + 140 + R() * 350);
        y.rotation.y = R() * Math.PI * 2;
        y.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        this.group.add(y);
      }
    }
  }

  standGeometry() {
    if (this._stand) return this._stand;
    const W = 60, D = 16, H = 11;
    const crowd = new THREE.PlaneGeometry(W, Math.hypot(D, H - 1.5));
    crowd.rotateX(-Math.atan2(H - 1.5, D));
    crowd.translate(0, (H + 1.5) / 2, -D / 2);
    const uv = crowd.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 2);
    const concrete = mergeGeometries([
      new THREE.BoxGeometry(W, H, 0.6).translate(0, H / 2, -D - 0.3),
      new THREE.BoxGeometry(0.6, H, D).translate(-W / 2, H / 2, -D / 2),
      new THREE.BoxGeometry(0.6, H, D).translate(W / 2, H / 2, -D / 2),
      new THREE.BoxGeometry(W, 1.5, 0.4).translate(0, 0.75, 0),
      ...[-1, -0.33, 0.33, 1].map((f) => new THREE.BoxGeometry(0.5, 6, 0.5).translate(f * (W / 2 - 1), H + 3, -D + 1)),
    ]);
    const roof = new THREE.BoxGeometry(W + 2, 0.5, D + 4).translate(0, H + 6, -D / 2 + 1);
    roof.rotateX(0); 
    this._stand = { crowd, concrete, roof, W, D };
    return this._stand;
  }

  buildGrandstands(R) {
    const tr = this.track, st = this.standGeometry();
    const placements = [];
    // main straight: both sides near the start line, then a few at slow corners
    const cands = [];
    for (let k = -2; k <= 2; k++) cands.push({ i: (tr.startIndex + Math.round((k * 70) / tr.ds) + tr.N) % tr.N, side: 1, prio: 10 });
    for (let i = 0; i < tr.N; i += 15) {
      if (Math.abs(tr.raceK[i]) > 1 / 90) cands.push({ i, side: tr.k[i] > 0 ? -1 : 1, prio: 5 });
    }
    const used = [];
    for (const c of cands) {
      if (placements.length >= 14) break;
      const i = c.i, sd = c.side;
      const wall = sd > 0 ? tr.wallL[i] : tr.wallR[i];
      const off = (wall + 4) * sd;
      const x = tr.px[i] + tr.nx[i] * off, z = tr.pz[i] + tr.nz[i] * off;
      // facing the track: local -z (front) toward track => rotation so that +z points away
      const ang = Math.atan2(tr.nx[i] * sd, tr.nz[i] * sd);
      // footprint check
      let ok = true;
      for (const [fx, fz] of [[-30, -16], [30, -16], [0, -8], [-30, -2], [30, -2]]) {
        const wx = x + Math.cos(ang) * fx + Math.sin(ang) * -fz, wz = z - Math.sin(ang) * fx + Math.cos(ang) * -fz;
        const n = tr.nearest(wx, wz, 60);
        if (n) { const w = Math.max(tr.wallL[n.i], tr.wallR[n.i]); if (Math.sqrt(n.d2) < Math.min(w, (sd > 0 ? tr.wallL[n.i] : tr.wallR[n.i])) + 2.5) ok = false; }
      }
      if (!ok) continue;
      if (used.some((u) => Math.hypot(u[0] - x, u[1] - z) < 62)) continue;
      used.push([x, z]);
      placements.push({ x, z, y: tr.py[i] - 0.1, ang: ang + Math.PI });
    }
    if (!placements.length) return;
    const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTexture(), roughness: 0.9 });
    const conMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.5, metalness: 0.4 });
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, placements.length); m.castShadow = true; m.receiveShadow = true; return m; };
    const a = mk(st.crowd, crowdMat), b = mk(st.concrete, conMat), c = mk(st.roof, roofMat);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1);
    placements.forEach((p, k) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.ang);
      m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, s1);
      a.setMatrixAt(k, m4); b.setMatrixAt(k, m4); c.setMatrixAt(k, m4);
    });
    this.group.add(a, b, c);
  }

  buildPitBuilding() {
    const tr = this.track;
    const i0 = tr.startIndex;
    const sd = -1; // right side of the main straight
    const g = new THREE.Group();
    const len = 180;
    const steps = Math.round(len / tr.ds);
    // check that the area is free
    for (let k = -steps / 2; k <= steps / 2; k += 10) {
      const i = (i0 + k + tr.N) % tr.N;
      const off = -(tr.wallR[i] + 14);
      const x = tr.px[i] + tr.nx[i] * off, z = tr.pz[i] + tr.nz[i] * off;
      const n = tr.nearest(x, z, 60);
      if (n && Math.abs(n.i - i) > 40 && Math.abs(n.i - i) < tr.N - 40 && Math.sqrt(n.d2) < 40) return;
    }
    const mid = i0;
    const off = -(tr.wallR[mid] + 12);
    const x = tr.px[mid] + tr.nx[mid] * off, z = tr.pz[mid] + tr.nz[mid] * off;
    const body = new THREE.MeshStandardMaterial({ color: 0xe8eaee, roughness: 0.5, metalness: 0.3 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x223344, roughness: 0.05, metalness: 0.9, clearcoat: 1 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(14, 6, len), body); lower.position.set(-7 * sd * 0 , 3, 0); g.add(lower);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(16, 5, len), glass); upper.position.set(0, 8.5, 0); g.add(upper);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(18, 0.6, len + 2), body); roof.position.set(0, 11.3, 0); g.add(roof);
    // garage doors in team colours facing the track (+x local)
    const cols = ['#0b1f6b', '#d10a10', '#b8c2cc', '#ff8000', '#006f62', '#0090ff', '#121212', '#2b4562', '#52e252', '#00a0de'];
    for (let k = 0; k < 10; k++) {
      const door = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.5), new THREE.MeshStandardMaterial({ color: cols[k], roughness: 0.4, emissive: cols[k], emissiveIntensity: 0.15 }));
      door.position.set(7.02, 2.4, -len / 2 + 10 + k * 17.5); door.rotation.y = Math.PI / 2; g.add(door);
    }
    g.position.set(x, tr.py[mid], z);
    g.rotation.y = tr.heading[mid];
    // local +x should point toward the track: track is at +n relative to the building (sd=-1) -> rotate
    // heading rotation maps local +z to tangent, local +x to left normal (+n). Track lies at +n. Good.
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
  }

  buildBillboards(R) {
    const tr = this.track;
    const legMat = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.7, roughness: 0.4 });
    for (let n = 0; n < 12; n++) {
      const i = Math.floor(R() * tr.N);
      const sd = R() < 0.5 ? 1 : -1;
      const off = ((sd > 0 ? tr.wallL[i] : tr.wallR[i]) + 10) * sd;
      const x = tr.px[i] + tr.nx[i] * off, z = tr.pz[i] + tr.nz[i] * off;
      if (!this.isFree(x, z, 6)) continue;
      const g = new THREE.Group();
      const tex = adBoardTexture(Math.floor(R() * BRAND_COUNT));
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: this.cond.time === 'night' ? 0.8 : 0.05 });
      const board = new THREE.Mesh(new THREE.BoxGeometry(24, 3, 0.3), [legMat, legMat, legMat, legMat, mat, mat]);
      board.position.y = 6; g.add(board);
      for (const lx of [-9, 9]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 0.4), legMat); leg.position.set(lx, 3, 0); g.add(leg); }
      g.position.set(x, this.track.terrainHeight(x, z), z);
      g.rotation.y = Math.atan2(tr.nx[i], tr.nz[i]);
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.group.add(g);
    }
  }

  treeKit(type) {
    const kits = {
      deciduous: () => ({
        trunk: new THREE.CylinderGeometry(0.22, 0.35, 3.2, 6).translate(0, 1.6, 0),
        crown: mergeGeometries([new THREE.IcosahedronGeometry(2.6, 1).translate(0, 4.8, 0), new THREE.IcosahedronGeometry(1.9, 1).translate(1.2, 5.6, 0.4), new THREE.IcosahedronGeometry(1.8, 1).translate(-1, 5.4, -0.6)]),
        trunkCol: 0x5a3e2b, crownCols: [0x3d6b25, 0x4a7a2c, 0x56852f, 0x2f5a1d],
      }),
      sakura: () => ({
        trunk: new THREE.CylinderGeometry(0.2, 0.32, 3, 6).translate(0, 1.5, 0),
        crown: mergeGeometries([new THREE.IcosahedronGeometry(2.5, 1).translate(0, 4.4, 0), new THREE.IcosahedronGeometry(2.0, 1).translate(1.4, 4.9, 0.3), new THREE.IcosahedronGeometry(1.8, 1).translate(-1.3, 4.8, -0.5)]),
        trunkCol: 0x3b2a22, crownCols: [0xf6b3cf, 0xf29cc0, 0xfacbe0, 0xe88bb3, 0x4f7f2f],
      }),
      pine: () => ({
        trunk: new THREE.CylinderGeometry(0.18, 0.3, 2.4, 6).translate(0, 1.2, 0),
        crown: mergeGeometries([new THREE.ConeGeometry(2.6, 5, 8).translate(0, 4.2, 0), new THREE.ConeGeometry(2.0, 4, 8).translate(0, 6.6, 0), new THREE.ConeGeometry(1.3, 3, 8).translate(0, 8.6, 0)]),
        trunkCol: 0x4a3426, crownCols: [0x1f4a2a, 0x24522e, 0x2c5e33, 0x1a3f24],
      }),
      palm: () => {
        const fronds = [];
        for (let k = 0; k < 8; k++) {
          const f = new THREE.BoxGeometry(0.7, 0.06, 4).translate(0, 0, 2);
          f.rotateX(0.45); f.rotateY((k / 8) * Math.PI * 2); f.translate(0, 8.2, 0);
          fronds.push(f);
        }
        fronds.push(new THREE.SphereGeometry(0.5, 6, 4).translate(0, 8.1, 0));
        return {
          trunk: new THREE.CylinderGeometry(0.18, 0.32, 8.2, 6).translate(0, 4.1, 0),
          crown: mergeGeometries(fronds.map((f) => f.index ? f.toNonIndexed() : f)),
          trunkCol: 0x8a6a48, crownCols: [0x2f6b2a, 0x3d7a30, 0x4a8a38],
        };
      },
    };
    return kits[type]();
  }

  buildTrees(R, count) {
    const tr = this.track, env = this.env;
    const kit = this.treeKit(env.trees);
    const b = tr.bounds;
    const pos = [];
    const span = 650;
    let tries = 0;
    while (pos.length < count && tries < count * 8) {
      tries++;
      const x = b.minX - span + R() * (b.maxX - b.minX + span * 2);
      const z = b.minZ - span + R() * (b.maxZ - b.minZ + span * 2);
      if (env.sea && z > b.maxZ + 40) continue;
      // clustering via noise
      if (fbm(x * 0.006, z * 0.006, 3) < 0.42) continue;
      const n = tr.nearest(x, z, 80);
      if (n) {
        const w = Math.max(tr.wallL[n.i], tr.wallR[n.i]);
        if (Math.sqrt(n.d2) < w + 6) continue;
      }
      pos.push([x, tr.terrainHeight(x, z) - 0.2, z]);
    }
    const trunkMat = new THREE.MeshStandardMaterial({ color: kit.trunkCol, roughness: 0.95 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const t = new THREE.InstancedMesh(kit.trunk, trunkMat, pos.length);
    const c = new THREE.InstancedMesh(kit.crown, crownMat, pos.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    pos.forEach((p, k) => {
      const s = 0.8 + R() * 0.7;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * Math.PI * 2);
      m4.compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(s, s * (0.85 + R() * 0.35), s));
      t.setMatrixAt(k, m4); c.setMatrixAt(k, m4);
      col.set(kit.crownCols[Math.floor(R() * kit.crownCols.length)]).multiplyScalar(0.85 + R() * 0.3);
      c.setColorAt(k, col);
    });
    t.castShadow = c.castShadow = true;
    t.receiveShadow = c.receiveShadow = true;
    this.group.add(t, c);
  }

  boxWithUV(w, h, d, uScale, vScale) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    for (let face = 0; face < 6; face++) {
      const fw = face < 2 ? d : w;
      for (let v = face * 4; v < face * 4 + 4; v++) {
        if (face === 2 || face === 3) uv.setXY(v, 0.02, 0.02);
        else uv.setXY(v, uv.getX(v) * fw / uScale, uv.getY(v) * h / vScale);
      }
    }
    return g;
  }

  addColoredMerged(geos, colors, mat) {
    if (!geos.length) return null;
    const out = geos.map((g, k) => {
      const ng = g.index ? g.toNonIndexed() : g;
      const c = new THREE.Color(colors[k]);
      const arr = new Float32Array(ng.attributes.position.count * 3);
      for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
      ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      return ng;
    });
    const m = new THREE.Mesh(mergeGeometries(out), mat);
    m.castShadow = true; m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  buildCity(R, q) {
    const tr = this.track, b = tr.bounds, night = this.cond.time === 'night';
    const geos = [], cols = [], neon = [], neonCols = [];
    const neonPalette = [0xff2bd6, 0x00e5ff, 0x7c3aed, 0xff3b3b, 0x22ff88, 0xffd000];
    const count = Math.round(520 * q);
    let tries = 0;
    while (geos.length < count && tries < count * 10) {
      tries++;
      const x = b.minX - 500 + R() * (b.maxX - b.minX + 1000);
      const z = b.minZ - 500 + R() * (b.maxZ - b.minZ + 640);
      const w = 18 + R() * 30, d = 18 + R() * 30;
      if (!this.isFree(x, z, Math.max(w, d) * 0.75)) continue;
      const centerD = Math.hypot(x - b.cx, z - b.cz);
      const h = 20 + Math.pow(R(), 2.2) * 260 * (centerD < 900 ? 1 : 0.6);
      const y0 = tr.terrainHeight(x, z) - 1;
      const g = this.boxWithUV(w, h, d, 24, 96);
      g.rotateY(Math.floor(R() * 4) * Math.PI / 2 + (R() - 0.5) * 0.2);
      g.translate(x, y0 + h / 2, z);
      geos.push(g);
      const tint = [0xbfd4ff, 0xd8e2f0, 0xa8c0d8, 0xfff0d8, 0xc8d0ff][Math.floor(R() * 5)];
      cols.push(tint);
      if (R() < 0.45) {
        const nc = neonPalette[Math.floor(R() * neonPalette.length)];
        const strip = new THREE.BoxGeometry(0.6, h * 0.98, 0.6);
        for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          if (R() < 0.5) continue;
          neon.push(strip.clone().translate(x + sx * w / 2, y0 + h / 2, z + sz * d / 2)); neonCols.push(nc);
        }
        if (R() < 0.6) { neon.push(new THREE.BoxGeometry(w + 1, 0.8, d + 1).translate(x, y0 + h, z)); neonCols.push(nc); }
      }
    }
    const tex = windowsTexture(night, '#9fd3ff', 'city');
    const mat = new THREE.MeshStandardMaterial({ map: night ? null : windowsTexture(false), color: night ? 0x1a1e26 : 0xffffff, vertexColors: true, roughness: 0.35, metalness: 0.6,
      emissive: night ? 0xffffff : 0x000000, emissiveMap: night ? tex : null, emissiveIntensity: night ? 1.4 : 0 });
    this.addColoredMerged(geos, cols, mat);
    if (neon.length) {
      const nm = new THREE.MeshBasicMaterial({ vertexColors: true });
      const m = this.addColoredMerged(neon, neonCols.map((c) => new THREE.Color(c).multiplyScalar(night ? 3 : 1.2)), nm);
      if (m) m.castShadow = false;
    }
  }

  buildHarbor(R, q) {
    const tr = this.track, b = tr.bounds;
    const geos = [], cols = [], roofs = [];
    const pastel = [0xf3e3c3, 0xf5d0a9, 0xe8b4a0, 0xf7f0e0, 0xf0c8c8, 0xd9e6c3, 0xfff1b8];
    const count = Math.round(320 * q);
    let tries = 0;
    while (geos.length < count && tries < count * 12) {
      tries++;
      const x = b.minX - 450 + R() * (b.maxX - b.minX + 900);
      const z = b.minZ - 600 + R() * (b.maxZ - b.minZ + 640);
      if (z > b.maxZ + 30) continue;
      const w = 10 + R() * 16, d = 10 + R() * 14, h = 7 + R() * 22;
      if (!this.isFree(x, z, Math.max(w, d) * 0.75)) continue;
      const y0 = tr.terrainHeight(x, z) - 1;
      const rot = R() * Math.PI;
      const g = this.boxWithUV(w, h, d, 24, 48);
      g.rotateY(rot); g.translate(x, y0 + h / 2, z);
      geos.push(g); cols.push(pastel[Math.floor(R() * pastel.length)]);
      const roof = new THREE.ConeGeometry(Math.hypot(w, d) / 2 * 1.02, 3.5, 4);
      roof.rotateY(Math.PI / 4); roof.scale(w / Math.hypot(w, d) * 1.41, 1, d / Math.hypot(w, d) * 1.41);
      roof.rotateY(rot); roof.translate(x, y0 + h + 1.75, z);
      roofs.push(roof);
    }
    const mat = new THREE.MeshStandardMaterial({ map: windowsTexture(false, '#9fd3ff', 'harbor'), vertexColors: true, roughness: 0.8 });
    this.addColoredMerged(geos, cols, mat);
    this.addColoredMerged(roofs, roofs.map(() => 0xb5532c), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    // lighthouse
    const lh = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), red = new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.6 });
    for (let k = 0; k < 6; k++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(3.2 - k * 0.25, 3.4 - k * 0.25, 5, 16), k % 2 ? red : white); s.position.y = 2.5 + k * 5; lh.add(s); }
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.5, 2) })); lamp.position.y = 32; lh.add(lamp);
    lh.position.set(b.maxX + 120, -1, b.maxZ + 120);
    lh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.group.add(lh);
  }

  buildPagodas(R) {
    const tr = this.track, b = tr.bounds;
    const red = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.7 });
    const wall = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.8 });
    let placed = 0;
    for (let t = 0; t < 200 && placed < 6; t++) {
      const x = b.minX - 200 + R() * (b.maxX - b.minX + 400), z = b.minZ - 200 + R() * (b.maxZ - b.minZ + 400);
      if (!this.isFree(x, z, 20)) continue;
      const g = new THREE.Group();
      const tiers = 3 + Math.floor(R() * 3);
      for (let k = 0; k < tiers; k++) {
        const s = 10 - k * 1.4;
        const body = new THREE.Mesh(new THREE.BoxGeometry(s, 4, s), wall); body.position.y = 2 + k * 5.5; g.add(body);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(s * 1.0, 2.2, 4, 1, true), dark); roof.rotation.y = Math.PI / 4; roof.position.y = 5 + k * 5.5; g.add(roof);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(s * 1.05, 0.5, s * 1.05), red); trim.position.y = 4 + k * 5.5; g.add(trim);
      }
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 6, 6), dark); spire.position.y = tiers * 5.5 + 2.5; g.add(spire);
      g.position.set(x, tr.terrainHeight(x, z) - 0.5, z); g.rotation.y = R() * Math.PI;
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(g); placed++;
    }
    // torii gate spanning the main straight
    const i = (tr.startIndex + Math.round(160 / tr.ds)) % tr.N;
    const torii = new THREE.Group();
    const span = tr.wallL[i] + tr.wallR[i] + 2;
    const cw = (tr.wallL[i] - tr.wallR[i]) / 2;
    for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 14, 12), red); p.position.set(sd * span / 2 + cw, 7, 0); torii.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(span + 8, 1.2, 1.6), dark); top.position.set(cw, 14.4, 0); torii.add(top);
    const top2 = new THREE.Mesh(new THREE.BoxGeometry(span + 4, 1.0, 1.2), red); top2.position.set(cw, 12.6, 0); torii.add(top2);
    torii.position.set(tr.px[i], tr.py[i], tr.pz[i]);
    torii.rotation.y = tr.heading[i] + Math.PI / 2;
    torii.rotation.y = Math.atan2(tr.tx[i], tr.tz[i]);
    // local x along left normal
    torii.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // rotate the group so that local +x aligns with the left normal (heading rotation does that)
    this.group.add(torii);
  }

  buildDesert(R) {
    const tr = this.track, b = tr.bounds, night = this.cond.time !== 'day';
    // marina hotel with LED grid shell
    const i = (tr.startIndex + Math.round(400 / tr.ds)) % tr.N;
    const off = tr.wallL[i] + 45;
    const x = tr.px[i] + tr.nx[i] * off, z = tr.pz[i] + tr.nz[i] * off;
    if (this.isFree(x, z, 30)) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(30, 40, 90), new THREE.MeshStandardMaterial({ color: 0xe8e8ea, roughness: 0.3, metalness: 0.5, emissive: night ? 0xffffff : 0, emissiveMap: night ? windowsTexture(true, '#ffd9a0', 'hotel') : null, emissiveIntensity: 0.8 }));
      body.position.y = 20; g.add(body);
      const shell = new THREE.Mesh(new THREE.SphereGeometry(55, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0xaab4c8, wireframe: true, emissive: night ? 0x5a8cff : 0x000000, emissiveIntensity: 1.5 }));
      shell.scale.set(0.6, 0.9, 1.1); shell.position.y = 6; g.add(shell);
      g.position.set(x, tr.terrainHeight(x, z), z); g.rotation.y = tr.heading[i];
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.group.add(g);
    }
    // modern towers on the horizon
    const geos = [], cols = [];
    for (let k = 0; k < 40; k++) {
      const a = R() * Math.PI * 2, r = 1300 + R() * 900;
      const xx = b.cx + Math.cos(a) * r, zz = b.cz + Math.sin(a) * r;
      const h = 60 + R() * 260, w = 20 + R() * 25;
      const g = this.boxWithUV(w, h, w, 24, 96); g.translate(xx, h / 2 + this.track.baseHeight(xx, zz) - 2, zz);
      geos.push(g); cols.push([0xd8c8b0, 0xc0c8d8, 0xe8e0d0][k % 3]);
    }
    this.addColoredMerged(geos, cols, new THREE.MeshStandardMaterial({ map: night ? null : windowsTexture(false, '#fff', 'desert'), vertexColors: true, roughness: 0.4, metalness: 0.5,
      emissive: night ? 0xffffff : 0, emissiveMap: night ? windowsTexture(true, '#ffd9a0', 'desert-n') : null, emissiveIntensity: 1 }));
  }

  buildChalets(R, q) {
    const tr = this.track, b = tr.bounds;
    const geos = [], cols = [], roofs = [];
    for (let t = 0; t < 600 && geos.length < 50 * q; t++) {
      const x = b.minX - 400 + R() * (b.maxX - b.minX + 800), z = b.minZ - 400 + R() * (b.maxZ - b.minZ + 800);
      const w = 8 + R() * 6, d = 10 + R() * 6, h = 5 + R() * 3;
      if (!this.isFree(x, z, 10)) continue;
      const y0 = tr.terrainHeight(x, z) - 0.5, rot = R() * Math.PI;
      const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rot); g.translate(x, y0 + h / 2, z);
      geos.push(g); cols.push([0x8b5a3c, 0x9a6a46, 0x7a4e32][Math.floor(R() * 3)]);
      const roof = new THREE.CylinderGeometry(0.01, w * 0.75, 4, 3, 1); roof.rotateZ(Math.PI / 2); roof.rotateY(Math.PI / 2);
      roof.scale(1, 1, d / 4 + 0.6); roof.rotateY(rot); roof.translate(x, y0 + h + 1.5, z);
      roofs.push(roof);
    }
    this.addColoredMerged(geos, cols, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    this.addColoredMerged(roofs, roofs.map(() => 0x3b3b40), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  }

  buildLightPoles() {
    const tr = this.track;
    const step = Math.round(45 / tr.ds);
    const pts = [];
    for (let i = 0, k = 0; i < tr.N; i += step, k++) {
      const sd = k % 2 ? 1 : -1;
      const off = ((sd > 0 ? tr.wallL[i] : tr.wallR[i]) + 3) * sd;
      pts.push({ x: tr.px[i] + tr.nx[i] * off, z: tr.pz[i] + tr.nz[i] * off, y: tr.py[i], ang: Math.atan2(-tr.nx[i] * sd, -tr.nz[i] * sd) });
    }
    const pole = new THREE.CylinderGeometry(0.15, 0.25, 16, 6).translate(0, 8, 0);
    const arm = new THREE.BoxGeometry(0.2, 0.2, 4).translate(0, 16, 2);
    const poleGeo = mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()]);
    const head = new THREE.BoxGeometry(1.6, 0.4, 1.0).translate(0, 15.8, 4);
    const pm = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.8, roughness: 0.4 }), pts.length);
    const night = this.cond.time === 'night';
    const hm = new THREE.InstancedMesh(head, new THREE.MeshBasicMaterial({ color: night ? new THREE.Color(5, 4.8, 4.2) : new THREE.Color(0.8, 0.8, 0.8) }), pts.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    pts.forEach((p, k) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.ang);
      m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1));
      pm.setMatrixAt(k, m4); hm.setMatrixAt(k, m4);
    });
    pm.castShadow = true;
    this.group.add(pm, hm);
    // light pools on the road at night
    if (night) {
      const poolMat = new THREE.MeshBasicMaterial({ map: softParticleTexture(), color: 0x6a6450, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5 });
      const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), poolMat, pts.length);
      pts.forEach((p, k) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.ang);
        const v = new THREE.Vector3(0, 0.05, 6).applyQuaternion(q).add(new THREE.Vector3(p.x, p.y, p.z));
        m4.compose(v, q, new THREE.Vector3(1, 1, 1));
        pool.setMatrixAt(k, m4);
      });
      pool.renderOrder = 3;
      this.group.add(pool);
    }
  }

  buildTyreStacksAndMarshals(R) {
    const tr = this.track;
    const posts = [];
    for (let i = 0; i < tr.N; i += Math.round(250 / tr.ds)) {
      const sd = (i / 125) % 2 ? 1 : -1;
      const off = ((sd > 0 ? tr.wallL[i] : tr.wallR[i]) + 1.8) * sd;
      posts.push({ x: tr.px[i] + tr.nx[i] * off, z: tr.pz[i] + tr.nz[i] * off, y: tr.py[i], ang: Math.atan2(tr.nx[i] * sd, tr.nz[i] * sd) });
    }
    const hut = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2.6, 2).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.6 }), posts.length);
    const roof = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.2, 2.4).translate(0, 2.7, 0), new THREE.MeshStandardMaterial({ color: 0xff7a00, roughness: 0.6 }), posts.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    posts.forEach((p, k) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.ang); m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1)); hut.setMatrixAt(k, m4); roof.setMatrixAt(k, m4); });
    hut.castShadow = roof.castShadow = true;
    this.group.add(hut, roof);
  }

  // ---------------- Rain ----------------
  setupRain() {
    const N = this.quality.particles === 'low' ? 2500 : 6000;
    const pos = new Float32Array(N * 6);
    this.rainData = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.rainData[i * 3] = (Math.random() - 0.5) * 80;
      this.rainData[i * 3 + 1] = Math.random() * 40;
      this.rainData[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.35, fog: true }));
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
  }

  update(dt, camera, focus) {
    this.time += dt;
    // shadow camera follows the focus point
    if (focus) {
      const d = this.lightDir;
      this.sun.position.set(focus.x + d.x * 200, focus.y + d.y * 200, focus.z + d.z * 200);
      this.sun.target.position.set(focus.x, focus.y, focus.z);
      // texel snapping to reduce shimmering
      this.sun.target.updateMatrixWorld();
    }
    if (this.clouds) { this.clouds.material.map.offset.x += dt * 0.002; this.clouds.position.x = camera.position.x; this.clouds.position.z = camera.position.z; }
    if (this.water) { this.water.material.normalMap.offset.x += dt * 0.01; this.water.material.normalMap.offset.y += dt * 0.006; }
    if (this.rain) {
      const p = this.rain.geometry.attributes.position.array, rd = this.rainData;
      const N = rd.length / 3;
      const vx = focus && focus.vx ? -focus.vx * 0.02 : 0, vz = focus && focus.vz ? -focus.vz * 0.02 : 0;
      for (let i = 0; i < N; i++) {
        rd[i * 3 + 1] -= dt * 28;
        if (rd[i * 3 + 1] < -2) { rd[i * 3 + 1] += 40; rd[i * 3] = (Math.random() - 0.5) * 80; rd[i * 3 + 2] = (Math.random() - 0.5) * 80; }
        const x = camera.position.x + rd[i * 3], y = camera.position.y + rd[i * 3 + 1] - 10, z = camera.position.z + rd[i * 3 + 2];
        p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z;
        p[i * 6 + 3] = x + vx; p[i * 6 + 4] = y + 0.9; p[i * 6 + 5] = z + vz;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
    if (this.scene.environment) this.scene.environment.dispose();
    this.scene.environment = null;
    if (this.skyRT) this.skyRT.dispose();
    this.scene.background = null;
    this.scene.fog = null;
  }
}
