import * as THREE from 'three';
import { buildCar } from './carModel.js';

// Dark studio showroom with a car on a turntable for the menus.
export class MenuScene {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 500);
    this.t = 0;
    this.mouse = new THREE.Vector2();
    this.view = 'main';
    this.camPos = new THREE.Vector3(7, 2.2, 8);
    this.camLook = new THREE.Vector3(0, 0.6, 0);
    window.addEventListener('pointermove', (e) => { this.mouse.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5); });
    this.build();
  }

  build() {
    const s = this.scene;
    s.background = new THREE.Color(0x05060a);
    s.fog = new THREE.Fog(0x05060a, 14, 40);

    // studio environment for reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x020203);
    const panel = (w, h, x, y, z, intensity, color = 0xffffff) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    };
    panel(14, 3, 0, 9, 0, 3);
    panel(3, 8, -10, 3, 0, 2.2);
    panel(3, 8, 10, 3, 2, 2.2);
    panel(10, 2, 0, 3, -10, 0.5, 0xff3040);
    panel(10, 2, 0, 2, 10, 1.2, 0x80a8ff);
    s.environment = pmrem.fromScene(env, 0.03).texture;
    s.environmentIntensity = 0.9;
    pmrem.dispose();

    // floor
    const floorMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0c10, roughness: 0.55, metalness: 0.3, clearcoat: 0.2, clearcoatRoughness: 0.5 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    // turntable
    const table = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.3, 0.08, 96), new THREE.MeshPhysicalMaterial({ color: 0x1a1c22, roughness: 0.5, metalness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.4 }));
    table.position.y = 0.04; table.receiveShadow = true; s.add(table);
    this.table = table;
    // glowing rings
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.3) });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.025, 8, 160), ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.085; s.add(ring);
    this.ringMat = ringMat;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.012, 8, 160), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.7, 1.4) }));
    ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.01; s.add(ring2);
    // floor light strips
    const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.2, 1.4) });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.01, 3), stripMat);
      st.position.set(Math.cos(a) * 9, 0.005, Math.sin(a) * 9); st.rotation.y = -a + Math.PI / 2; s.add(st);
    }
    // back wall with light slats
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 14, 64, 1, true, Math.PI * 0.6, Math.PI * 0.8), new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.6, side: THREE.BackSide }));
    wall.position.y = 7; s.add(wall);
    const slat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.9, 1.0) });
    for (let i = 0; i < 18; i++) {
      const a = Math.PI * 0.62 + (i / 17) * Math.PI * 0.76;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 9, 0.06), slat);
      m.position.set(Math.sin(a) * 19.8, 5.5, Math.cos(a) * 19.8); s.add(m);
    }

    // lights
    s.add(new THREE.HemisphereLight(0x8090b0, 0x101015, 0.4));
    const key = new THREE.SpotLight(0xffffff, 6, 40, 0.42, 0.8, 0);
    key.position.set(3, 11, 4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002;
    s.add(key); s.add(key.target);
    const rim = new THREE.SpotLight(0xff4455, 2.2, 30, 0.32, 0.9, 0);
    rim.position.set(-5, 9, -8); rim.target.position.set(0, 0.6, 0); s.add(rim); s.add(rim.target);
    const fill = new THREE.SpotLight(0x88aaff, 3, 30, 0.7, 0.8, 0);
    fill.position.set(8, 3, -2); s.add(fill); s.add(fill.target);

    // floating dust
    const N = 400, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 30; pos[i * 3 + 1] = Math.random() * 10; pos[i * 3 + 2] = (Math.random() - 0.5) * 30; }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x8890a0, size: 0.03, transparent: true, opacity: 0.6 }));
    s.add(this.dust);
  }

  setTeam(team) {
    if (this.car && this.car.userData.team === team) return;
    if (this.car) {
      this.table.remove(this.car);
      this.car.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    this.car = buildCar(team);
    this.car.position.y = 0.04;
    this.table.add(this.car);
    this.ringMat.color.set(team.primary).multiplyScalar(4);
    if (this.ringMat.color.r + this.ringMat.color.g + this.ringMat.color.b < 1) this.ringMat.color.setRGB(3, 3, 3.2);
    this.swapT = 0;
  }

  setView(v) { this.view = v; }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  update(dt) {
    this.t += dt;
    this.table.rotation.y += dt * (this.view === 'garage' ? 0.25 : 0.18);
    const views = {
      main:    { pos: [6.2, 1.9, 7.5], look: [-1.6, 0.55, 0] },
      setup:   { pos: [7.5, 2.6, 7.2], look: [-2.6, 0.4, 0.5] },
      garage:  { pos: [5.5, 2.4, 6.5], look: [0, 0.5, 0] },
      settings:{ pos: [9, 4, 9],       look: [-3.5, 0.5, 0] },
    };
    const V = views[this.view] || views.main;
    const tp = new THREE.Vector3(...V.pos), tl = new THREE.Vector3(...V.look);
    tp.x += this.mouse.x * 0.8; tp.y -= this.mouse.y * 0.4;
    const k = Math.min(1, dt * 2.2);
    this.camPos.lerp(tp, k);
    this.camLook.lerp(tl, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    if (this.car) {
      this.swapT = Math.min(1, (this.swapT || 0) + dt * 2);
      const e = 1 - Math.pow(1 - this.swapT, 3);
      this.car.position.y = 0.04 + (1 - e) * 0.6;
      this.car.scale.setScalar(0.85 + e * 0.15);
      for (const w of this.car.userData.wheels) if (w.front) w.pivot.rotation.y = Math.sin(this.t * 0.5) * 0.25;
    }
    this.dust.rotation.y += dt * 0.02;
    this.dust.position.y = Math.sin(this.t * 0.3) * 0.2;
  }
}
