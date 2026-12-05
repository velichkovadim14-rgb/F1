import * as THREE from 'three';
import { settings } from './settings.js';

export const CAMERA_MODES = ['chase', 'far', 'tcam', 'cockpit', 'nose'];
const CAMERA_NAMES = { chase: 'Chase Cam', far: 'Far Chase', tcam: 'T-Cam', cockpit: 'Cockpit', nose: 'Nose Cam' };

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = settings.gameplay.defaultCamera || 'chase';
    this.yaw = 0;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.shake = 0;
    this.initialized = false;
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
  }
  get modeName() { return CAMERA_NAMES[this.mode]; }
  cycle() {
    const i = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
    this.initialized = false;
    return this.modeName;
  }
  addShake(v) { if (settings.graphics.cameraShake) this.shake = Math.min(1.5, this.shake + v); }

  update(dt, car, model, lookBack) {
    const cam = this.camera;
    const g = settings.graphics;
    const speed = car.speed;
    const h = car.heading;
    if (!this.initialized) { this.yaw = h; this.initialized = true; this.snap = true; }
    let dy = h - this.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * (this.mode === 'far' ? 4 : 6));

    const attached = this.mode === 'tcam' || this.mode === 'cockpit' || this.mode === 'nose';
    if (model) model.userData.helmet.visible = this.mode !== 'cockpit';

    if (!attached) {
      const far = this.mode === 'far';
      const dist = (far ? 10.5 : 6.6) + speed * (far ? 0.02 : 0.012);
      const height = far ? 3.4 : 1.9;
      const yaw = lookBack ? this.yaw + Math.PI : this.yaw;
      const desired = this.tmp.set(car.x - Math.sin(yaw) * dist, car.y + height, car.z - Math.cos(yaw) * dist);
      if (this.snap) this.pos.copy(desired);
      else this.pos.lerp(desired, Math.min(1, dt * 14));
      cam.position.copy(this.pos);
      const ahead = lookBack ? -4 : 4;
      this.look.set(car.x + Math.sin(this.yaw) * ahead, car.y + (far ? 1.0 : 0.9), car.z + Math.cos(this.yaw) * ahead);
      cam.lookAt(this.look);
    } else {
      const local = this.mode === 'tcam' ? [0, 1.18, -0.62] : this.mode === 'cockpit' ? [0, 0.93, -0.12] : [0, 0.72, 1.25];
      model.updateMatrixWorld();
      this.tmp.set(local[0], local[1], local[2]).applyMatrix4(model.matrixWorld);
      cam.position.copy(this.tmp);
      this.tmp2.set(local[0], local[1] - 0.15, lookBack ? -20 : 20).applyMatrix4(model.matrixWorld);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.tmp2);
    }
    this.snap = false;

    // camera shake
    if (this.shake > 0.001 || speed > 60) {
      const hs = settings.graphics.cameraShake ? Math.max(0, speed - 60) * 0.00012 : 0;
      const s = this.shake * 0.08 + hs;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.rotation.z += (Math.random() - 0.5) * s * 0.3;
      this.shake = Math.max(0, this.shake - dt * 3);
    }

    // speed dependent FOV
    const base = g.fov + (attached ? 4 : 0);
    const target = base + (g.speedFov ? Math.min(14, speed * 0.13) : 0) + (car.boosting ? 2 : 0);
    cam.fov += (target - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
  }
}
