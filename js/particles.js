import * as THREE from 'three';
import { softParticleTexture } from './textures.js';

// GPU point particles with per-particle size/alpha/colour.
class ParticlePool {
  constructor(max, additive) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: softParticleTexture() }, scale: { value: 600 } , fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } },
      vertexShader: `
        attribute vec4 pcolor; attribute float psize; uniform float scale;
        varying vec4 vCol; varying float vFog;
        void main(){
          vCol = pcolor;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = psize * scale / max(-mv.z, 0.1);
          vFog = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
        varying vec4 vCol; varying float vFog;
        void main(){
          vec4 t = texture2D(map, gl_PointCoord);
          float f = smoothstep(fogNear, fogFar, vFog);
          gl_FragColor = vec4(mix(vCol.rgb, fogColor, ${additive ? '0.0' : 'f'}), vCol.a * t.a * ${additive ? '(1.0-f)' : '1.0'});
        }`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  emit(x, y, z, vx, vy, vz, { life = 1, size = 1, grow = 1, r = 1, g = 1, b = 1, a = 1, drag = 1, grav = 0 } = {}) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
    this.alpha0[i] = a;
    this.size[i] = size; this.grow[i] = grow; this.life[i] = life; this.maxLife[i] = life; this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.col[i * 4 + 3] !== 0) this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt; this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.col[i * 4 + 3] = this.alpha0[i] * Math.min(1, t * 1.5) * Math.min(1, (1 - t) * 8 + 0.2);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.pcolor.needsUpdate = true; g.attributes.psize.needsUpdate = true;
  }
}

export class Particles {
  constructor(scene, quality) {
    const mult = quality.particles === 'low' ? 0.4 : quality.particles === 'medium' ? 0.7 : 1;
    this.mult = mult;
    this.smoke = new ParticlePool(Math.round(2500 * mult), false);
    this.sparks = new ParticlePool(Math.round(1500 * mult), true);
    scene.add(this.smoke.points, this.sparks.points);
    this.scene = scene;
  }
  setSize(h, fov) {
    const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this.smoke.points.material.uniforms.scale.value = s;
    this.sparks.points.material.uniforms.scale.value = s;
  }
  setFog(fog) {
    if (!fog) return;
    for (const p of [this.smoke, this.sparks]) {
      const u = p.points.material.uniforms;
      u.fogColor.value.copy(fog.color); u.fogNear.value = fog.near; u.fogFar.value = fog.far;
    }
  }
  tyreSmoke(x, y, z, vx, vz, amount, wet) {
    if (Math.random() > amount * this.mult) return;
    const c = wet ? 0.85 : 0.82;
    this.smoke.emit(x + (Math.random() - 0.5) * 0.4, y + 0.2, z + (Math.random() - 0.5) * 0.4, vx * 0.3 + (Math.random() - 0.5), 0.6 + Math.random() * 0.6, vz * 0.3 + (Math.random() - 0.5),
      { life: 1.6 + Math.random(), size: 0.8, grow: 3.0, r: c, g: c, b: c, a: wet ? 0.25 : 0.38, drag: 1.2 });
  }
  dirt(x, y, z, vx, vz, color) {
    if (Math.random() > 0.6 * this.mult) return;
    this.smoke.emit(x, y + 0.2, z, vx * 0.2 + (Math.random() - 0.5) * 2, 1 + Math.random() * 2, vz * 0.2 + (Math.random() - 0.5) * 2,
      { life: 1.2, size: 0.6, grow: 2.5, r: color.r, g: color.g, b: color.b, a: 0.5, drag: 1.5, grav: 2 });
  }
  spray(x, y, z, vx, vz, speed) {
    const n = Math.min(3, speed / 20) * this.mult;
    for (let k = 0; k < n; k++) {
      if (Math.random() > 0.8) continue;
      this.smoke.emit(x + (Math.random() - 0.5) * 1.6, y + 0.3, z + (Math.random() - 0.5) * 1.6, vx * 0.55 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, vz * 0.55 + (Math.random() - 0.5) * 3,
        { life: 0.7 + Math.random() * 0.5, size: 0.7, grow: 2.6, r: 0.78, g: 0.8, b: 0.84, a: 0.11, drag: 2.2 });
    }
  }
  sparksBurst(x, y, z, vx, vz, count) {
    for (let k = 0; k < count * this.mult; k++) {
      this.sparks.emit(x, y, z, vx * 0.6 + (Math.random() - 0.5) * 8, Math.random() * 4, vz * 0.6 + (Math.random() - 0.5) * 8,
        { life: 0.25 + Math.random() * 0.4, size: 0.05 + Math.random() * 0.04, grow: -0.05, r: 2.0, g: 1.2 + Math.random() * 0.5, b: 0.4, a: 1, drag: 1.5, grav: 9 });
    }
  }
  plankSparks(x, y, z, vx, vz) {
    for (let k = 0; k < 2; k++) {
      this.sparks.emit(x + (Math.random() - 0.5) * 0.6, y + 0.05, z, vx * 0.75 + (Math.random() - 0.5) * 3, Math.random() * 1.5, vz * 0.75 + (Math.random() - 0.5) * 3,
        { life: 0.1 + Math.random() * 0.18, size: 0.03, grow: -0.05, r: 1.6, g: 1.0, b: 0.45, a: 1, drag: 2, grav: 6 });
    }
  }
  update(dt) { this.smoke.update(dt); this.sparks.update(dt); }
  dispose() {
    for (const p of [this.smoke, this.sparks]) { this.scene.remove(p.points); p.points.geometry.dispose(); p.points.material.dispose(); }
  }
}
