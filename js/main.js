import * as THREE from 'three';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from '../vendor/three/addons/postprocessing/FXAAPass.js';
import { settings } from './settings.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { MenuScene } from './menuScene.js';
import { RaceSession } from './race.js';
import { UI, saveBestLap } from './ui.js';
import { TRACKS } from './data.js';

class App {
  constructor() {
    const canvas = document.getElementById('game');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.menuScene = new MenuScene(this.renderer);
    this.session = null;
    this.state = 'menu';
    this.ui = new UI(this);
    this.lastT = performance.now();
    this.fpsAcc = 0; this.fpsFrames = 0;

    this.setupComposer();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    settings.on((sec, key) => {
      if (sec === 'graphics' && this.session && key === 'drawDistance' && this.session.scene.fog) {
        this.session.scene.fog.far = settings.graphics.drawDistance * (this.session.wet ? 0.55 : 1) * (this.session.env.mountains ? 2.2 : 1);
        this.session.particles.setFog(this.session.scene.fog);
      }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'race' && !this.session.paused) this.pause(); });

    this.ui.show('splash');
    document.getElementById('boot').classList.add('done');
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setupComposer() {
    const g = settings.graphics;
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); }
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: g.antialias === 'msaa' ? 4 : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.menuScene.scene, this.menuScene.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.5, 1.6);
    this.bloom.enabled = g.bloom;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fxaa = new FXAAPass();
    this.fxaa.enabled = g.antialias === 'fxaa';
    this.composer.addPass(this.fxaa);
    this.resize();
  }

  applyGraphics() {
    const g = settings.graphics;
    const wantSamples = g.antialias === 'msaa' ? 4 : 0;
    if (this.composer.renderTarget1.samples !== wantSamples) this.setupComposer();
    this.bloom.enabled = g.bloom;
    this.fxaa.enabled = g.antialias === 'fxaa';
    if (this.session) {
      const sun = this.session.world.sun;
      const wantShadow = !!g.shadows;
      if (sun.castShadow !== wantShadow || sun.shadow.mapSize.x !== g.shadowRes) {
        sun.castShadow = wantShadow;
        sun.shadow.mapSize.set(g.shadowRes, g.shadowRes);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        this.session.scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
      }
    }
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2) * settings.graphics.resolutionScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    this.menuScene.resize(w, h);
    if (this.session) {
      this.session.camera.aspect = w / h;
      this.session.camera.updateProjectionMatrix();
      this.session.particles.setSize(h * pr, this.session.camera.fov);
    }
  }

  async startSession(cfg) {
    audio.init();
    audio.stopMusic();
    const def = TRACKS.find((t) => t.id === cfg.trackId);
    this.state = 'loading';
    this.ui.show('loading', def, cfg);
    if (this.session) { this.session.dispose(); this.session = null; }
    await new Promise((r) => setTimeout(r, 60));
    const s = new RaceSession(this, cfg);
    try {
      await s.load((p, msg) => this.ui.loadingProgress(p, msg));
    } catch (err) {
      console.error(err);
      this.ui.loadingProgress(1, 'Error: ' + err.message);
      return;
    }
    this.session = s;
    s.onFinish = (res) => this.finish(res);
    s.onLap = (lapTime) => saveBestLap(def.id, lapTime);
    this.renderPass.scene = s.scene;
    this.renderPass.camera = s.camera;
    // bloom threshold relative to exposure so only real light sources glow
    this.bloom.threshold = 2.4 / this.renderer.toneMappingExposure;
    this.bloom.strength = s.cond.time === 'night' ? 0.55 : 0.3;
    this.resize();
    this.state = 'race';
    this.ui.hide();
  }

  pause() {
    if (!this.session || this.state !== 'race') return;
    this.session.paused = true;
    this.state = 'paused';
    audio.stopAllEngines(); audio.stopLoops();
    this.ui.show('pause');
  }
  resume() {
    if (!this.session) return;
    this.session.paused = false;
    this.state = 'race';
    this.session.engine = audio.createEngine(true);
    this.session.aiEngines = [audio.createEngine(false), audio.createEngine(false)];
    audio.createLoops();
    this.ui.hide();
    input.endFrame();
    this.lastT = performance.now();
  }
  restart() {
    if (!this.session) return;
    this.state = 'race';
    this.ui.hide();
    this.session.restart();
    input.endFrame();
    this.lastT = performance.now();
  }
  finish(res) {
    const p = res.player;
    if (p.bestLap) res.newRecord = saveBestLap(res.track.id, p.bestLap) ? p.bestLap : null;
    this.state = 'results';
    this.session.hud.setVisible(false);
    this.ui.show('results', res);
  }
  endPracticeSession() {
    if (!this.session) return;
    this.session.paused = true;
    this.finish(this.session.results());
  }
  quitToMenu() {
    if (this.session) { this.session.dispose(); this.session = null; }
    this.renderPass.scene = this.menuScene.scene;
    this.renderPass.camera = this.menuScene.camera;
    this.renderer.toneMappingExposure = 1.0;
    this.bloom.threshold = 1.6; this.bloom.strength = 0.4;
    this.state = 'menu';
    audio.startMusic();
    this.ui.show('main');
  }

  frame() {
    const now = performance.now();
    const dt = Math.min((now - this.lastT) / 1000, 0.1);
    this.lastT = now;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.state === 'race' || this.state === 'results') {
      if (this.state === 'race' && input.wasPressed('pause')) this.pause();
      else if (this.session) this.session.update(dt);
      if (this.fpsAcc > 0.5 && this.session) { this.session.hud.fps(Math.round(this.fpsFrames / this.fpsAcc)); this.fpsAcc = 0; this.fpsFrames = 0; }
    } else if (this.state === 'menu') {
      this.menuScene.update(dt);
      if (this.renderer.toneMappingExposure !== 1.0) this.renderer.toneMappingExposure = 1.0;
    } else if (this.state === 'paused' && this.session) {
      // keep the paused frame; slowly orbit nothing
    }
    if (this.state !== 'loading') this.composer.render(dt);
    input.endFrame();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.app = new App();
  } catch (e) {
    console.error(e);
    const b = document.getElementById('boot');
    b.innerHTML = '<div class="boot-err">Unable to start WebGL.<br><small>' + e.message + '</small></div>';
  }
});
