// Vehicle dynamics: single-track (bicycle) model with Pacejka-like tyres,
// aero downforce/drag, 8-speed gearbox, ERS and DRS.

export const PHYS = {
  mass: 800,
  power: 640000,      // W (ICE + base MGU-K)
  ersPower: 120000,   // W extra while boosting
  cdA: 1.35,
  clA: 4.2,
  mu: 1.75,
  wetGrip: 0.72,
  a: 1.62,            // CG -> front axle
  b: 1.98,            // CG -> rear axle
  Iz: 1150,
  wheelR: 0.36,
  rho: 1.225,
  g: 9.81,
};
const L = PHYS.a + PHYS.b;
const GEAR_TOP_KMH = [0, 92, 132, 168, 204, 240, 276, 312, 350];
const RPM_IDLE = 4000, RPM_MAX = 12000, RPM_LIMIT = 12300;
const SURF = {
  road:   { grip: 1.0,  drag: 0.0 },
  kerb:   { grip: 0.9,  drag: 0.02 },
  runoff: { grip: 0.86, drag: 0.02 },
  grass:  { grip: 0.5,  drag: 0.35 },
  gravel: { grip: 0.42, drag: 1.4 },
};

function pac(alpha) { return Math.sin(1.45 * Math.atan(18 * alpha)); }

export class CarPhysics {
  constructor(team, track, opts = {}) {
    this.team = team;
    this.track = track;
    const st = team.stats;
    this.powerK = 1 + (st.power - 0.95) * 1.3;
    this.aeroK = 1 + (st.aero - 0.95) * 1.5;
    this.gripK = 1 + (st.handling - 0.95) * 0.7;
    this.brakeK = 1 + (st.braking - 0.95) * 1.2;
    this.wet = !!opts.wet;
    this.reset(0, 0, 0, 0);
    this.gear = 1;
    this.rpm = RPM_IDLE;
    this.ers = 1;
    this.drsOpen = false;
    this.drsAvailable = false;
    this.shiftTimer = 0;
    this.acc = 0;
    this.trackHint = -1;
    this.proj = {};
  }

  reset(x, z, y, heading) {
    this.x = x; this.z = z; this.y = y; this.heading = heading;
    this.vx = 0; this.vz = 0; this.r = 0;
    this.steer = 0; this.steerInput = 0;
    this.throttle = 0; this.brake = 0;
    this.wheelSpin = 0; this.slip = 0; this.lockup = 0; this.wheelspinAmt = 0;
    this.surface = 'road';
    this.latAcc = 0; this.longAcc = 0;
    this.pitch = 0; this.roll = 0;
    this.gear = 1;
    this.accum = 0;
    this.trackHint = -1;
    this.reverse = false;
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get forwardSpeed() { return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading); }

  resetToTrack() {
    const p = this.track.project(this.x, this.z, this.trackHint);
    const s = p.s;
    const pos = this.track.pointAt(s, Math.max(-2, Math.min(2, p.lat * 0.2)));
    this.reset(pos.x, pos.z, pos.y, this.track.headingAt(s));
  }

  // controls: {throttle, brake, steer(-1..1, + = left), handbrake, shiftUp, shiftDown, drs, ers}
  update(dt, ctl, assists, frozen = false) {
    const events = { wallHit: 0, shift: 0 };
    // steering input smoothing
    const sens = assists.steerSensitivity ?? 1;
    if (ctl.analog) {
      this.steerInput = ctl.steer;
    } else {
      const rate = (ctl.steer === 0 ? 6 : 3.2) * (assists.steerSpeed ?? 1);
      const d = ctl.steer - this.steerInput;
      this.steerInput += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    }
    this.throttle += (ctl.throttle - this.throttle) * Math.min(1, dt * 12);
    this.brake += (ctl.brake - this.brake) * Math.min(1, dt * 14);

    // gearbox
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const vLong0 = this.forwardSpeed;
    if (frozen) this.gear = 1;
    else if (!this.reverse) {
      if (assists.autoGears) {
        if (this.rpm > 11700 && this.gear < 8) { this.gear++; this.shiftTimer = 0.06; events.shift = 1; }
        else if (this.gear > 1 && this.rpmFor(vLong0, this.gear - 1) < 10600 && this.rpm < 7600) { this.gear--; this.shiftTimer = 0.05; events.shift = -1; }
      } else {
        if (ctl.shiftUp && this.gear < 8) { this.gear++; this.shiftTimer = 0.05; events.shift = 1; }
        if (ctl.shiftDown && this.gear > 1) {
          if (this.rpmFor(vLong0, this.gear - 1) < RPM_LIMIT + 300) { this.gear--; this.shiftTimer = 0.05; events.shift = -1; }
        }
      }
    }
    // reverse handling
    if (vLong0 < 0.6 && ctl.brake > 0.5 && ctl.throttle < 0.1 && !frozen) this.reverse = true;
    if (this.reverse && (ctl.throttle > 0.1 || vLong0 > 1)) this.reverse = false;

    // ERS
    this.boosting = ctl.ers && this.ers > 0.001 && this.throttle > 0.5 && !frozen;
    if (this.boosting) this.ers = Math.max(0, this.ers - dt * 0.055);
    else this.ers = Math.min(1, this.ers + dt * (0.05 * this.brake + 0.006 * (1 - this.throttle)));

    // DRS
    if (this.drsOpen && (this.brake > 0.1 || !this.drsAvailable)) this.drsOpen = false;
    if (ctl.drs && this.drsAvailable && !this.drsOpen) this.drsOpen = true;

    if (frozen) {
      // engine revs while waiting at the lights
      const targetRpm = RPM_IDLE + this.throttle * 8000;
      this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 6);
      this.vx = this.vz = this.r = 0;
      return events;
    }

    // fixed-step integration
    this.accum += Math.min(dt, 0.1);
    const h = 1 / 240;
    let steps = 0;
    while (this.accum >= h && steps < 30) {
      this.step(h, ctl, assists, sens, events);
      this.accum -= h; steps++;
    }

    // track & walls
    this.collideWalls(events);
    return events;
  }

  rpmFor(v, gear) {
    const top = GEAR_TOP_KMH[gear] / 3.6 * this.gearScale();
    return RPM_IDLE + (Math.max(0, v) / top) * (RPM_MAX - RPM_IDLE);
  }
  gearScale() { return 0.97 + (this.powerK - 1) * 0.6; }

  enginePower(rpm) {
    let f = 0.5 + 0.5 * Math.min(1, Math.max(0, (rpm - RPM_IDLE) / 6500));
    if (rpm > 11400) f *= 1 - (rpm - 11400) / 4000;
    return f;
  }

  step(dt, ctl, assists, sens, events) {
    const P = PHYS, tr = this.track;
    const sinH = Math.sin(this.heading), cosH = Math.cos(this.heading);
    const fx = sinH, fz = cosH, lx = cosH, lz = -sinH;
    const vLong = this.vx * fx + this.vz * fz;
    const vLat = this.vx * lx + this.vz * lz;
    const speed = Math.hypot(vLong, vLat);

    // surface
    const proj = tr.project(this.x, this.z, this.trackHint, this.proj);
    this.trackHint = proj.i;
    this.surface = tr.surfaceAt(proj.i, proj.lat);
    const surf = SURF[this.surface];
    const mu = P.mu * this.gripK * surf.grip * (this.wet ? P.wetGrip : 1);

    // aero
    const drsK = this.drsOpen ? 0.8 : 1;
    const down = 0.5 * P.rho * P.clA * this.aeroK * (this.drsOpen ? 0.9 : 1) * speed * speed;
    const drag = 0.5 * P.rho * P.cdA * drsK * speed * speed;
    const Fz = P.mass * P.g + down;
    // simple longitudinal load transfer
    const transfer = Math.max(-0.06, Math.min(0.06, -this.longAcc * 0.005));
    const FzF = Fz * (0.44 + transfer), FzR = Fz * (0.56 - transfer);

    // steering (speed sensitive)
    const maxSteer = (assists.steeringAssist ? 0.34 / (1 + speed / 22) : 0.38 / (1 + speed / 26)) * sens;
    this.steer = this.steerInput * Math.max(maxSteer, 0.04);

    // engine force
    this.rpm = this.reverse ? RPM_IDLE + Math.abs(vLong) * 400 : Math.max(RPM_IDLE, this.rpmFor(vLong, this.gear));
    let drive = 0;
    const cut = this.shiftTimer > 0 || this.rpm >= RPM_LIMIT;
    if (this.reverse) {
      drive = vLong > -9 ? -this.brake * 5000 : 0;
    } else if (!cut) {
      const power = (P.power * this.powerK * this.enginePower(this.rpm) + (this.boosting ? P.ersPower : 0)) * this.throttle;
      drive = power / Math.max(vLong, 4);
    }
    // braking
    let brakeF = 0;
    if (!this.reverse && this.brake > 0.01 && Math.abs(vLong) > 0.2) {
      const maxB = mu * Fz * 1.05 * this.brakeK;
      brakeF = this.brake * maxB * Math.sign(vLong);
    }
    if (ctl.handbrake && Math.abs(vLong) > 0.2) brakeF += Math.sign(vLong) * mu * FzR * 0.8;

    // slip angles (needed first so traction control can protect lateral grip)
    const vxs = Math.max(Math.abs(vLong), 4);
    const dir = vLong >= 0 ? 1 : -1;
    const alphaF = Math.atan2(vLat + P.a * this.r, vxs) - this.steer * dir;
    const alphaR = Math.atan2(vLat - P.b * this.r, vxs);
    const pacF = pac(alphaF), pacR = pac(alphaR);

    // longitudinal tyre forces with friction ellipse
    const limF = mu * FzF, limR = mu * FzR;
    let FxF = -brakeF * 0.58;
    let FxR = drive - brakeF * 0.42;
    this.lockup = 0; this.wheelspinAmt = 0;
    if (Math.abs(FxF) > limF * 0.98) {
      if (assists.abs) FxF = Math.sign(FxF) * limF * 0.96;
      else { FxF = Math.sign(FxF) * limF * 0.85; this.lockup = 1; }
    }
    if (assists.tractionControl && FxR > 0) {
      // keep enough rear grip for the current cornering demand
      const latNeed = Math.abs(pacR) * limR * 0.92;
      const allow = Math.sqrt(Math.max(0, limR * limR - latNeed * latNeed)) * 0.95;
      FxR = Math.min(FxR, Math.max(allow, limR * 0.25));
    }
    if (FxR > limR * 0.98) {
      this.wheelspinAmt = Math.min(1, (FxR / limR - 1) * 2 + 0.4); FxR = limR * 0.88;
    } else if (FxR < -limR * 0.98) {
      if (assists.abs) FxR = -limR * 0.96;
      else { FxR = -limR * 0.85; this.lockup = 1; }
    }
    if (ctl.handbrake && Math.abs(vLong) > 1) this.lockup = Math.max(this.lockup, 0.8);
    const ell = (fx, lim) => lim * Math.pow(Math.max(0, 1 - (fx / lim) * (fx / lim)), 0.4);
    const latCapF = this.lockup ? limF * 0.35 : ell(FxF, limF);
    const latCapR = (this.wheelspinAmt > 0 || (ctl.handbrake && Math.abs(vLong) > 1)) ? limR * 0.4 : ell(FxR, limR);

    // lateral tyre forces
    let FyF = -latCapF * pacF;
    let FyR = -latCapR * pacR;
    this.slip = Math.max(0, Math.abs(alphaR) - 0.12) * 6 + Math.max(0, Math.abs(alphaF) - 0.14) * 4;
    this.slip = Math.min(1, this.slip + this.wheelspinAmt + this.lockup * Math.min(1, speed / 20));

    // resistances
    const roll = (0.015 + surf.drag * 0.25) * P.mass * P.g * Math.min(1, speed / 2);
    const surfDrag = surf.drag * P.mass * speed * 0.35;
    let Fx = FxF * Math.cos(this.steer) + FxR - FyF * Math.sin(this.steer);
    let Fy = FxF * Math.sin(this.steer) + FyF * Math.cos(this.steer) + FyR;
    const resist = drag + roll + surfDrag;
    if (speed > 0.05) { Fx -= resist * (vLong / speed); Fy -= resist * (vLat / speed) * 0.5; }
    // gravity along slope
    Fx -= P.mass * P.g * (proj.slope || 0) * dir * 0.8;

    let torque = P.a * (FyF * Math.cos(this.steer) + FxF * Math.sin(this.steer)) - P.b * FyR;
    // stability assist: damp excessive yaw
    if (assists.steeringAssist) {
      const rKin = vLong * Math.tan(this.steer) / L;
      const rMax = mu * P.g * 1.6 / Math.max(speed, 5) + 0.3;
      const rTarget = Math.max(-rMax, Math.min(rMax, rKin));
      torque -= (this.r - rTarget) * 4000 * Math.min(1, speed / 10);
    }
    torque -= this.r * 120; // aero/tyre yaw damping

    // integrate
    const ax = (fx * Fx + lx * Fy) / P.mass, az = (fz * Fx + lz * Fy) / P.mass;
    this.vx += ax * dt; this.vz += az * dt;
    this.r += (torque / P.Iz) * dt;

    // low speed: blend to kinematic model to avoid jitter
    if (speed < 3) {
      const rKin = vLong * Math.tan(this.steer) / L;
      const t = 1 - speed / 3;
      this.r = this.r * (1 - t) + rKin * t;
      // kill lateral sliding
      const vl = this.vx * lx + this.vz * lz;
      this.vx -= lx * vl * t * 0.5; this.vz -= lz * vl * t * 0.5;
      // stop creeping when braking
      if (this.brake > 0.1 && !this.reverse && speed < 0.4) { this.vx *= 0.8; this.vz *= 0.8; }
      if (this.throttle < 0.05 && this.brake < 0.05 && speed < 0.3) { this.vx *= 0.9; this.vz *= 0.9; }
    }
    this.heading += this.r * dt;
    this.x += this.vx * dt; this.z += this.vz * dt;

    // accelerations (for visuals / load transfer)
    const vLongN = this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
    this.longAcc += ((vLongN - vLong) / dt - this.longAcc) * 0.05;
    this.latAcc += (vLong * this.r - this.latAcc) * 0.05;

    // ground height
    this.y = proj.y + (this.surface === 'kerb' ? 0.04 : 0);
    this.wheelSpin += (vLong / P.wheelR) * dt * (this.wheelspinAmt > 0 ? 1.6 : 1) * (this.lockup ? 0.1 : 1);
  }

  collideWalls(events) {
    const tr = this.track;
    const p = tr.project(this.x, this.z, this.trackHint, this.proj);
    const rel = this.heading - p.heading;
    const ext = 0.95 * Math.abs(Math.cos(rel)) + 2.4 * Math.abs(Math.sin(rel));
    const limL = tr.wallL[p.i] - ext, limR = -tr.wallR[p.i] + ext;
    let pen = 0, nx = 0, nz = 0;
    if (p.lat > limL) { pen = p.lat - limL; nx = -tr.nx[p.i]; nz = -tr.nz[p.i]; }
    else if (p.lat < limR) { pen = limR - p.lat; nx = tr.nx[p.i]; nz = tr.nz[p.i]; }
    if (pen > 0) {
      this.x += nx * pen; this.z += nz * pen;
      const vn = this.vx * nx + this.vz * nz; // negative = into wall
      if (vn < 0) {
        const impact = -vn;
        this.vx -= nx * vn * 1.35; this.vz -= nz * vn * 1.35;
        const fric = Math.max(0.6, 1 - impact * 0.025);
        this.vx *= fric; this.vz *= fric;
        this.r *= 0.4;
        // nudge heading parallel to the wall
        let d = p.heading - this.heading;
        while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        if (Math.abs(d) < Math.PI / 2) this.heading += d * 0.2;
        else { d = d > 0 ? d - Math.PI : d + Math.PI; this.heading += d * 0.2; }
        events.wallHit = Math.max(events.wallHit, impact + this.speed * 0.05);
      } else {
        events.wallScrape = this.speed;
      }
    }
    this.lat = p.lat; this.trackIndex = p.i; this.s = p.s;
  }

  // Car-to-car contact: each car = two circles (front/rear). b = {x,z,heading,vx,vz}
  // Returns {impact, nx, nz, pen} or null. Normal points from b to a.
  static contact(a, b) {
    const dx0 = a.x - b.x, dz0 = a.z - b.z;
    if (dx0 * dx0 + dz0 * dz0 > 49) return null;
    const R = 1.0, off = 1.45;
    let best = null;
    for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
      const ax = a.x + Math.sin(a.heading) * off * sa, az = a.z + Math.cos(a.heading) * off * sa;
      const bx = b.x + Math.sin(b.heading) * off * sb, bz = b.z + Math.cos(b.heading) * off * sb;
      const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz);
      const pen = 2 * R - d;
      if (pen > 0 && (!best || pen > best.pen)) best = { pen, nx: d > 1e-4 ? dx / d : 1, nz: d > 1e-4 ? dz / d : 0 };
    }
    if (!best) return null;
    const rvx = a.vx - b.vx, rvz = a.vz - b.vz;
    best.vn = rvx * best.nx + rvz * best.nz;
    return best;
  }
}

export { GEAR_TOP_KMH, RPM_IDLE, RPM_MAX, RPM_LIMIT };
