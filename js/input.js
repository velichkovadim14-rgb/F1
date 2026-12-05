import { settings } from './settings.js';

// Keyboard + gamepad input mapped through rebindable actions.
class Input {
  constructor() {
    this.down = new Set();
    this.pressedQueue = new Set();
    this.captureCallback = null;
    this.gp = { throttle: 0, brake: 0, steer: 0, buttons: [] };
    this.prevGpButtons = [];

    window.addEventListener('keydown', (e) => {
      if (this.captureCallback) {
        e.preventDefault();
        e.stopPropagation();
        const cb = this.captureCallback;
        this.captureCallback = null;
        cb(e.code);
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && !(e.target instanceof HTMLInputElement)) e.preventDefault();
      if (!e.repeat) this.pressedQueue.add(e.code);
      this.down.add(e.code);
    }, true);
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  // Capture the next key press (for rebinding). Escape cancels.
  capture(cb) { this.captureCallback = cb; }
  cancelCapture() { this.captureCallback = null; }

  binds(action) { return settings.controls.binds[action] || []; }
  isDown(action) {
    for (const c of this.binds(action)) if (c && this.down.has(c)) return true;
    return this.gpAction(action, false);
  }
  wasPressed(action) {
    for (const c of this.binds(action)) if (c && this.pressedQueue.has(c)) return true;
    return this.gpAction(action, true);
  }
  wasCodePressed(code) { return this.pressedQueue.has(code); }

  gpAction(action, edge) {
    if (!settings.controls.gamepad) return false;
    // Standard gamepad mapping
    const map = { shiftUp: 5, shiftDown: 4, drs: 3, ers: 1, camera: 2, lookBack: 10, reset: 8, pause: 9, handbrake: 0 };
    const idx = map[action];
    if (idx === undefined) return false;
    const b = this.gp.buttons[idx];
    if (!edge) return !!b;
    return !!b && !this.prevGpButtons[idx];
  }

  pollGamepad() {
    this.prevGpButtons = this.gp.buttons.slice();
    this.gp.throttle = 0; this.gp.brake = 0; this.gp.steer = 0; this.gp.buttons = [];
    if (!settings.controls.gamepad || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    for (const p of pads) {
      if (!p) continue;
      const dz = (v) => Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92;
      this.gp.steer = -dz(p.axes[0] || 0);
      this.gp.throttle = p.buttons[7] ? p.buttons[7].value : 0;
      this.gp.brake = p.buttons[6] ? p.buttons[6].value : 0;
      this.gp.buttons = p.buttons.map((b) => b.pressed);
      break;
    }
  }

  // Must be called once per frame after the game consumed presses
  endFrame() { this.pressedQueue.clear(); }
}

export const input = new Input();
