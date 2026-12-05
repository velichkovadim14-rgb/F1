import { PHYS } from './physics.js';

// Kinematic AI driver following the racing line with a speed profile,
// traffic awareness and overtaking.
export class AIDriver {
  constructor(team, track, { s, lat, pace = 0.93, aggression = 0.6, wet = false, seed = 1 }) {
    this.team = team;
    this.track = track;
    this.s = s;            // cumulative distance (can be negative before start line)
    this.lat = lat;
    this.v = 0;
    this.wet = wet;
    const st = team.stats;
    const teamK = 1 + ((st.power + st.aero + st.handling + st.braking) / 4 - 0.945) * 1.3;
    this.pace = pace * teamK * (0.985 + ((seed * 9301 + 49297) % 233280) / 233280 * 0.03);
    this.aggression = aggression;
    this.overtake = 0;     // current lateral offset from racing line
    this.overtakeTimer = 0;
    this.x = 0; this.y = 0; this.z = 0; this.heading = track.headingAt(s);
    this.vx = 0; this.vz = 0;
    this.steer = 0;
    this.wheelSpin = 0;
    this.rpm = 4000; this.gear = 1;
    this.drsOpen = false;
    this.bump = 0;         // speed loss from contact
    this.mistakeTimer = 5 + Math.random() * 20;
    this.mistake = 0;
    this.updatePose(0);
  }

  get speed() { return this.v; }

  maxAcc(v) {
    const P = PHYS, mu = P.mu * (this.wet ? P.wetGrip : 1);
    const drag = 0.5 * P.rho * P.cdA * v * v / P.mass;
    return Math.min((P.power * 1.08) / (P.mass * Math.max(v, 4)), mu * P.g) - drag;
  }

  update(dt, cars, frozen) {
    const tr = this.track;
    if (frozen) { this.rpm += (6000 + Math.random() * 3000 - this.rpm) * dt * 3; return; }
    const lookS = this.s + Math.max(4, this.v * 0.25);
    let target = tr.sampleArr(tr.vRef, lookS) * this.pace;
    if (tr.sampleArr(tr.vRef, this.s) * this.pace < target) target = tr.sampleArr(tr.vRef, this.s) * this.pace;

    // occasional small mistakes for realism
    this.mistakeTimer -= dt;
    if (this.mistakeTimer < 0) { this.mistake = 0.8 + Math.random() * 1.2; this.mistakeTimer = 25 + Math.random() * 40; }
    if (this.mistake > 0) { this.mistake -= dt; target *= 0.93; }

    // traffic
    let blockV = Infinity;
    let wantSide = 0;
    for (const o of cars) {
      if (o === this) continue;
      let ds = o.progress - this.progress;
      if (ds < -tr.length / 2) ds += tr.length; else if (ds > tr.length / 2) ds -= tr.length;
      const dl = o.lat - this.lat;
      if (ds > 0 && ds < 35 && Math.abs(dl) < 2.4) {
        if (this.v > o.speed * 0.98 || ds < 12) {
          // try to pass
          const room = tr.halfW - 1.4;
          const leftRoom = room - o.lat, rightRoom = o.lat + room;
          wantSide = leftRoom > rightRoom ? 1 : -1;
          if (Math.max(leftRoom, rightRoom) < 2.5 || this.aggression < Math.random() * 0.4) blockV = Math.min(blockV, o.speed + ds * 0.3);
          if (ds < 9 && Math.abs(dl) < 2.0) blockV = Math.min(blockV, o.speed * 0.98);
        }
      }
      // side by side: keep lateral spacing
      if (Math.abs(ds) < 6 && Math.abs(dl) < 2.6) {
        this.overtake += (dl > 0 ? -1 : 1) * dt * 2.5;
      }
    }
    if (wantSide !== 0) {
      this.overtakeTimer = 2.5;
      const desired = wantSide * 3.6;
      this.overtake += Math.sign(desired - this.overtake) * Math.min(Math.abs(desired - this.overtake), dt * 2.2);
    } else if (this.overtakeTimer > 0) {
      this.overtakeTimer -= dt;
    } else {
      this.overtake -= Math.sign(this.overtake) * Math.min(Math.abs(this.overtake), dt * 1.2);
    }
    target = Math.min(target, blockV);
    target *= 1 - this.bump;
    this.bump = Math.max(0, this.bump - dt * 0.5);

    // speed control
    if (this.v < target) this.v += Math.min(this.maxAcc(this.v) * (this.drsOpen ? 1.08 : 1), (target - this.v) / dt) * dt;
    else {
      const mu = PHYS.mu * (this.wet ? PHYS.wetGrip : 1);
      const dec = mu * (PHYS.g + 0.5 * PHYS.rho * PHYS.clA * this.v * this.v / PHYS.mass) * 0.95;
      this.v -= Math.min(dec, (this.v - target) / dt) * dt;
    }
    this.v = Math.max(0, this.v);
    this.throttle = this.v < target - 0.5 ? 1 : 0.2;
    this.braking = this.v > target + 1;

    // lateral position
    const raceLat = tr.sampleArr(tr.raceOff, this.s);
    const lim = tr.halfW - 1.1;
    const desiredLat = Math.max(-lim, Math.min(lim, raceLat + this.overtake));
    const latRate = 1.5 + this.v * 0.05;
    const dLat = desiredLat - this.lat;
    const prevLat = this.lat;
    this.lat += Math.sign(dLat) * Math.min(Math.abs(dLat), latRate * dt);

    // advance along track accounting for lateral offset on curves
    const k = tr.sampleArr(tr.k, this.s);
    const scale = Math.max(0.6, 1 - k * this.lat);
    this.s += (this.v * dt) / scale;

    // gearbox emulation for sound/visuals
    const gearTop = [0, 92, 132, 168, 204, 240, 276, 312, 350];
    const kmh = this.v * 3.6;
    let g = 1; while (g < 8 && kmh > gearTop[g] * 0.93) g++;
    this.gear = g;
    this.rpm = 4000 + Math.min(1, kmh / gearTop[g]) * 8000;
    this.drsOpen = tr.inDrsZone(Math.floor(((this.s % tr.length) + tr.length) % tr.length / tr.ds) % tr.N) && !this.braking;

    this.steer = Math.atan(3.6 * tr.sampleArr(tr.raceK, this.s)) + (this.lat - prevLat) * 0.1;
    this.updatePose(dt);
  }

  get progress() { return this.s; }

  updatePose(dt) {
    const tr = this.track;
    const p = tr.pointAt(this.s, this.lat);
    const ox = this.x, oz = this.z;
    this.x = p.x; this.y = p.y; this.z = p.z;
    if (dt > 0) {
      this.vx = (this.x - ox) / dt; this.vz = (this.z - oz) / dt;
      const mv = Math.hypot(this.vx, this.vz);
      if (mv > 0.5) {
        const h = Math.atan2(this.vx, this.vz);
        let d = h - this.heading; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        this.heading += d * Math.min(1, dt * 12);
      }
      this.wheelSpin += (this.v / PHYS.wheelR) * dt;
    } else {
      this.heading = tr.headingAt(this.s);
    }
  }

  // contact response from another car
  applyContact(nx, nz, pen, impact) {
    const tr = this.track;
    const i = Math.floor((((this.s % tr.length) + tr.length) % tr.length) / tr.ds) % tr.N;
    // push laterally / longitudinally
    const latPush = nx * tr.nx[i] + nz * tr.nz[i];
    const longPush = nx * tr.tx[i] + nz * tr.tz[i];
    this.lat += latPush * pen;
    this.s += longPush * pen;
    this.overtake += latPush * pen;
    if (impact > 0) this.bump = Math.min(0.4, this.bump + impact * 0.02);
  }
}
