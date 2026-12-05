import { settings } from './settings.js';

// Fully synthesised audio with the Web Audio API.
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.engines = [];
    this.musicOn = false;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.master.connect(this.comp); this.comp.connect(c.destination);
    this.busEngine = c.createGain(); this.busEngine.connect(this.master);
    this.busFx = c.createGain(); this.busFx.connect(this.master);
    this.busUi = c.createGain(); this.busUi.connect(this.master);
    this.busMusic = c.createGain(); this.busMusic.connect(this.master);
    // shared noise buffer
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    settings.on((sec) => { if (sec === 'audio') this.applyVolumes(); });
  }

  applyVolumes() {
    if (!this.ctx) return;
    const a = settings.audio, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(a.master, t, 0.05);
    this.busEngine.gain.setTargetAtTime(a.engine, t, 0.05);
    this.busFx.gain.setTargetAtTime(a.effects, t, 0.05);
    this.busUi.gain.setTargetAtTime(a.ui, t, 0.05);
    this.busMusic.gain.setTargetAtTime(a.music * 0.5, t, 0.05);
  }

  noiseSource() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf; s.loop = true;
    s.loopStart = Math.random(); 
    return s;
  }

  // A synthesised V6 turbo-hybrid engine voice
  createEngine(isPlayer = true) {
    if (!this.ctx) return null;
    const c = this.ctx;
    const out = c.createGain(); out.gain.value = 0;
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.6); }
    shaper.curve = curve;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.2;
    const peak = c.createBiquadFilter(); peak.type = 'peaking'; peak.frequency.value = 1800; peak.gain.value = 5; peak.Q.value = 1.4;
    const mix = c.createGain(); mix.gain.value = 0.35;
    const oscs = [
      { type: 'sawtooth', mul: 1, g: 0.5 },
      { type: 'square', mul: 0.5, g: 0.35 },
      { type: 'sawtooth', mul: 2, g: 0.22 },
      { type: 'triangle', mul: 3, g: 0.12 },
    ].map((o) => {
      const osc = c.createOscillator(); osc.type = o.type;
      const g = c.createGain(); g.gain.value = o.g;
      osc.connect(g); g.connect(mix); osc.start();
      return { osc, mul: o.mul, g };
    });
    // AM "roughness" from a low oscillator
    const am = c.createOscillator(); am.type = 'sine'; am.frequency.value = 40;
    const amG = c.createGain(); amG.gain.value = 0.12;
    am.connect(amG); amG.connect(mix.gain); am.start();
    // turbo whistle
    const turbo = c.createOscillator(); turbo.type = 'sine';
    const turboG = c.createGain(); turboG.gain.value = 0;
    turbo.connect(turboG); turboG.connect(out); turbo.start();
    // intake noise
    const noise = this.noiseSource();
    const nbp = c.createBiquadFilter(); nbp.type = 'bandpass'; nbp.Q.value = 0.8;
    const nG = c.createGain(); nG.gain.value = 0.05;
    noise.connect(nbp); nbp.connect(nG); nG.connect(mix); noise.start();

    mix.connect(shaper); shaper.connect(peak); peak.connect(lp); lp.connect(out);
    if (pan) { out.connect(pan); pan.connect(this.busEngine); } else out.connect(this.busEngine);
    const e = { out, pan, lp, oscs, am, turbo, turboG, nbp, isPlayer, alive: true, nodes: [am, turbo, noise, ...oscs.map((o) => o.osc)] };
    this.engines.push(e);
    return e;
  }

  updateEngine(e, rpm, throttle, volume = 1, panV = 0, doppler = 1) {
    if (!e || !this.ctx) return;
    const t = this.ctx.currentTime;
    const f = (rpm / 60) * 3 * 0.5 * doppler; // V6 firing frequency (halved for a meatier tone)
    for (const o of e.oscs) o.osc.frequency.setTargetAtTime(f * o.mul, t, 0.015);
    e.am.frequency.setTargetAtTime(f * 0.25, t, 0.03);
    e.lp.frequency.setTargetAtTime(600 + throttle * 3800 + rpm * 0.25, t, 0.03);
    e.nbp.frequency.setTargetAtTime(f * 4, t, 0.03);
    e.turbo.frequency.setTargetAtTime(2500 + rpm * 0.5, t, 0.05);
    e.turboG.gain.setTargetAtTime(0.012 * throttle * volume, t, 0.05);
    e.out.gain.setTargetAtTime((0.18 + throttle * 0.22) * volume, t, 0.03);
    if (e.pan) e.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, panV)), t, 0.05);
  }

  stopEngine(e) {
    if (!e) return;
    try { e.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); } catch (err) { /* noop */ }
    setTimeout(() => { e.nodes.forEach((n) => { try { n.stop(); } catch (err) { /* noop */ } }); try { e.out.disconnect(); } catch (err) { /* noop */ } }, 300);
    this.engines = this.engines.filter((x) => x !== e);
  }
  stopAllEngines() { for (const e of this.engines.slice()) this.stopEngine(e); }

  // Continuous effects (wind, tyre squeal, rumble)
  createLoops() {
    if (!this.ctx) return null;
    const c = this.ctx;
    const mk = (type, freq, q) => {
      const n = this.noiseSource();
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      n.connect(f); f.connect(g); g.connect(this.busFx); n.start();
      return { n, f, g };
    };
    const wind = mk('lowpass', 800, 0.5);
    const squeal = mk('bandpass', 1400, 8);
    const rumble = mk('lowpass', 120, 2);
    const gravel = mk('bandpass', 2500, 0.6);
    // kerb rumble modulation
    const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 30;
    const lfoG = c.createGain(); lfoG.gain.value = 0;
    lfo.connect(lfoG); lfoG.connect(rumble.g.gain); lfo.start();
    this.loops = { wind, squeal, rumble, gravel, lfo, lfoG };
    return this.loops;
  }

  updateLoops(speed, slip, onKerb, offroad) {
    if (!this.loops) return;
    const t = this.ctx.currentTime, L = this.loops;
    L.wind.g.gain.setTargetAtTime(Math.min(0.5, (speed / 90) ** 2 * 0.35), t, 0.1);
    L.wind.f.frequency.setTargetAtTime(400 + speed * 15, t, 0.1);
    L.squeal.g.gain.setTargetAtTime(Math.min(0.25, slip * 0.3), t, 0.05);
    L.squeal.f.frequency.setTargetAtTime(1100 + slip * 700, t, 0.05);
    L.rumble.g.gain.setTargetAtTime(onKerb ? 0.5 : 0, t, 0.03);
    L.lfo.frequency.setTargetAtTime(8 + speed * 0.6, t, 0.05);
    L.lfoG.gain.setTargetAtTime(onKerb ? 0.4 : 0, t, 0.03);
    L.gravel.g.gain.setTargetAtTime(offroad ? Math.min(0.35, speed / 60) : 0, t, 0.05);
  }

  stopLoops() {
    if (!this.loops) return;
    const L = this.loops;
    for (const k of ['wind', 'squeal', 'rumble', 'gravel']) { try { L[k].n.stop(); L[k].g.disconnect(); } catch (e) { /* noop */ } }
    try { L.lfo.stop(); } catch (e) { /* noop */ }
    this.loops = null;
  }

  // One-shots
  beep(freq = 880, dur = 0.25, vol = 0.3, bus = 'fx') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(bus === 'ui' ? this.busUi : this.busFx); o.start(t); o.stop(t + dur + 0.05);
  }
  impact(strength) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const n = this.noiseSource();
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400 + strength * 40;
    const g = c.createGain(); const v = Math.min(1, 0.2 + strength * 0.04);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    n.connect(f); f.connect(g); g.connect(this.busFx); n.start(t); n.stop(t + 0.4);
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.3);
    const og = c.createGain(); og.gain.setValueAtTime(v * 0.8, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(og); og.connect(this.busFx); o.start(t); o.stop(t + 0.35);
  }
  shift() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const n = this.noiseSource();
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 2;
    const g = c.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    n.connect(f); f.connect(g); g.connect(this.busFx); n.start(t); n.stop(t + 0.1);
  }
  uiHover() { this.beep(1400, 0.05, 0.06, 'ui'); }
  uiClick() { this.beep(700, 0.08, 0.15, 'ui'); this.beep(1050, 0.12, 0.08, 'ui'); }
  uiBack() { this.beep(500, 0.1, 0.12, 'ui'); }

  // Simple generative menu music: pad + arpeggio + kick
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const c = this.ctx;
    const prog = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]];
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const bpm = 112, beat = 60 / bpm;
    let next = c.currentTime + 0.1, step = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.connect(this.busMusic);
    const delay = c.createDelay(); delay.delayTime.value = beat * 0.75;
    const fb = c.createGain(); fb.gain.value = 0.35;
    delay.connect(fb); fb.connect(delay); delay.connect(lp);
    const schedule = () => {
      if (!this.musicOn) return;
      while (next < c.currentTime + 0.3) {
        const bar = Math.floor(step / 16) % 4, chord = prog[bar];
        const s16 = step % 16;
        // arpeggio
        const note = chord[(s16 * 3) % 4] + (s16 % 8 >= 4 ? 12 : 0);
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(note + 12);
        const g = c.createGain(); g.gain.setValueAtTime(0.0, next); g.gain.linearRampToValueAtTime(0.05, next + 0.01); g.gain.exponentialRampToValueAtTime(0.001, next + beat * 0.45);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800 + Math.sin(step * 0.05) * 1200;
        o.connect(f); f.connect(g); g.connect(lp); g.connect(delay); o.start(next); o.stop(next + beat * 0.5);
        // pad at bar start
        if (s16 === 0) {
          for (const m of chord) {
            const po = c.createOscillator(); po.type = 'triangle'; po.frequency.value = mtof(m);
            const po2 = c.createOscillator(); po2.type = 'sawtooth'; po2.frequency.value = mtof(m) * 1.004;
            const pg = c.createGain(); pg.gain.setValueAtTime(0, next); pg.gain.linearRampToValueAtTime(0.03, next + beat * 2); pg.gain.linearRampToValueAtTime(0.0001, next + beat * 4.1);
            const pf = c.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 900;
            po.connect(pf); po2.connect(pf); pf.connect(pg); pg.connect(lp);
            po.start(next); po2.start(next); po.stop(next + beat * 4.2); po2.stop(next + beat * 4.2);
          }
          // bass
          const bo = c.createOscillator(); bo.type = 'sine'; bo.frequency.value = mtof(chord[0] - 24);
          const bg = c.createGain(); bg.gain.setValueAtTime(0.18, next); bg.gain.linearRampToValueAtTime(0.0001, next + beat * 4);
          bo.connect(bg); bg.connect(lp); bo.start(next); bo.stop(next + beat * 4);
        }
        // kick on beats
        if (s16 % 4 === 0) {
          const ko = c.createOscillator(); ko.frequency.setValueAtTime(130, next); ko.frequency.exponentialRampToValueAtTime(40, next + 0.15);
          const kg = c.createGain(); kg.gain.setValueAtTime(0.25, next); kg.gain.exponentialRampToValueAtTime(0.001, next + 0.25);
          ko.connect(kg); kg.connect(lp); ko.start(next); ko.stop(next + 0.3);
        }
        // hat
        if (s16 % 2 === 1) {
          const n = this.noiseSource(); const hf = c.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 7000;
          const hg = c.createGain(); hg.gain.setValueAtTime(0.03, next); hg.gain.exponentialRampToValueAtTime(0.001, next + 0.05);
          n.connect(hf); hf.connect(hg); hg.connect(lp); n.start(next); n.stop(next + 0.06);
        }
        next += beat / 4; step++;
      }
      this.musicTimer = setTimeout(schedule, 100);
    };
    schedule();
  }
  stopMusic() { this.musicOn = false; clearTimeout(this.musicTimer); }
}

export const audio = new AudioEngine();
