import * as THREE from 'three';
import { TEAMS, TRACKS, ENVIRONMENTS, TIMES_OF_DAY, WEATHERS, DIFFICULTY, TIPS } from './data.js';
import { settings, ACTIONS, keyLabel, QUALITY_PRESETS } from './settings.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { fmtTime } from './hud.js';

const CFG_KEY = 'apexgp.lastcfg.v1';
const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

export function bestLapFor(trackId) { let v = NaN; try { v = parseFloat(localStorage.getItem('apexgp.best.' + trackId)); } catch (e) { /* storage unavailable */ } return isFinite(v) ? v : null; }
export function saveBestLap(trackId, t) { const b = bestLapFor(trackId); if (b == null || t < b) { try { localStorage.setItem('apexgp.best.' + trackId, String(t)); } catch (e) { /* storage unavailable */ } return true; } return false; }

// Track preview drawing
const trackPointCache = new Map();
function trackPoints(def) {
  if (trackPointCache.has(def.id)) return trackPointCache.get(def.id);
  const pts = def.points.map((p) => new THREE.Vector3(p[0] * def.scale, 0, p[1] * def.scale));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
  const sp = curve.getSpacedPoints(400);
  const len = curve.getLength();
  // count corners
  let corners = 0, inCorner = false;
  const hd = [];
  for (let i = 0; i < 400; i++) { const a = sp[i], b = sp[i + 1]; hd.push(Math.atan2(b.x - a.x, b.z - a.z)); }
  for (let i = 0; i < 400; i++) {
    let d = hd[(i + 2) % 400] - hd[(i - 2 + 400) % 400]; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    const k = Math.abs(d) / (4 * len / 400);
    if (k > 1 / 180 && !inCorner) { corners++; inCorner = true; } else if (k < 1 / 400) inCorner = false;
  }
  const r = { sp, len, corners };
  trackPointCache.set(def.id, r);
  return r;
}
export function drawTrackMap(canvas, def, { color = '#fff', glow = '#e10600', width = 6, start = true } = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const { sp } = trackPoints(def);
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of sp) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const pad = W * 0.1, sc = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxZ - minZ));
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const tf = (p) => [W / 2 - (p.x - cx) * sc, H / 2 - (p.z - cz) * sc];
  const path = () => { ctx.beginPath(); sp.forEach((p, i) => { const [x, y] = tf(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); };
  ctx.lineJoin = 'round';
  ctx.shadowColor = glow; ctx.shadowBlur = width * 3;
  path(); ctx.strokeStyle = glow; ctx.lineWidth = width * 1.8; ctx.globalAlpha = 0.5; ctx.stroke();
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  path(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  if (start) {
    const s = Math.round((def.startOffset / trackPoints(def).len) * 400) % 400;
    const [x, y] = tf(sp[s]);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, width * 1.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
}

export class UI {
  constructor(app) {
    this.app = app;
    this.root = $('#ui');
    this.screen = null;
    this.stack = [];
    const saved = (() => { try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (e) { return null; } })();
    this.cfg = Object.assign({ mode: 'race', trackId: TRACKS[0].id, teamId: TEAMS[0].id, laps: 3, opponents: 11, time: 'track', weather: 'clear', gridPos: 'middle' }, saved || {});
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.root.addEventListener('mouseover', (e) => {
      const t = e.target.closest('.nav');
      if (t && t !== this.lastHover) { this.lastHover = t; audio.uiHover(); this.focus(t, false); }
    });
  }

  saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(this.cfg)); } catch (e) { /* noop */ } }

  clear() { this.root.innerHTML = ''; this.root.className = ''; }

  show(name, ...args) {
    this.screen = name;
    this.clear();
    this.root.classList.add('screen-' + name);
    const fn = this['screen_' + name];
    if (fn) fn.apply(this, args);
    const first = this.root.querySelector('.nav.default') || this.root.querySelector('.nav');
    if (first) this.focus(first, false);
  }

  focus(el, sound = true) {
    this.root.querySelectorAll('.nav.focus').forEach((n) => n.classList.remove('focus'));
    if (!el) return;
    el.classList.add('focus');
    this.focused = el;
    if (sound) audio.uiHover();
    if (el.scrollIntoView && sound) el.scrollIntoView({ block: 'nearest' });
  }

  onKey(e) {
    if (!this.screen || this.screen === 'none' || this.screen === 'loading') return;
    if (this.capturing) return;
    const navs = [...this.root.querySelectorAll('.nav')].filter((n) => n.offsetParent !== null);
    let i = navs.indexOf(this.focused);
    const vmove = (d) => {
      const cur = this.focused;
      let j = i;
      for (let n = 0; n < navs.length; n++) {
        j = (j + d + navs.length) % navs.length;
        const c = navs[j];
        // skip siblings inside the same horizontal group
        if (cur && cur.dataset.horiz && c.dataset.horiz && c.parentElement === cur.parentElement) continue;
        if (c.dataset.horiz && d < 0) {
          // entering a horizontal group from below: land on its active/selected item
          const act = [...c.parentElement.children].find((x) => x.classList.contains('active') || x.classList.contains('selected'));
          if (act && navs.includes(act)) { this.focus(act); return; }
        }
        this.focus(c); return;
      }
    };
    if (e.code === 'ArrowDown') { e.preventDefault(); vmove(1); }
    else if (e.code === 'ArrowUp') { e.preventDefault(); vmove(-1); }
    else if ((e.code === 'KeyQ' || e.code === 'KeyE') && this.root.querySelector('.tabs')) {
      const tabs = [...this.root.querySelectorAll('.tabs .tab')];
      const a = tabs.findIndex((t) => t.classList.contains('active'));
      const nt = tabs[a + (e.code === 'KeyQ' ? -1 : 1)];
      if (nt) { e.preventDefault(); nt.click(); }
    }
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      const f = this.focused;
      if (f && f.dataset.cycle) { e.preventDefault(); f.querySelector(e.code === 'ArrowLeft' ? '.arr.l' : '.arr.r')?.click(); }
      else if (f && f.dataset.slider) { e.preventDefault(); const r = f.querySelector('input'); r.value = +r.value + (e.code === 'ArrowLeft' ? -1 : 1) * +r.step; r.dispatchEvent(new Event('input')); }
      else if (f && f.dataset.horiz) { e.preventDefault(); this.focus(navs[(i + (e.code === 'ArrowLeft' ? -1 : 1) + navs.length) % navs.length]); }
    }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { if (this.focused) { e.preventDefault(); this.focused.click(); } }
    else if (e.code === 'Escape' || e.code === 'Backspace') {
      if (this.screen === 'pause' && e.code === 'Escape') { e.preventDefault(); this.app.resume(); return; }
      const back = this.root.querySelector('[data-back]');
      if (back) { e.preventDefault(); back.click(); }
    }
  }

  // ---------- reusable widgets ----------
  button(label, onClick, { cls = '', sub = '', icon = '' } = {}) {
    const b = h('button', 'btn nav ' + cls, `${icon ? `<span class="ico">${icon}</span>` : ''}<span class="lbl">${label}</span>${sub ? `<span class="sub">${sub}</span>` : ''}`);
    b.addEventListener('click', () => { audio.uiClick(); onClick(); });
    return b;
  }
  backButton(onClick, label = 'BACK') {
    const b = h('button', 'btn-back nav', `<span class="key">ESC</span> ${label}`);
    b.dataset.back = '1';
    b.addEventListener('click', () => { audio.uiBack(); onClick(); });
    return b;
  }
  cycleRow(label, options, value, onChange, hint = '') {
    const row = h('div', 'row nav');
    row.dataset.cycle = '1';
    let idx = Math.max(0, options.findIndex((o) => o.v === value));
    row.innerHTML = `<div class="row-l"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</div><div class="row-r cycle"><button class="arr l">‹</button><span class="val"></span><button class="arr r">›</button><div class="dots"></div></div>`;
    const val = $('.val', row), dots = $('.dots', row);
    const render = () => {
      val.textContent = options[idx].l;
      dots.innerHTML = options.length <= 12 ? options.map((_, k) => `<i class="${k === idx ? 'on' : ''}"></i>`).join('') : '';
    };
    const set = (d) => { idx = (idx + d + options.length) % options.length; render(); audio.uiHover(); onChange(options[idx].v); };
    $('.arr.l', row).addEventListener('click', (e) => { e.stopPropagation(); set(-1); });
    $('.arr.r', row).addEventListener('click', (e) => { e.stopPropagation(); set(1); });
    row.addEventListener('click', () => set(1));
    render();
    return row;
  }
  toggleRow(label, value, onChange, hint = '') {
    return this.cycleRow(label, [{ v: false, l: 'OFF' }, { v: true, l: 'ON' }], value, onChange, hint);
  }
  sliderRow(label, min, max, step, value, fmt, onChange) {
    const row = h('div', 'row nav');
    row.dataset.slider = '1';
    row.innerHTML = `<div class="row-l"><span>${label}</span></div><div class="row-r slider"><input type="range" min="${min}" max="${max}" step="${step}" value="${value}"><span class="val"></span></div>`;
    const r = $('input', row), v = $('.val', row);
    const upd = () => { v.textContent = fmt(+r.value); r.style.setProperty('--p', ((r.value - min) / (max - min) * 100) + '%'); };
    r.addEventListener('input', () => { upd(); onChange(+r.value); });
    upd();
    return row;
  }
  header(title, sub = '') {
    return h('div', 'screen-header', `<div class="crumb">${sub}</div><h1>${title}</h1><div class="bar"></div>`);
  }

  // ---------- screens ----------
  screen_splash() {
    this.app.menuScene.setView('main');
    const w = h('div', 'splash');
    w.innerHTML = `
      <div class="logo big"><span class="l1">APEX</span><span class="l2">GRAND PRIX</span></div>
      <div class="splash-tag">THE PINNACLE OF OPEN-WHEEL RACING</div>
      <div class="press">CLICK OR PRESS ANY KEY</div>`;
    this.root.appendChild(w);
    const go = () => {
      window.removeEventListener('keydown', go, true); window.removeEventListener('pointerdown', go, true);
      audio.init(); audio.startMusic(); audio.uiClick();
      this.show('main');
    };
    window.addEventListener('keydown', go, true);
    window.addEventListener('pointerdown', go, true);
  }

  screen_main() {
    const app = this.app;
    app.menuScene.setView('main');
    app.menuScene.setTeam(TEAMS.find((t) => t.id === this.cfg.teamId) || TEAMS[0]);
    const team = TEAMS.find((t) => t.id === this.cfg.teamId) || TEAMS[0];
    const w = h('div', 'main-menu');
    w.innerHTML = `<div class="logo"><span class="l1">APEX</span><span class="l2">GRAND PRIX</span></div>`;
    const list = h('div', 'menu-list');
    const items = [
      ['QUICK RACE', 'Race wheel-to-wheel against AI rivals', () => { this.cfg.mode = 'race'; this.show('setup', 0); }],
      ['TIME TRIAL', 'Hunt for the perfect lap', () => { this.cfg.mode = 'timetrial'; this.show('setup', 0); }],
      ['FREE PRACTICE', 'Learn the circuits at your own pace', () => { this.cfg.mode = 'practice'; this.show('setup', 0); }],
      ['GARAGE', 'Explore the teams and their machines', () => this.show('garage')],
      ['SETTINGS', 'Graphics, audio, controls & gameplay', () => this.show('settings', 'graphics', 'main')],
      ['CREDITS', '', () => this.show('credits')],
    ];
    items.forEach(([l, s, fn], k) => {
      const b = this.button(l, fn, { sub: s, cls: 'menu-item' + (k === 0 ? ' default' : '') });
      b.style.animationDelay = (0.05 * k + 0.1) + 's';
      list.appendChild(b);
    });
    w.appendChild(list);
    const info = h('div', 'menu-team', `
      <div class="num" style="color:${team.secondary}">${team.number}</div>
      <div class="tn"><small>YOUR TEAM</small>${team.name.toUpperCase()}</div>`);
    w.appendChild(info);
    const foot = h('div', 'menu-foot', `<span><b>↑↓</b> NAVIGATE</span><span><b>ENTER</b> SELECT</span><span><b>ESC</b> BACK</span><span class="ver">v1.0</span>`);
    w.appendChild(foot);
    this.root.appendChild(w);
  }

  screen_setup(tab = 0) {
    const app = this.app, cfg = this.cfg;
    app.menuScene.setView('setup');
    const modeName = { race: 'QUICK RACE', timetrial: 'TIME TRIAL', practice: 'FREE PRACTICE' }[cfg.mode];
    const w = h('div', 'setup');
    w.appendChild(this.header(modeName, 'MAIN MENU  ›  ' + modeName));
    const tabs = h('div', 'tabs');
    tabs.appendChild(h('span', 'tab-hint', 'Q'));
    const tabNames = ['CIRCUIT', 'TEAM', cfg.mode === 'race' ? 'RACE SETTINGS' : 'CONDITIONS'];
    tabNames.forEach((t, i) => {
      const b = h('button', 'tab nav' + (i === tab ? ' active default' : ''), `<span class="n">${i + 1}</span>${t}`);
      b.dataset.horiz = '1';
      b.addEventListener('click', () => { audio.uiClick(); this.show('setup', i); });
      tabs.appendChild(b);
    });
    tabs.appendChild(h('span', 'tab-hint', 'E'));
    w.appendChild(tabs);
    const body = h('div', 'setup-body');
    w.appendChild(body);

    if (tab === 0) {
      const grid = h('div', 'track-grid');
      const detail = h('div', 'track-detail');
      const renderDetail = () => {
        const def = TRACKS.find((t) => t.id === cfg.trackId);
        const tp = trackPoints(def);
        const env = ENVIRONMENTS[def.env];
        const best = bestLapFor(def.id);
        detail.innerHTML = `
          <canvas width="760" height="560"></canvas>
          <div class="td-info">
            <div class="td-country">${def.country.toUpperCase()}</div>
            <div class="td-name">${def.name}</div>
            <p>${def.desc}</p>
            <div class="stats">
              <div><small>LENGTH</small><b>${(tp.len / 1000).toFixed(3)}</b> km</div>
              <div><small>CORNERS</small><b>${tp.corners}</b></div>
              <div><small>SETTING</small><b>${env.name}</b></div>
              <div><small>TYPE</small><b>${def.street ? 'Street' : 'Permanent'}</b></div>
              <div><small>YOUR BEST</small><b>${best ? fmtTime(best) : '—'}</b></div>
            </div>
          </div>`;
        drawTrackMap($('canvas', detail), def, { width: 7 });
      };
      TRACKS.forEach((def) => {
        const card = h('div', 'track-card nav' + (def.id === cfg.trackId ? ' selected default' : ''));
        card.innerHTML = `<canvas width="240" height="160"></canvas><div class="tc-name">${def.name}</div><div class="tc-sub">${ENVIRONMENTS[def.env].name}</div>`;
        drawTrackMap($('canvas', card), def, { width: 4, start: false, glow: def.id === cfg.trackId ? '#e10600' : '#555' });
        card.addEventListener('click', () => {
          audio.uiClick();
          cfg.trackId = def.id; this.saveCfg();
          grid.querySelectorAll('.track-card').forEach((c) => c.classList.remove('selected'));
          card.classList.add('selected');
          TRACKS.forEach((d, k) => drawTrackMap($('canvas', grid.children[k]), d, { width: 4, start: false, glow: d.id === cfg.trackId ? '#e10600' : '#555' }));
          renderDetail();
        });
        grid.appendChild(card);
      });
      body.appendChild(grid);
      body.appendChild(detail);
      renderDetail();
    } else if (tab === 1) {
      const list = h('div', 'team-list');
      const detail = h('div', 'team-detail');
      const renderDetail = () => {
        const t = TEAMS.find((x) => x.id === cfg.teamId);
        app.menuScene.setTeam(t);
        const bar = (n, v) => `<div class="stat"><span>${n}</span><div class="sbar"><i style="width:${Math.round((v - 0.85) / 0.15 * 100)}%;background:${t.secondary}"></i></div><b>${Math.round(v * 100)}</b></div>`;
        detail.innerHTML = `
          <div class="td-num" style="-webkit-text-stroke:2px ${t.secondary}">${t.number}</div>
          <div class="td-name">${t.name}</div>
          <div class="td-drv">Teammate: ${t.drivers[1]}</div>
          <p>${t.desc}</p>
          ${bar('POWER', t.stats.power)}${bar('AERO', t.stats.aero)}${bar('HANDLING', t.stats.handling)}${bar('BRAKING', t.stats.braking)}`;
      };
      TEAMS.forEach((t) => {
        const c = h('div', 'team-card nav' + (t.id === cfg.teamId ? ' selected default' : ''));
        c.innerHTML = `<span class="sw" style="background:linear-gradient(135deg, ${t.primary} 60%, ${t.secondary} 60%)"></span><span class="nm">${t.name}</span><span class="no">#${t.number}</span>`;
        c.addEventListener('click', () => {
          audio.uiClick();
          cfg.teamId = t.id; this.saveCfg();
          list.querySelectorAll('.team-card').forEach((x) => x.classList.remove('selected'));
          c.classList.add('selected');
          renderDetail();
        });
        list.appendChild(c);
      });
      body.appendChild(list);
      body.appendChild(detail);
      renderDetail();
    } else {
      const panel = h('div', 'options-panel');
      const def = TRACKS.find((t) => t.id === cfg.trackId);
      if (cfg.mode === 'race') {
        panel.appendChild(this.cycleRow('LAPS', [1, 2, 3, 5, 8, 10, 15, 20, 30].map((v) => ({ v, l: v + (v === 1 ? ' LAP' : ' LAPS') })), cfg.laps, (v) => { cfg.laps = v; this.saveCfg(); }));
        panel.appendChild(this.cycleRow('OPPONENTS', [0, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19].map((v) => ({ v, l: String(v) })), cfg.opponents, (v) => { cfg.opponents = v; this.saveCfg(); }));
        panel.appendChild(this.cycleRow('AI DIFFICULTY', Object.entries(DIFFICULTY).map(([v, d]) => ({ v, l: d.label.toUpperCase() })), settings.gameplay.difficulty, (v) => settings.set('gameplay', 'difficulty', v)));
        panel.appendChild(this.cycleRow('STARTING POSITION', [{ v: 'pole', l: 'POLE' }, { v: 'middle', l: 'MIDFIELD' }, { v: 'back', l: 'BACK OF GRID' }, { v: 'random', l: 'RANDOM' }], cfg.gridPos, (v) => { cfg.gridPos = v; this.saveCfg(); }));
      }
      panel.appendChild(this.cycleRow('TIME OF DAY', [{ v: 'track', l: 'TRACK DEFAULT (' + TIMES_OF_DAY[def.time].toUpperCase() + ')' }, ...Object.entries(TIMES_OF_DAY).map(([v, l]) => ({ v, l: l.toUpperCase() }))], cfg.time, (v) => { cfg.time = v; this.saveCfg(); }));
      panel.appendChild(this.cycleRow('WEATHER', Object.entries(WEATHERS).map(([v, l]) => ({ v, l: l.toUpperCase() })), cfg.weather, (v) => { cfg.weather = v; this.saveCfg(); }));
      panel.appendChild(this.cycleRow('RACING LINE', [{ v: 'off', l: 'OFF' }, { v: 'braking', l: 'ON' }], settings.gameplay.racingLine === 'off' ? 'off' : 'braking', (v) => settings.set('gameplay', 'racingLine', v)));
      panel.appendChild(this.cycleRow('ASSISTS', [{ v: 'full', l: 'FULL' }, { v: 'some', l: 'MEDIUM' }, { v: 'none', l: 'NONE' }, { v: 'custom', l: 'CUSTOM' }], this.assistLevel(), (v) => this.setAssists(v), 'Fine-tune in Settings › Gameplay'));
      body.appendChild(panel);
      const summary = h('div', 'race-summary');
      const team = TEAMS.find((t) => t.id === cfg.teamId);
      summary.innerHTML = `<canvas width="420" height="300"></canvas><div class="rs-name">${def.name}</div><div class="rs-team" style="border-color:${team.primary}">${team.name}</div>`;
      drawTrackMap($('canvas', summary), def, { width: 5 });
      body.appendChild(summary);
    }

    const foot = h('div', 'setup-foot');
    foot.appendChild(this.backButton(() => (tab > 0 ? this.show('setup', tab - 1) : this.show('main'))));
    const nextLabel = tab < 2 ? 'NEXT  ›' : (cfg.mode === 'race' ? 'START RACE' : 'START SESSION');
    const next = this.button(nextLabel, () => {
      if (tab < 2) this.show('setup', tab + 1);
      else this.startRace();
    }, { cls: 'btn-primary' + (tab === 2 ? ' go' : '') });
    foot.appendChild(next);
    w.appendChild(foot);
    this.root.appendChild(w);
  }

  assistLevel() {
    const g = settings.gameplay;
    const on = [g.tractionControl, g.abs, g.steeringAssist, g.autoGears];
    if (on.every(Boolean)) return 'full';
    if (on.every((x) => !x)) return 'none';
    if (g.tractionControl && g.abs && !g.steeringAssist && g.autoGears) return 'some';
    return 'custom';
  }
  setAssists(v) {
    const map = { full: [true, true, true, true], some: [true, true, false, true], none: [false, false, false, false] };
    const a = map[v]; if (!a) return;
    settings.set('gameplay', 'tractionControl', a[0]);
    settings.set('gameplay', 'abs', a[1]);
    settings.set('gameplay', 'steeringAssist', a[2]);
    settings.set('gameplay', 'autoGears', a[3]);
  }

  startRace() {
    const cfg = Object.assign({}, this.cfg);
    if (cfg.time === 'track') delete cfg.time;
    this.saveCfg();
    this.app.startSession(cfg);
  }

  screen_loading(def, cfg) {
    const env = ENVIRONMENTS[def.env];
    const w = h('div', 'loading');
    const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
    const time = cfg.time || def.time;
    w.innerHTML = `
      <canvas class="ld-map" width="900" height="700"></canvas>
      <div class="ld-info">
        <div class="ld-mode">${{ race: 'GRAND PRIX', timetrial: 'TIME TRIAL', practice: 'FREE PRACTICE' }[cfg.mode]}</div>
        <div class="ld-name">${def.name}</div>
        <div class="ld-sub">${def.country.toUpperCase()} · ${env.name.toUpperCase()} · ${TIMES_OF_DAY[time].toUpperCase()} · ${WEATHERS[cfg.weather || 'clear'].toUpperCase()}</div>
        <div class="ld-bar"><i id="ld-fill"></i></div>
        <div class="ld-status" id="ld-status">Loading…</div>
        <div class="ld-tip"><b>TIP</b> ${tip}</div>
      </div>`;
    this.root.appendChild(w);
    drawTrackMap($('canvas', w), def, { width: 10, color: 'rgba(255,255,255,0.9)' });
  }
  loadingProgress(p, msg) {
    const f = $('#ld-fill'); if (f) f.style.width = Math.round(p * 100) + '%';
    const s = $('#ld-status'); if (s) s.textContent = msg + '…';
  }

  screen_garage() {
    const app = this.app;
    app.menuScene.setView('garage');
    let idx = Math.max(0, TEAMS.findIndex((t) => t.id === this.cfg.teamId));
    const w = h('div', 'garage');
    w.appendChild(this.header('GARAGE', 'MAIN MENU  ›  GARAGE'));
    const info = h('div', 'garage-info');
    const nav = h('div', 'garage-nav');
    const render = () => {
      const t = TEAMS[idx];
      app.menuScene.setTeam(t);
      const bar = (n, v) => `<div class="stat"><span>${n}</span><div class="sbar"><i style="width:${Math.round((v - 0.85) / 0.15 * 100)}%;background:${t.secondary}"></i></div><b>${Math.round(v * 100)}</b></div>`;
      info.innerHTML = `
        <div class="g-count">${String(idx + 1).padStart(2, '0')} / ${TEAMS.length}</div>
        <div class="td-num" style="-webkit-text-stroke:2px ${t.secondary}">${t.number}</div>
        <div class="td-name">${t.name}</div>
        <div class="td-drv">${t.drivers.join('  ·  ')}</div>
        <p>${t.desc}</p>
        ${bar('POWER', t.stats.power)}${bar('AERO', t.stats.aero)}${bar('HANDLING', t.stats.handling)}${bar('BRAKING', t.stats.braking)}
        <div class="g-sel">${t.id === this.cfg.teamId ? '✔ CURRENT TEAM' : ''}</div>`;
    };
    const prev = this.button('‹ PREV', () => { idx = (idx - 1 + TEAMS.length) % TEAMS.length; render(); }, { cls: 'btn-ghost' });
    const sel = this.button('SELECT TEAM', () => { this.cfg.teamId = TEAMS[idx].id; this.saveCfg(); render(); }, { cls: 'btn-primary default' });
    const next = this.button('NEXT ›', () => { idx = (idx + 1) % TEAMS.length; render(); }, { cls: 'btn-ghost' });
    [prev, sel, next].forEach((b) => { b.dataset.horiz = '1'; nav.appendChild(b); });
    w.appendChild(info);
    w.appendChild(nav);
    const foot = h('div', 'setup-foot');
    foot.appendChild(this.backButton(() => this.show('main')));
    w.appendChild(foot);
    this.root.appendChild(w);
    render();
    this._garageKeys = (e) => {
      if (this.screen !== 'garage') { window.removeEventListener('keydown', this._garageKeys); return; }
      if (e.code === 'KeyQ') prev.click(); if (e.code === 'KeyE') next.click();
    };
    window.addEventListener('keydown', this._garageKeys);
  }

  screen_settings(tab = 'graphics', from = 'main') {
    if (from === 'main') this.app.menuScene.setView('settings');
    const w = h('div', 'settings' + (from === 'pause' ? ' over-game' : ''));
    w.appendChild(this.header('SETTINGS', (from === 'pause' ? 'PAUSED' : 'MAIN MENU') + '  ›  SETTINGS'));
    const tabs = h('div', 'tabs');
    tabs.appendChild(h('span', 'tab-hint', 'Q'));
    const tabDefs = [['graphics', 'GRAPHICS'], ['audio', 'AUDIO'], ['controls', 'CONTROLS'], ['gameplay', 'GAMEPLAY']];
    tabDefs.forEach(([id, label]) => {
      const b = h('button', 'tab nav' + (id === tab ? ' active default' : ''), label);
      b.dataset.horiz = '1';
      b.addEventListener('click', () => { audio.uiClick(); this.show('settings', id, from); });
      tabs.appendChild(b);
    });
    tabs.appendChild(h('span', 'tab-hint', 'E'));
    w.appendChild(tabs);
    const panel = h('div', 'settings-panel');
    const g = settings.graphics, a = settings.audio, c = settings.controls, gp = settings.gameplay;
    const pct = (v) => Math.round(v * 100) + '%';
    const apply = () => this.app.applyGraphics();

    if (tab === 'graphics') {
      panel.appendChild(this.cycleRow('QUALITY PRESET', [...Object.keys(QUALITY_PRESETS).map((k) => ({ v: k, l: k.toUpperCase() })), { v: 'custom', l: 'CUSTOM' }], g.preset, (v) => { if (v !== 'custom') { settings.applyPreset(v); apply(); this.show('settings', 'graphics', from); } }));
      panel.appendChild(this.sliderRow('RESOLUTION SCALE', 0.5, 1.5, 0.05, g.resolutionScale, pct, (v) => { settings.set('graphics', 'resolutionScale', v); apply(); }));
      panel.appendChild(this.cycleRow('ANTI-ALIASING', [{ v: 'off', l: 'OFF' }, { v: 'fxaa', l: 'FXAA' }, { v: 'msaa', l: 'MSAA 4X' }], g.antialias, (v) => { settings.set('graphics', 'antialias', v); apply(); }));
      panel.appendChild(this.toggleRow('SHADOWS', g.shadows, (v) => { settings.set('graphics', 'shadows', v); apply(); }));
      panel.appendChild(this.cycleRow('SHADOW QUALITY', [{ v: 1024, l: 'LOW' }, { v: 2048, l: 'HIGH' }, { v: 4096, l: 'ULTRA' }], g.shadowRes, (v) => { settings.set('graphics', 'shadowRes', v); apply(); }));
      panel.appendChild(this.toggleRow('BLOOM', g.bloom, (v) => { settings.set('graphics', 'bloom', v); apply(); }));
      panel.appendChild(this.cycleRow('PARTICLES', [{ v: 'low', l: 'LOW' }, { v: 'medium', l: 'MEDIUM' }, { v: 'high', l: 'HIGH' }], g.particles, (v) => settings.set('graphics', 'particles', v), 'Applies on next session'));
      panel.appendChild(this.cycleRow('SCENERY DENSITY', [{ v: 0.4, l: 'LOW' }, { v: 0.7, l: 'MEDIUM' }, { v: 1.0, l: 'HIGH' }, { v: 1.3, l: 'ULTRA' }], g.scenery, (v) => settings.set('graphics', 'scenery', v), 'Applies on next session'));
      panel.appendChild(this.sliderRow('DRAW DISTANCE', 600, 3000, 100, g.drawDistance, (v) => v + ' m', (v) => { settings.set('graphics', 'drawDistance', v); apply(); }));
      panel.appendChild(this.sliderRow('FIELD OF VIEW', 50, 100, 1, g.fov, (v) => v + '°', (v) => settings.set('graphics', 'fov', v)));
      panel.appendChild(this.toggleRow('SPEED FOV EFFECT', g.speedFov, (v) => settings.set('graphics', 'speedFov', v)));
      panel.appendChild(this.toggleRow('CAMERA SHAKE', g.cameraShake, (v) => settings.set('graphics', 'cameraShake', v)));
      panel.appendChild(this.toggleRow('SHOW FPS', g.showFps, (v) => settings.set('graphics', 'showFps', v)));
    } else if (tab === 'audio') {
      panel.appendChild(this.sliderRow('MASTER VOLUME', 0, 1, 0.05, a.master, pct, (v) => settings.set('audio', 'master', v)));
      panel.appendChild(this.sliderRow('ENGINE', 0, 1, 0.05, a.engine, pct, (v) => settings.set('audio', 'engine', v)));
      panel.appendChild(this.sliderRow('EFFECTS', 0, 1, 0.05, a.effects, pct, (v) => settings.set('audio', 'effects', v)));
      panel.appendChild(this.sliderRow('MENU MUSIC', 0, 1, 0.05, a.music, pct, (v) => settings.set('audio', 'music', v)));
      panel.appendChild(this.sliderRow('INTERFACE', 0, 1, 0.05, a.ui, pct, (v) => settings.set('audio', 'ui', v)));
    } else if (tab === 'controls') {
      const kb = h('div', 'keybinds');
      kb.innerHTML = `<div class="kb-head"><span>ACTION</span><span>PRIMARY</span><span>SECONDARY</span></div>`;
      let group = '';
      for (const act of ACTIONS) {
        if (act.group !== group) { group = act.group; kb.appendChild(h('div', 'kb-group', group.toUpperCase())); }
        const row = h('div', 'kb-row');
        row.appendChild(h('span', 'kb-label', act.label));
        for (let slot = 0; slot < 2; slot++) {
          const code = c.binds[act.id][slot];
          const b = h('button', 'kb-key nav' + (code ? '' : ' empty'), keyLabel(code));
          b.dataset.horiz = '1';
          b.addEventListener('click', () => { audio.uiClick(); this.captureKey(act, slot, () => this.show('settings', 'controls', from)); });
          row.appendChild(b);
        }
        kb.appendChild(row);
      }
      panel.appendChild(kb);
      panel.appendChild(this.sliderRow('STEERING SENSITIVITY', 0.5, 1.5, 0.05, c.steerSensitivity, pct, (v) => settings.set('controls', 'steerSensitivity', v)));
      panel.appendChild(this.sliderRow('STEERING SPEED (KEYBOARD)', 0.5, 2, 0.05, c.steerSpeed, pct, (v) => settings.set('controls', 'steerSpeed', v)));
      panel.appendChild(this.toggleRow('GAMEPAD SUPPORT', c.gamepad, (v) => settings.set('controls', 'gamepad', v), 'RT/LT throttle & brake, left stick steer'));
    } else if (tab === 'gameplay') {
      panel.appendChild(this.cycleRow('SPEED UNITS', [{ v: 'kmh', l: 'KM/H' }, { v: 'mph', l: 'MPH' }], gp.units, (v) => settings.set('gameplay', 'units', v)));
      panel.appendChild(this.toggleRow('TRACTION CONTROL', gp.tractionControl, (v) => settings.set('gameplay', 'tractionControl', v), 'Prevents wheelspin under acceleration'));
      panel.appendChild(this.toggleRow('ANTI-LOCK BRAKES', gp.abs, (v) => settings.set('gameplay', 'abs', v), 'Prevents locking the wheels under braking'));
      panel.appendChild(this.toggleRow('STABILITY / STEERING ASSIST', gp.steeringAssist, (v) => settings.set('gameplay', 'steeringAssist', v), 'Helps catch slides'));
      panel.appendChild(this.cycleRow('GEARBOX', [{ v: true, l: 'AUTOMATIC' }, { v: false, l: 'MANUAL' }], gp.autoGears, (v) => settings.set('gameplay', 'autoGears', v)));
      panel.appendChild(this.cycleRow('RACING LINE', [{ v: 'off', l: 'OFF' }, { v: 'braking', l: 'ON' }], gp.racingLine === 'off' ? 'off' : 'braking', (v) => settings.set('gameplay', 'racingLine', v)));
      panel.appendChild(this.cycleRow('AI DIFFICULTY', Object.entries(DIFFICULTY).map(([v, d]) => ({ v, l: d.label.toUpperCase() })), gp.difficulty, (v) => settings.set('gameplay', 'difficulty', v), 'Applies on next session'));
      panel.appendChild(this.cycleRow('DEFAULT CAMERA', [{ v: 'chase', l: 'CHASE' }, { v: 'far', l: 'FAR CHASE' }, { v: 'tcam', l: 'T-CAM' }, { v: 'cockpit', l: 'COCKPIT' }, { v: 'nose', l: 'NOSE' }], gp.defaultCamera, (v) => settings.set('gameplay', 'defaultCamera', v)));
      panel.appendChild(this.toggleRow('TRACK LIMITS', gp.trackLimits, (v) => settings.set('gameplay', 'trackLimits', v)));
      panel.appendChild(this.toggleRow('MINIMAP', gp.showMinimap, (v) => settings.set('gameplay', 'showMinimap', v)));
      panel.appendChild(this.toggleRow('LEADERBOARD', gp.showLeaderboard, (v) => settings.set('gameplay', 'showLeaderboard', v)));
    }
    w.appendChild(panel);
    const foot = h('div', 'setup-foot');
    foot.appendChild(this.backButton(() => (from === 'pause' ? this.show('pause') : this.show('main'))));
    const reset = this.button('RESET TO DEFAULTS', () => {
      settings.resetSection(tab === 'controls' ? 'controls' : tab);
      if (tab === 'graphics') apply();
      this.show('settings', tab, from);
    }, { cls: 'btn-ghost' });
    foot.appendChild(reset);
    w.appendChild(foot);
    this.root.appendChild(w);
  }

  captureKey(act, slot, done) {
    this.capturing = true;
    const ov = h('div', 'capture', `<div class="cap-box"><small>REBIND</small><h2>${act.label.toUpperCase()}</h2><div class="cap-press">PRESS ANY KEY</div><div class="cap-hint"><b>ESC</b> cancel · <b>DELETE</b> clear binding</div></div>`);
    document.body.appendChild(ov);
    input.capture((code) => {
      ov.remove();
      setTimeout(() => { this.capturing = false; }, 50);
      if (code === 'Escape') { audio.uiBack(); done(); return; }
      if (code === 'Delete') { settings.setBind(act.id, slot, null); audio.uiClick(); done(); return; }
      settings.setBind(act.id, slot, code);
      audio.uiClick();
      done();
    });
  }

  screen_credits() {
    this.app.menuScene.setView('settings');
    const w = h('div', 'credits');
    w.appendChild(this.header('CREDITS', 'MAIN MENU  ›  CREDITS'));
    w.appendChild(h('div', 'credits-body', `
      <div class="logo"><span class="l1">APEX</span><span class="l2">GRAND PRIX</span></div>
      <p>A browser-based open-wheel racing game built with <b>three.js</b>.</p>
      <p>Every car, circuit, texture, sound effect and music track is generated procedurally in code — no external assets.</p>
      <p>All teams, drivers, sponsors and circuits are fictional.</p>
      <div class="cr-grid">
        <div><small>RENDERING</small>three.js r187 · PBR · bloom · ACES tone mapping</div>
        <div><small>PHYSICS</small>Single-track tyre model with aero, ERS & DRS</div>
        <div><small>AUDIO</small>Real-time Web Audio synthesis</div>
        <div><small>CONTENT</small>6 circuits · 6 environments · 10 teams</div>
      </div>`));
    const foot = h('div', 'setup-foot');
    foot.appendChild(this.backButton(() => this.show('main')));
    w.appendChild(foot);
    this.root.appendChild(w);
  }

  screen_pause() {
    const s = this.app.session;
    const w = h('div', 'pause');
    w.innerHTML = `<div class="pause-title">PAUSED</div><div class="pause-sub">${s.def.name.toUpperCase()} · ${{ race: 'GRAND PRIX', timetrial: 'TIME TRIAL', practice: 'FREE PRACTICE' }[s.mode]}</div>`;
    const list = h('div', 'menu-list');
    list.appendChild(this.button('RESUME', () => this.app.resume(), { cls: 'menu-item default' }));
    list.appendChild(this.button('RESTART', () => this.app.restart(), { cls: 'menu-item' }));
    if (s.mode !== 'race') list.appendChild(this.button('END SESSION', () => this.app.endPracticeSession(), { cls: 'menu-item' }));
    list.appendChild(this.button('SETTINGS', () => this.show('settings', 'graphics', 'pause'), { cls: 'menu-item' }));
    list.appendChild(this.button('CONTROLS', () => this.show('settings', 'controls', 'pause'), { cls: 'menu-item' }));
    list.appendChild(this.button('QUIT TO MENU', () => this.app.quitToMenu(), { cls: 'menu-item' }));
    w.appendChild(list);
    const keys = settings.controls.binds;
    w.appendChild(h('div', 'pause-keys', ACTIONS.slice(0, 11).map((a) => `<div><b>${keyLabel(keys[a.id][0])}</b>${a.label}</div>`).join('')));
    this.root.appendChild(w);
  }

  screen_results(res) {
    const w = h('div', 'results');
    const p = res.rows.find((r) => r.isPlayer);
    const title = res.mode === 'race' ? (p.pos === 1 ? 'VICTORY' : `P${p.pos}`) : 'SESSION COMPLETE';
    w.appendChild(this.header(title, res.track.name.toUpperCase() + '  ›  ' + (res.mode === 'race' ? 'RACE CLASSIFICATION' : 'LAP TIMES')));
    const lead = res.rows[0];
    let rowsHtml = '';
    res.rows.forEach((r) => {
      let t;
      if (res.mode !== 'race') t = r.best ? fmtTime(r.best) : 'NO TIME';
      else if (r.pos === 1) t = fmtTime(r.time);
      else if (r.lapsDown > 0) t = `+${r.lapsDown} LAP${r.lapsDown > 1 ? 'S' : ''}`;
      else t = '+' + (r.time - lead.time).toFixed(3);
      const fl = res.bestHolder && res.bestHolder.name === r.name && res.mode === 'race' ? '<span class="fl">FASTEST LAP</span>' : '';
      rowsHtml += `<tr class="${r.isPlayer ? 'me' : ''}"><td class="p">${r.pos}</td><td><span class="tc" style="background:${r.team.primary}"></span>${r.name}${fl}</td><td class="tm">${r.team.name}</td><td>${r.best ? fmtTime(r.best) : '—'}</td><td class="t">${t}${r.penalty ? ` <small>(+${r.penalty}s)</small>` : ''}</td></tr>`;
    });
    w.appendChild(h('div', 'results-table', `<table><thead><tr><th>POS</th><th>DRIVER</th><th>TEAM</th><th>BEST LAP</th><th>${res.mode === 'race' ? 'TIME / GAP' : 'TIME'}</th></tr></thead><tbody>${rowsHtml}</tbody></table>`));
    if (res.newRecord) w.appendChild(h('div', 'record', `★ NEW PERSONAL RECORD: ${fmtTime(res.newRecord)}`));
    const foot = h('div', 'setup-foot');
    foot.appendChild(this.button('MAIN MENU', () => this.app.quitToMenu(), { cls: 'btn-ghost' }));
    const rb = this.button('RACE AGAIN', () => this.app.restart(), { cls: 'btn-primary default' });
    foot.appendChild(rb);
    w.appendChild(foot);
    this.root.appendChild(w);
  }

  hide() { this.screen = 'none'; this.clear(); }
}
