// Persistent settings + keybind definitions
const STORAGE_KEY = 'apexgp.settings.v1';

export const ACTIONS = [
  { id: 'throttle',   label: 'Accelerate',        group: 'Driving' },
  { id: 'brake',      label: 'Brake / Reverse',   group: 'Driving' },
  { id: 'left',       label: 'Steer Left',        group: 'Driving' },
  { id: 'right',      label: 'Steer Right',       group: 'Driving' },
  { id: 'handbrake',  label: 'Handbrake',         group: 'Driving' },
  { id: 'shiftUp',    label: 'Shift Up',          group: 'Car' },
  { id: 'shiftDown',  label: 'Shift Down',        group: 'Car' },
  { id: 'drs',        label: 'DRS',               group: 'Car' },
  { id: 'ers',        label: 'ERS Overtake Boost',group: 'Car' },
  { id: 'camera',     label: 'Change Camera',     group: 'View' },
  { id: 'lookBack',   label: 'Look Back',         group: 'View' },
  { id: 'toggleHud',  label: 'Toggle HUD',        group: 'View' },
  { id: 'reset',      label: 'Reset Car to Track',group: 'Misc' },
  { id: 'pause',      label: 'Pause',             group: 'Misc' },
];

export const DEFAULT_BINDS = {
  throttle:  ['KeyW', 'ArrowUp'],
  brake:     ['KeyS', 'ArrowDown'],
  left:      ['KeyA', 'ArrowLeft'],
  right:     ['KeyD', 'ArrowRight'],
  handbrake: ['Space', null],
  shiftUp:   ['KeyE', 'ShiftRight'],
  shiftDown: ['KeyQ', 'ControlRight'],
  drs:       ['KeyF', null],
  ers:       ['ShiftLeft', null],
  camera:    ['KeyC', null],
  lookBack:  ['KeyB', null],
  toggleHud: ['KeyH', null],
  reset:     ['KeyR', null],
  pause:     ['Escape', 'KeyP'],
};

export const QUALITY_PRESETS = {
  low:    { resolutionScale: 0.75, shadows: false, shadowRes: 1024, bloom: false, antialias: 'fxaa', particles: 'low',  scenery: 0.4, drawDistance: 900 },
  medium: { resolutionScale: 1.0,  shadows: true,  shadowRes: 1024, bloom: true,  antialias: 'fxaa', particles: 'medium', scenery: 0.7, drawDistance: 1400 },
  high:   { resolutionScale: 1.0,  shadows: true,  shadowRes: 2048, bloom: true,  antialias: 'msaa', particles: 'high', scenery: 1.0, drawDistance: 2000 },
  ultra:  { resolutionScale: 1.25, shadows: true,  shadowRes: 4096, bloom: true,  antialias: 'msaa', particles: 'high', scenery: 1.3, drawDistance: 2800 },
};

export const DEFAULTS = {
  graphics: {
    preset: 'high',
    ...QUALITY_PRESETS.high,
    fov: 70,
    cameraShake: true,
    showFps: false,
    speedFov: true,
  },
  audio: { master: 0.8, engine: 0.8, effects: 0.8, ui: 0.6, music: 0.5 },
  controls: {
    binds: structuredClone(DEFAULT_BINDS),
    steerSensitivity: 1.0,
    steerSpeed: 1.0,
    gamepad: true,
  },
  gameplay: {
    units: 'kmh',
    tractionControl: true,
    abs: true,
    steeringAssist: true,
    autoGears: true,
    racingLine: 'braking', // off | braking | full
    difficulty: 'medium',
    defaultCamera: 'chase',
    showMinimap: true,
    showLeaderboard: true,
    trackLimits: true,
  },
};

function deepMerge(target, src) {
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
      deepMerge(target[k], v);
    } else if (v !== undefined) {
      target[k] = Array.isArray(v) ? v.slice() : v;
    }
  }
  return target;
}

class Settings {
  constructor() {
    this.data = structuredClone(DEFAULTS);
    this.listeners = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved) deepMerge(this.data, saved);
    } catch (e) { /* ignore corrupt storage */ }
    // make sure new actions get defaults
    for (const a of ACTIONS) if (!this.data.controls.binds[a.id]) this.data.controls.binds[a.id] = DEFAULT_BINDS[a.id].slice();
  }
  get graphics() { return this.data.graphics; }
  get audio() { return this.data.audio; }
  get controls() { return this.data.controls; }
  get gameplay() { return this.data.gameplay; }

  set(section, key, value) {
    this.data[section][key] = value;
    if (section === 'graphics' && key in QUALITY_PRESETS.high) this.data.graphics.preset = 'custom';
    this.save();
    this.emit(section, key);
  }
  applyPreset(name) {
    const p = QUALITY_PRESETS[name];
    if (!p) return;
    Object.assign(this.data.graphics, p, { preset: name });
    this.save();
    this.emit('graphics', 'preset');
  }
  setBind(action, slot, code) {
    // remove the code from any other action so keys are unique
    if (code) {
      for (const id of Object.keys(this.data.controls.binds)) {
        const b = this.data.controls.binds[id];
        for (let i = 0; i < b.length; i++) if (b[i] === code) b[i] = null;
      }
    }
    this.data.controls.binds[action][slot] = code;
    this.save();
    this.emit('controls', 'binds');
  }
  resetSection(section) {
    this.data[section] = structuredClone(DEFAULTS[section]);
    this.save();
    this.emit(section, '*');
  }
  save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data)); } catch (e) { /* storage unavailable */ }
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(section, key) { for (const fn of this.listeners) fn(section, key); }
}

export const settings = new Settings();

export function keyLabel(code) {
  if (!code) return '—';
  const map = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'SPACE',
    ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
    AltLeft: 'L-ALT', AltRight: 'R-ALT', Escape: 'ESC', Enter: 'ENTER', Backspace: 'BACKSPACE',
    Tab: 'TAB', CapsLock: 'CAPS', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[',
    BracketRight: ']', Semicolon: ';', Quote: "'", Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
    MetaLeft: 'L-META', MetaRight: 'R-META',
  };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'NUM ' + code.slice(6);
  return code.toUpperCase();
}
