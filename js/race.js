import * as THREE from 'three';
import { TEAMS, TRACKS, ENVIRONMENTS, DIFFICULTY } from './data.js';
import { Track } from './track.js';
import { World } from './environment.js';
import { buildCar, animateCar, setCompound } from './carModel.js';
import { CarPhysics } from './physics.js';
import { AIDriver } from './ai.js';
import { Particles } from './particles.js';
import { CameraRig } from './camera.js';
import { HUD, fmtTime } from './hud.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { settings } from './settings.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export class RaceSession {
  constructor(app, cfg) {
    this.app = app;
    this.cfg = cfg;
    this.mode = cfg.mode; // race | timetrial | practice
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.graphics.fov, innerWidth / innerHeight, 0.1, 30000);
    this.rig = new CameraRig(this.camera);
    this.hud = new HUD(document.getElementById('hud'));
    this.paused = false;
    this.finishedShown = false;
    this.onFinish = null;
    this.sessionBest = { lap: Infinity, sectors: [Infinity, Infinity, Infinity] };
  }

  async load(progress = () => {}) {
    const cfg = this.cfg;
    const def = TRACKS.find((t) => t.id === cfg.trackId) || TRACKS[0];
    const env = ENVIRONMENTS[def.env];
    this.def = def; this.env = env;
    const cond = { time: cfg.time || def.time, weather: cfg.weather || 'clear' };
    this.cond = cond;
    this.wet = cond.weather === 'rain';
    const quality = settings.graphics;

    progress(0.05, 'Surveying circuit');
    await nextFrame();
    this.track = new Track(def, env, cond);
    progress(0.2, 'Laying tarmac');
    await nextFrame();
    this.scene.add(this.track.build(quality));
    progress(0.45, 'Building ' + env.name.toLowerCase());
    await nextFrame();
    this.world = new World(this.app.renderer, this.scene, this.track, env, cond, quality);
    this.track.racingLineMesh.visible = settings.gameplay.racingLine !== 'off';
    progress(0.7, 'Preparing cars');
    await nextFrame();
    this.particles = new Particles(this.scene, quality);
    this.particles.setFog(this.scene.fog);
    this.createCars();
    progress(0.9, 'Warming tyres');
    await nextFrame();
    // compile shaders up front to avoid hitches
    this.app.renderer.compile(this.scene, this.camera);
    this.hud.build(this);
    progress(1, 'Ready');
    await nextFrame();
    this.startSession();
  }

  createCars() {
    const cfg = this.cfg, tr = this.track;
    const playerTeam = TEAMS.find((t) => t.id === cfg.teamId) || TEAMS[0];
    const diff = DIFFICULTY[settings.gameplay.difficulty] || DIFFICULTY.medium;
    this.diff = diff;
    const seats = [];
    if (this.mode === 'race') {
      for (const t of TEAMS) for (let d = 0; d < 2; d++) {
        if (t === playerTeam && d === 0) continue;
        seats.push({ team: t, name: t.drivers[d] });
      }
      // strongest first, with some randomness
      const strength = (t) => (t.stats.power + t.stats.aero + t.stats.handling + t.stats.braking) / 4;
      seats.forEach((s) => (s.score = strength(s.team) + Math.random() * 0.03));
      seats.sort((a, b) => b.score - a.score);
    }
    const nAI = this.mode === 'race' ? Math.min(cfg.opponents ?? 9, seats.length) : 0;
    const ai = seats.slice(0, nAI);
    const total = nAI + 1;
    let gridPos;
    const gp = cfg.gridPos || 'back';
    if (gp === 'pole') gridPos = 0;
    else if (gp === 'middle') gridPos = Math.floor(total / 2);
    else if (gp === 'random') gridPos = Math.floor(Math.random() * total);
    else gridPos = total - 1;
    if (this.mode !== 'race') gridPos = 0;

    this.cars = [];
    const order = ai.slice();
    order.splice(gridPos, 0, { team: playerTeam, name: 'You', player: true });
    order.forEach((seat, k) => {
      const slot = tr.gridSlots[k];
      const model = buildCar(seat.team);
      if (this.wet) setCompound(model, 'inter');
      this.scene.add(model);
      const racer = {
        team: seat.team, name: seat.name, isPlayer: !!seat.player, model, gridIndex: k,
        code: seat.player ? 'YOU' : seat.name.split(' ').pop().slice(0, 3).toUpperCase(),
      };
      if (racer.isPlayer) {
        racer.state = new CarPhysics(seat.team, tr, { wet: this.wet });
        this.player = racer;
      } else {
        racer.state = new AIDriver(seat.team, tr, { s: slot.s, lat: slot.lat, pace: diff.pace * (this.wet ? 0.97 : 1), aggression: diff.aggression, wet: this.wet, seed: k + 1 });
      }
      this.cars.push(racer);
    });
  }

  resetRacers() {
    const tr = this.track;
    for (const c of this.cars) {
      const slot = tr.gridSlots[c.gridIndex];
      if (c.isPlayer) {
        c.state.reset(slot.pos.x, slot.pos.z, slot.pos.y, slot.heading);
        c.state.ers = 1;
        c.state.trackHint = -1;
        c.prevS = slot.s;
      } else {
        const st = c.state;
        st.s = slot.s; st.lat = slot.lat; st.v = 0; st.overtake = 0; st.bump = 0;
        st.x = slot.pos.x; st.z = slot.pos.z; st.y = slot.pos.y; st.heading = slot.heading;
        st.updatePose(0);
      }
      c.progress = slot.s;
      c.lapsDone = -1;
      c.maxLaps = -1;
      c.sectorIdx = -1;
      c.lap = 0;
      c.lapStartTime = null;
      c.sectorStart = null;
      c.curLapTime = 0;
      c.lastLap = null; c.bestLap = null;
      c.sectorTimes = [null, null, null];
      c.bestSectors = [Infinity, Infinity, Infinity];
      c.sectorState = ['', '', ''];
      c.finished = false; c.finishTime = null;
      c.lapInvalid = false;
      c.penalty = 0; c.warnings = 0; c.offTimer = 0;
      c.position = c.gridIndex + 1;
      c.trace = []; c.bestTrace = c.bestTrace || null;
      this.placeModel(c, 0);
    }
  }

  startSession() {
    this.resetRacers();
    this.raceTime = 0;
    this.time = 0;
    this.phase = 'countdown';
    this.countdownT = 0;
    this.lightsOn = 0;
    this.holdTime = 0.4 + Math.random() * 1.4;
    this.totalLaps = this.mode === 'race' ? (this.cfg.laps || 5) : (this.mode === 'timetrial' ? 0 : 0);
    this.leaderFinished = false;
    this.finishedShown = false;
    this.firstTimes = new Map();
    for (const c of this.cars) c.lastBin = null;
    this.order = this.cars.slice();
    for (const m of this.track.startLights) m.emissiveIntensity = 0;
    this.rig.initialized = false;
    this.hud.setVisible(true);
    this.hud.showLights(0, this.mode === 'race');
    // audio
    audio.stopAllEngines();
    audio.stopLoops();
    this.engine = audio.createEngine(true);
    this.aiEngines = [audio.createEngine(false), audio.createEngine(false)];
    audio.createLoops();
    if (this.mode !== 'race') this.hud.message(this.mode === 'timetrial' ? 'TIME TRIAL — SET YOUR FASTEST LAP' : 'FREE PRACTICE', 3);
    else this.hud.message(this.def.name.toUpperCase() + ' — ' + this.totalLaps + ' LAPS', 3);
  }

  restart() {
    this.paused = false;
    this.startSession();
  }

  // time gap using the moment the leader passed the same point
  gapTo(c, leader) {
    const b = Math.floor((c.progress - this.track.startS) / 20);
    const t = this.firstTimes.get(b);
    return t == null ? (leader.progress - c.progress) / Math.max(25, c.state.speed) : this.raceTime - t;
  }
  recordTimes() {
    for (const c of this.cars) {
      const b = Math.floor((c.progress - this.track.startS) / 20);
      if (c.lastBin == null) c.lastBin = b;
      for (let k = c.lastBin + 1; k <= b; k++) if (!this.firstTimes.has(k)) this.firstTimes.set(k, this.raceTime);
      c.lastBin = Math.max(c.lastBin, b);
    }
  }

  // ---------------- main update ----------------
  update(dt) {
    if (this.paused) return;
    dt = Math.min(dt, 1 / 20);
    this.time += dt;
    const tr = this.track, P = this.player, ps = P.state;
    const gp = settings.gameplay;
    input.pollGamepad();

    // global inputs
    if (input.wasPressed('camera')) this.hud.cameraName(this.rig.cycle());
    if (input.wasPressed('toggleHud')) this.hud.setVisible(!this.hud.visible);
    if (input.wasPressed('reset') && this.phase === 'racing') { ps.resetToTrack(); this.hud.message('CAR RESET', 1.2); }

    // countdown
    let frozen = false;
    if (this.phase === 'countdown') {
      frozen = true;
      this.countdownT += dt;
      if (this.mode === 'race') {
        const t = this.countdownT - 1.5;
        const n = Math.max(0, Math.min(5, Math.floor(t) + 1));
        if (t >= 0 && n !== this.lightsOn && n <= 5) {
          this.lightsOn = n;
          audio.beep(660, 0.25, 0.3);
          tr.startLights.forEach((m, i) => (m.emissiveIntensity = i < n ? 6 : 0));
          this.hud.showLights(n, true);
        }
        if (t >= 5 + this.holdTime) this.go();
      } else if (this.countdownT > 1.2) this.go();
    }

    // player controls
    const steerKeys = (input.isDown('left') ? 1 : 0) - (input.isDown('right') ? 1 : 0);
    const analog = Math.abs(input.gp.steer) > 0.02 && steerKeys === 0;
    const ctl = {
      throttle: Math.max(input.isDown('throttle') ? 1 : 0, input.gp.throttle),
      brake: Math.max(input.isDown('brake') ? 1 : 0, input.gp.brake),
      steer: analog ? input.gp.steer : steerKeys,
      analog,
      handbrake: input.isDown('handbrake'),
      shiftUp: input.wasPressed('shiftUp'),
      shiftDown: input.wasPressed('shiftDown'),
      drs: input.wasPressed('drs'),
      ers: input.isDown('ers'),
    };
    if (this.autopilot && this.phase === 'racing') this.autopilotControls(ctl);
    if (P.finished) { ctl.throttle = Math.min(ctl.throttle, 0.35); ctl.ers = false; }
    const assists = {
      tractionControl: gp.tractionControl, abs: gp.abs, steeringAssist: gp.steeringAssist, autoGears: gp.autoGears,
      steerSensitivity: settings.controls.steerSensitivity, steerSpeed: settings.controls.steerSpeed,
    };
    ps.drsAvailable = this.phase === 'racing' && tr.inDrsZone(ps.trackIndex ?? 0) && (this.mode !== 'race' || P.maxLaps >= 1);
    const prevDrsAvail = this.prevDrsAvail;
    if (ps.drsAvailable && !prevDrsAvail && !ps.drsOpen) this.hud.message('DRS ENABLED', 1, 'green');
    this.prevDrsAvail = ps.drsAvailable;
    const ev = ps.update(dt, ctl, assists, frozen);
    if (ev.shift) audio.shift();

    // AI
    for (const c of this.cars) if (!c.isPlayer) c.state.update(dt, this.racerViews(), frozen);

    // collisions player vs AI
    if (!frozen) this.handleContacts();

    // progress & laps
    if (!frozen) {
      this.raceTime += dt;
      this.updateProgress(P);
      for (const c of this.cars) if (!c.isPlayer) { c.progress = c.state.s; this.lapLogic(c); }
      this.trackLimits(P, dt);
      this.recordTimes();
    }
    this.computeOrder();

    // effects, visuals
    for (const c of this.cars) this.placeModel(c, dt);
    this.effects(dt, ev);

    // camera & world
    this.rig.update(dt, ps, P.model, input.isDown('lookBack'));
    this.world.update(dt, this.camera, { x: ps.x, y: ps.y, z: ps.z, vx: ps.vx, vz: ps.vz });
    this.particles.update(dt);
    this.audioUpdate(dt);
    this.track.racingLineMesh.visible = gp.racingLine !== 'off';
    this.hud.update(dt, this);

    // finish handling
    if (P.finished && !this.finishedShown) {
      this.finishTimer = (this.finishTimer || 0) + dt;
      if (this.finishTimer > 3.5) { this.finishedShown = true; this.finishTimer = 0; if (this.onFinish) this.onFinish(this.results()); }
    }
  }

  // Debug helper: drives the player's car along the racing line (window.app.session.autopilot = true)
  autopilotControls(ctl) {
    const tr = this.track, car = this.player.state;
    const sNow = car.s ?? 0;
    const look = 8 + car.speed * 0.45;
    const tgt = tr.pointAt(sNow + look, tr.sampleArr(tr.raceOff, sNow + look));
    let ang = Math.atan2(tgt.x - car.x, tgt.z - car.z) - car.heading;
    while (ang > Math.PI) ang -= 2 * Math.PI; while (ang < -Math.PI) ang += 2 * Math.PI;
    const vT = tr.sampleArr(tr.vRef, sNow + car.speed * 0.3) * 0.97;
    ctl.throttle = car.speed < vT ? 1 : 0;
    ctl.brake = car.speed > vT + 2 ? Math.min(1, (car.speed - vT) / 6) : 0;
    ctl.steer = Math.max(-1, Math.min(1, ang * 6 - car.r * 0.3));
    ctl.analog = true;
    ctl.drs = true;
  }

  go() {
    this.phase = 'racing';
    this.hud.showLights(0, false);
    this.track.startLights.forEach((m) => (m.emissiveIntensity = 0));
    this.hud.showGo();
    audio.beep(1320, 0.5, 0.35);
    if (this.mode === 'race') for (const c of this.cars) { c.lapStartTime = 0; c.sectorStart = 0; }
  }

  racerViews() {
    const P = this.player;
    if (!this._pv) this._pv = {};
    this._pv.progress = P.progress; this._pv.lat = P.state.lat || 0; this._pv.speed = P.state.speed;
    return this.cars.map((c) => (c.isPlayer ? this._pv : c.state));
  }

  handleContacts() {
    const P = this.player, ps = P.state;
    for (const c of this.cars) {
      if (c.isPlayer) continue;
      const a = c.state;
      const ct = CarPhysics.contact(ps, a);
      if (!ct) continue;
      ps.x += ct.nx * ct.pen * 0.55; ps.z += ct.nz * ct.pen * 0.55;
      a.applyContact(-ct.nx, -ct.nz, ct.pen * 0.45, Math.max(0, -ct.vn));
      if (ct.vn < 0) {
        ps.vx -= ct.nx * ct.vn * 0.75; ps.vz -= ct.nz * ct.vn * 0.75;
        ps.r += (Math.random() - 0.5) * Math.min(1.2, -ct.vn * 0.06);
        if (-ct.vn > 2) {
          audio.impact(-ct.vn * 0.7);
          this.rig.addShake(Math.min(1, -ct.vn * 0.05));
          this.particles.sparksBurst(ps.x - ct.nx, ps.y + 0.3, ps.z - ct.nz, ps.vx, ps.vz, 14);
        }
      }
    }
    // AI vs AI: simple separation
    for (let i = 0; i < this.cars.length; i++) {
      const A = this.cars[i]; if (A.isPlayer) continue;
      for (let j = i + 1; j < this.cars.length; j++) {
        const B = this.cars[j]; if (B.isPlayer) continue;
        const ct = CarPhysics.contact(A.state, B.state);
        if (!ct) continue;
        A.state.applyContact(ct.nx, ct.nz, ct.pen * 0.5, 0);
        B.state.applyContact(-ct.nx, -ct.nz, ct.pen * 0.5, 0);
      }
    }
  }

  updateProgress(P) {
    const ps = P.state, L = this.track.length;
    let d = ps.s - P.prevS;
    if (d < -L / 2) d += L; else if (d > L / 2) d -= L;
    P.progress += d;
    P.prevS = ps.s;
    this.lapLogic(P);
  }

  lapLogic(c) {
    const tr = this.track, L = tr.length;
    const rel = c.progress - tr.startS;
    const laps = Math.floor(rel / L);
    const sector = Math.floor(rel / (L / 3));
    const now = this.raceTime;
    if (c.lapStartTime != null) c.curLapTime = now - c.lapStartTime;

    // sectors
    if (sector > c.sectorIdx) {
      if (c.sectorIdx >= 0 && c.lapStartTime != null) {
        const sIdx = c.sectorIdx % 3;
        const t = now - c.sectorStart;
        c.sectorTimes[sIdx] = t;
        if (c.isPlayer) {
          let state = 'yellow';
          if (!c.lapInvalid && t < c.bestSectors[sIdx]) { c.bestSectors[sIdx] = t; state = 'green'; }
          if (!c.lapInvalid && t < this.sessionBest.sectors[sIdx]) { this.sessionBest.sectors[sIdx] = t; state = 'purple'; }
          c.sectorState[sIdx] = state;
          if (sIdx === 0) { c.sectorState[1] = ''; c.sectorState[2] = ''; }
        } else if (t < this.sessionBest.sectors[sIdx]) this.sessionBest.sectors[sIdx] = t;
      }
      c.sectorStart = now;
      c.sectorIdx = sector;
    }

    // live delta trace
    if (c.isPlayer && c.lapStartTime != null && laps >= 0) {
      const bin = Math.floor((((rel % L) + L) % L) / 10);
      if (c.trace[bin] == null) c.trace[bin] = c.curLapTime;
      c.liveDelta = (c.bestTrace && c.bestTrace[bin] != null && !this.isRaceStartLap(c)) ? c.curLapTime - c.bestTrace[bin] : null;
    }

    // laps
    if (laps > c.maxLaps) {
      const prev = c.maxLaps;
      c.maxLaps = laps;
      c.lapsDone = laps;
      if (prev >= 0) this.completeLap(c, now);
      else if (this.mode !== 'race') { c.lapStartTime = now; c.sectorStart = now; c.trace = []; c.lapInvalid = false; }
    }
  }

  isRaceStartLap(c) { return this.mode === 'race' && c.lapsDone < 1; }

  completeLap(c, now) {
    const lapTime = now - c.lapStartTime;
    const valid = !c.lapInvalid;
    c.lastLap = lapTime;
    c.lap = c.maxLaps;
    if (valid && (c.bestLap == null || lapTime < c.bestLap)) {
      c.bestLap = lapTime;
      if (c.isPlayer) { c.bestTrace = c.trace.slice(); }
    }
    if (c.isPlayer && valid && this.onLap) this.onLap(lapTime);
    let fastest = false;
    if (valid && lapTime < this.sessionBest.lap) { this.sessionBest.lap = lapTime; fastest = true; this.sessionBest.holder = c; }
    if (c.isPlayer) {
      if (!valid) this.hud.message('LAP INVALID  ' + fmtTime(lapTime), 2.5, 'red');
      else if (fastest && this.mode === 'race') this.hud.message('FASTEST LAP  ' + fmtTime(lapTime), 3, 'purple');
      else if (c.bestLap === lapTime) this.hud.message('PERSONAL BEST  ' + fmtTime(lapTime), 3, 'green');
      else this.hud.message('LAP  ' + fmtTime(lapTime), 2.5);
      if (this.mode === 'race' && this.totalLaps - c.lap === 1 && !this.leaderFinished) setTimeout(() => this.hud.message('FINAL LAP', 2.5, 'white'), 2600);
    }
    c.lapStartTime = now;
    c.trace = [];
    c.lapInvalid = false;
    // race finish
    if (this.mode === 'race' && !c.finished && (c.lap >= this.totalLaps || this.leaderFinished)) {
      c.finished = true;
      c.finishTime = now + c.penalty;
      this.leaderFinished = true;
      if (c.isPlayer) {
        this.hud.message(c.position === 1 ? 'VICTORY!' : 'FINISHED  P' + c.position, 4, c.position === 1 ? 'gold' : 'white');
      }
    }
  }

  trackLimits(P, dt) {
    if (!settings.gameplay.trackLimits) return;
    const ps = P.state, tr = this.track;
    const lim = tr.halfW + (tr.kerb[ps.trackIndex] ? tr.kerbW : 0) + 1.0;
    if (Math.abs(ps.lat) > lim && P.lapStartTime != null) {
      P.offTimer += dt;
      if (P.offTimer > 0.25 && !P.lapInvalid) {
        if (this.mode === 'race') {
          P.warnings++;
          if (P.warnings >= 4) { P.penalty += 5; this.hud.penalty('+5s PENALTY — TRACK LIMITS'); P.warnings = 0; }
          else this.hud.penalty(`TRACK LIMITS WARNING ${P.warnings}/3`);
          P.lapInvalid = true;
        } else {
          P.lapInvalid = true;
          this.hud.penalty('LAP INVALIDATED — TRACK LIMITS');
        }
      }
    } else P.offTimer = 0;
  }

  computeOrder() {
    const arr = this.cars.slice();
    arr.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    arr.forEach((c, i) => (c.position = i + 1));
    this.order = arr;
  }

  placeModel(c, dt) {
    const m = c.model, s = c.state;
    m.position.set(s.x, s.y, s.z);
    m.rotation.order = 'YXZ';
    m.rotation.y = s.heading;
    let pitch = 0, roll = 0;
    const tr = this.track;
    const idx = c.isPlayer ? (s.trackIndex ?? 0) : Math.floor((((s.s % tr.length) + tr.length) % tr.length) / tr.ds) % tr.N;
    let rel = s.heading - tr.heading[idx];
    pitch = -Math.atan(tr.slope[idx]) * Math.cos(rel);
    if (c.isPlayer) {
      pitch += -s.longAcc * 0.0012;
      roll = Math.max(-0.03, Math.min(0.03, s.latAcc * 0.0009));
      if (s.surface === 'kerb' && s.speed > 5) m.position.y += Math.sin(this.time * 90) * 0.012;
      if (s.surface === 'grass' || s.surface === 'gravel') m.position.y += (Math.random() - 0.5) * 0.03 * Math.min(1, s.speed / 20);
    }
    m.rotation.x = pitch; m.rotation.z = roll;
    const spinD = s.wheelSpin - (c.lastSpin ?? s.wheelSpin);
    c.lastSpin = s.wheelSpin;
    animateCar(m, { steer: c.isPlayer ? s.steer * 1.5 : Math.max(-0.4, Math.min(0.4, s.steer)), spinDelta: spinD, drs: s.drsOpen, dt });
    // rain light blink
    if (this.wet && c.isPlayer) m.userData.rainLight.emissiveIntensity = Math.floor(this.time * 4) % 2 ? 3 : 0.4;
  }

  effects(dt, ev) {
    const P = this.player, ps = P.state, cam = this.camera.position;
    const fx = Math.sin(ps.heading), fz = Math.cos(ps.heading), lx = Math.cos(ps.heading), lz = -Math.sin(ps.heading);
    // tyre smoke from rear wheels
    if (ps.slip > 0.2 && ps.speed > 3) {
      for (const sd of [-1, 1]) {
        const x = ps.x - fx * 1.85 + lx * 0.78 * sd, z = ps.z - fz * 1.85 + lz * 0.78 * sd;
        this.particles.tyreSmoke(x, ps.y, z, ps.vx, ps.vz, Math.min(1, ps.slip * 1.5), this.wet);
      }
    }
    if ((ps.surface === 'grass' || ps.surface === 'gravel') && ps.speed > 4) {
      const col = ps.surface === 'grass' ? new THREE.Color(0.35, 0.3, 0.2) : new THREE.Color(this.env.gravel);
      this.particles.dirt(ps.x - fx * 1.9, ps.y, ps.z - fz * 1.9, ps.vx, ps.vz, col);
    }
    if (ev.wallHit > 1.5) {
      audio.impact(ev.wallHit);
      this.rig.addShake(Math.min(1.4, ev.wallHit * 0.06));
      this.particles.sparksBurst(ps.x, ps.y + 0.3, ps.z, ps.vx, ps.vz, Math.min(60, ev.wallHit * 3));
    }
    if (ev.wallScrape > 5 && Math.random() < 0.5) this.particles.sparksBurst(ps.x, ps.y + 0.3, ps.z, ps.vx, ps.vz, 3);
    // all cars: plank sparks at speed & rain spray
    for (const c of this.cars) {
      const s = c.state;
      const dx = s.x - cam.x, dz = s.z - cam.z;
      if (dx * dx + dz * dz > 200 * 200) continue;
      const sp = s.speed;
      const h = s.heading, cfx = Math.sin(h), cfz = Math.cos(h);
      // occasional bursts of plank sparks at high speed (more over kerbs)
      if (sp > 70) {
        c.sparkTimer = (c.sparkTimer ?? Math.random() * 3) - dt;
        if (c.sparkTimer < 0) { c.sparkBurst = 0.25 + Math.random() * 0.35; c.sparkTimer = 2 + Math.random() * 5; }
        if (c.isPlayer && s.surface === 'kerb' && Math.random() < 0.15) c.sparkBurst = Math.max(c.sparkBurst || 0, 0.15);
        if (c.sparkBurst > 0) { c.sparkBurst -= dt; this.particles.plankSparks(s.x - cfx * 1.2, s.y, s.z - cfz * 1.2, s.vx, s.vz); }
      }
      if (this.wet && sp > 12) this.particles.spray(s.x - cfx * 2.4, s.y, s.z - cfz * 2.4, s.vx, s.vz, sp);
    }
  }

  audioUpdate() {
    const P = this.player, ps = P.state;
    audio.updateEngine(this.engine, ps.rpm, this.phase === 'countdown' ? ps.throttle : Math.max(0.15, ps.throttle), 1, 0, 1);
    const onKerb = ps.surface === 'kerb' && ps.speed > 5;
    audio.updateLoops(ps.speed, ps.slip, onKerb, ps.surface === 'grass' || ps.surface === 'gravel');
    // nearest AI engines
    const cam = this.camera;
    const near = this.cars.filter((c) => !c.isPlayer).map((c) => ({ c, d: Math.hypot(c.state.x - cam.position.x, c.state.z - cam.position.z) })).sort((a, b) => a.d - b.d);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    for (let k = 0; k < this.aiEngines.length; k++) {
      const e = this.aiEngines[k], n = near[k];
      if (!e) continue;
      if (!n) { audio.updateEngine(e, 4000, 0, 0); continue; }
      const s = n.c.state;
      const vol = Math.max(0, 1 - n.d / 140) ** 2 * 0.9;
      const dx = s.x - cam.position.x, dz = s.z - cam.position.z;
      const panV = (dx * right.x + dz * right.z) / Math.max(n.d, 1);
      // doppler
      const rvx = s.vx - ps.vx, rvz = s.vz - ps.vz;
      const radial = (rvx * dx + rvz * dz) / Math.max(n.d, 1);
      const dop = Math.max(0.7, Math.min(1.3, 343 / (343 + radial)));
      audio.updateEngine(e, s.rpm, s.throttle ?? 0.8, vol, panV, dop);
    }
  }

  results() {
    const leader = this.order[0];
    return {
      mode: this.mode,
      track: this.def,
      bestLap: this.sessionBest.lap,
      bestHolder: this.sessionBest.holder,
      rows: this.order.map((c, i) => {
        let time;
        if (this.mode !== 'race') time = c.bestLap;
        else if (c === leader && c.finished) time = c.finishTime;
        else if (c.finished) time = c.finishTime;
        else {
          const remaining = this.totalLaps * this.track.length - (c.progress - this.track.startS);
          time = this.raceTime + remaining / Math.max(30, this.track.vRef.reduce((a, b) => a + b, 0) / this.track.N * (c.state.pace || 0.9));
        }
        return { pos: i + 1, name: c.name, code: c.code, team: c.team, isPlayer: c.isPlayer, best: c.bestLap, time, finished: c.finished, penalty: c.penalty, lapsDown: Math.max(0, Math.floor((leader.progress - c.progress) / this.track.length)) };
      }),
      player: this.player,
    };
  }

  dispose() {
    audio.stopAllEngines();
    audio.stopLoops();
    this.world.dispose();
    this.particles.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); });
    });
    this.hud.root.innerHTML = '';
  }
}
