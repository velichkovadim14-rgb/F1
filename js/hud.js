import { settings } from './settings.js';

export function fmtTime(t, showMs = true) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(showMs ? 3 : 0)}`;
}
export function fmtDelta(d) {
  if (d == null || !isFinite(d)) return '';
  return (d >= 0 ? '+' : '-') + Math.abs(d).toFixed(3);
}

export class HUD {
  constructor(root) {
    this.root = root;
    this.visible = true;
    this.msgTimer = 0;
    this.lastTower = 0;
  }

  build(session) {
    this.session = session;
    const r = this.root;
    const isRace = session.mode === 'race';
    r.innerHTML = `
      <div class="hud-top-left">
        <div class="hud-box pos-box ${isRace ? '' : 'hidden'}"><span class="lbl">POS</span><span class="val" id="h-pos">1</span><span class="of" id="h-posof">/1</span></div>
        <div class="hud-box lap-box"><span class="lbl">LAP</span><span class="val" id="h-lap">1</span><span class="of" id="h-lapof"></span></div>
      </div>
      <div class="hud-tower ${isRace && settings.gameplay.showLeaderboard ? '' : 'hidden'}" id="h-tower"></div>
      <div class="hud-top-right">
        <div class="time-row big"><span class="lbl">CURRENT</span><span id="h-cur">0:00.000</span></div>
        <div class="time-row"><span class="lbl">LAST</span><span id="h-last">--:--.---</span></div>
        <div class="time-row"><span class="lbl">BEST</span><span id="h-best">--:--.---</span></div>
        <div class="sectors"><div class="sec" id="h-s1"></div><div class="sec" id="h-s2"></div><div class="sec" id="h-s3"></div></div>
        <div class="delta" id="h-delta"></div>
      </div>
      <canvas class="hud-minimap ${settings.gameplay.showMinimap ? '' : 'hidden'}" id="h-map" width="440" height="440"></canvas>
      <div class="hud-cluster">
        <svg viewBox="0 0 200 200" class="rpm-ring">
          <defs>
            <linearGradient id="rpmGrad" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stop-color="#22e05a"/><stop offset="60%" stop-color="#ffd000"/><stop offset="85%" stop-color="#ff2a2a"/><stop offset="100%" stop-color="#b44dff"/>
            </linearGradient>
          </defs>
          <path d="M 35 165 A 90 90 0 1 1 165 165" class="ring-bg"/>
          <path d="M 35 165 A 90 90 0 1 1 165 165" class="ring-fg" id="h-rpm" stroke="url(#rpmGrad)"/>
        </svg>
        <div class="gear" id="h-gear">N</div>
        <div class="speed"><span id="h-speed">0</span><small id="h-units">KM/H</small></div>
        <div class="shift-lights" id="h-shift">${'<i></i>'.repeat(10)}</div>
        <div class="cluster-row">
          <div class="drs" id="h-drs">DRS</div>
          <div class="ers"><div class="ers-fill" id="h-ers"></div><span>ERS</span></div>
        </div>
        <div class="pedals"><div class="pedal thr"><i id="h-thr"></i></div><div class="pedal brk"><i id="h-brk"></i></div></div>
      </div>
      <div class="hud-message" id="h-msg"></div>
      <div class="hud-cam" id="h-cam"></div>
      <div class="hud-lights hidden" id="h-lights">${'<div class="light"><i></i><i></i></div>'.repeat(5)}</div>
      <div class="hud-go hidden" id="h-go">GO!</div>
      <div class="hud-fps ${settings.graphics.showFps ? '' : 'hidden'}" id="h-fps"></div>
      <div class="hud-penalty hidden" id="h-penalty"></div>
    `;
    const q = (id) => r.querySelector('#' + id);
    this.el = {
      pos: q('h-pos'), posof: q('h-posof'), lap: q('h-lap'), lapof: q('h-lapof'), tower: q('h-tower'),
      cur: q('h-cur'), last: q('h-last'), best: q('h-best'), delta: q('h-delta'), s: [q('h-s1'), q('h-s2'), q('h-s3')],
      map: q('h-map'), rpm: q('h-rpm'), gear: q('h-gear'), speed: q('h-speed'), units: q('h-units'), shift: [...q('h-shift').children],
      drs: q('h-drs'), ers: q('h-ers'), thr: q('h-thr'), brk: q('h-brk'), msg: q('h-msg'), cam: q('h-cam'),
      lights: q('h-lights'), lightEls: [...q('h-lights').children], go: q('h-go'), fps: q('h-fps'), penalty: q('h-penalty'),
    };
    this.rpmLen = this.el.rpm.getTotalLength ? this.el.rpm.getTotalLength() : 470;
    this.el.rpm.style.strokeDasharray = this.rpmLen;
    this.buildMinimap(session.track);
    this.setVisible(true);
  }

  setVisible(v) { this.visible = v; this.root.classList.toggle('hidden', !v); }

  buildMinimap(track) {
    const c = this.el.map, ctx = c.getContext('2d');
    const b = track.bounds, pad = 30;
    const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
    const sc = (c.width - pad * 2) / Math.max(w, h);
    this.mapTf = (x, z) => [c.width / 2 - (x - b.cx) * sc, c.height / 2 - (z - b.cz) * sc];
    const bg = document.createElement('canvas'); bg.width = c.width; bg.height = c.height;
    const g = bg.getContext('2d');
    const path = () => {
      g.beginPath();
      for (let i = 0; i <= track.N; i += 2) { const [x, y] = this.mapTf(track.px[i % track.N], track.pz[i % track.N]); i === 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.closePath();
    };
    g.lineJoin = 'round'; g.lineCap = 'round';
    path(); g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 16; g.stroke();
    path(); g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 8; g.stroke();
    // DRS zones
    g.strokeStyle = '#22e05a'; g.lineWidth = 8;
    for (const z of track.drsZones) {
      g.beginPath();
      let i = z.a, first = true;
      while (i !== z.b) { const [x, y] = this.mapTf(track.px[i], track.pz[i]); first ? g.moveTo(x, y) : g.lineTo(x, y); first = false; i = (i + 1) % track.N; }
      g.stroke();
    }
    const si = track.startIndex;
    const [sx, sy] = this.mapTf(track.px[si], track.pz[si]);
    g.fillStyle = '#e10600'; g.beginPath(); g.arc(sx, sy, 9, 0, Math.PI * 2); g.fill();
    this.mapBg = bg;
  }

  drawMinimap(cars, player) {
    const c = this.el.map, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(this.mapBg, 0, 0);
    for (const car of cars) {
      if (car === player) continue;
      const [x, y] = this.mapTf(car.state.x, car.state.z);
      g.fillStyle = car.team.primary; g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    if (player) {
      const [x, y] = this.mapTf(player.state.x, player.state.z);
      g.fillStyle = '#ffd400'; g.strokeStyle = '#000'; g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }

  message(text, dur = 2, cls = '') {
    const m = this.el.msg;
    m.textContent = text;
    m.className = 'hud-message show ' + cls;
    this.msgTimer = dur;
  }
  cameraName(name) {
    this.el.cam.textContent = name;
    this.el.cam.classList.add('show');
    clearTimeout(this.camT);
    this.camT = setTimeout(() => this.el.cam.classList.remove('show'), 1200);
  }
  showLights(n, visible) {
    this.el.lights.classList.toggle('hidden', !visible);
    this.el.lightEls.forEach((l, i) => l.classList.toggle('on', i < n));
  }
  showGo() {
    const g = this.el.go;
    g.classList.remove('hidden'); g.classList.remove('anim'); void g.offsetWidth; g.classList.add('anim');
    setTimeout(() => g.classList.add('hidden'), 1400);
  }
  penalty(text) {
    const p = this.el.penalty;
    p.textContent = text; p.classList.remove('hidden');
    clearTimeout(this.penT); this.penT = setTimeout(() => p.classList.add('hidden'), 2500);
  }

  update(dt, S) {
    if (!this.visible) return;
    const e = this.el, p = S.player, st = p.state;
    const mph = settings.gameplay.units === 'mph';
    const spd = st.speed * (mph ? 2.23694 : 3.6);
    e.speed.textContent = Math.round(spd);
    e.units.textContent = mph ? 'MPH' : 'KM/H';
    e.gear.textContent = st.reverse ? 'R' : (st.speed < 0.5 && st.throttle < 0.05 ? 'N' : st.gear);
    const rpmF = Math.max(0, Math.min(1, (st.rpm - 4000) / 8300));
    e.rpm.style.strokeDashoffset = this.rpmLen * (1 - rpmF);
    const lit = Math.round(Math.max(0, (st.rpm - 9500) / 2500) * 10);
    e.shift.forEach((s, i) => { s.className = i < lit ? (i < 4 ? 'g' : i < 7 ? 'r' : 'b') : ''; });
    if (st.rpm > 11800) e.shift.forEach((s) => s.classList.add(Math.floor(performance.now() / 80) % 2 ? 'flash' : 'b'));
    e.drs.className = 'drs' + (st.drsOpen ? ' open' : st.drsAvailable ? ' avail' : '');
    e.ers.style.width = (st.ers * 100).toFixed(1) + '%';
    e.ers.parentElement.classList.toggle('boost', !!st.boosting);
    e.thr.style.height = (st.throttle * 100) + '%';
    e.brk.style.height = (st.brake * 100) + '%';

    // timing
    e.cur.textContent = fmtTime(p.curLapTime);
    e.cur.parentElement.classList.toggle('invalid', !!p.lapInvalid);
    e.last.textContent = fmtTime(p.lastLap);
    e.best.textContent = fmtTime(p.bestLap);
    e.lap.textContent = Math.max(1, Math.min(p.lap + 1, S.totalLaps || 999));
    e.lapof.textContent = S.totalLaps ? '/' + S.totalLaps : '';
    for (let k = 0; k < 3; k++) {
      const sc = p.sectorState[k];
      e.s[k].className = 'sec ' + (sc || '');
    }
    if (p.liveDelta != null && p.bestLap) {
      e.delta.textContent = fmtDelta(p.liveDelta);
      e.delta.className = 'delta ' + (p.liveDelta <= 0 ? 'good' : 'bad');
    } else e.delta.textContent = '';

    if (S.mode === 'race') {
      e.pos.textContent = p.position;
      e.posof.textContent = '/' + S.cars.length;
      this.lastTower -= dt;
      if (this.lastTower <= 0 && settings.gameplay.showLeaderboard) {
        this.lastTower = 0.25;
        const order = S.order;
        const leader = order[0];
        let html = '';
        order.forEach((c, i) => {
          let gap = '';
          if (i === 0) gap = 'LEADER';
          else if (c.finished && leader.finished) gap = '+' + (c.finishTime - leader.finishTime).toFixed(3);
          else {
            const lapsDown = Math.floor((leader.progress - c.progress) / S.track.length);
            gap = lapsDown >= 1 ? `+${lapsDown} LAP${lapsDown > 1 ? 'S' : ''}` : '+' + Math.max(0, S.gapTo(c, leader)).toFixed(1);
          }
          html += `<div class="row ${c === p ? 'me' : ''}"><span class="p">${i + 1}</span><span class="tc" style="background:${c.team.primary}"></span><span class="n">${c.code}</span><span class="g">${gap}</span></div>`;
        });
        e.tower.innerHTML = html;
      }
    }
    if (this.msgTimer > 0) { this.msgTimer -= dt; if (this.msgTimer <= 0) e.msg.classList.remove('show'); }
    if (settings.gameplay.showMinimap) this.drawMinimap(S.cars, p);
  }

  fps(v) { if (settings.graphics.showFps) { this.el.fps.classList.remove('hidden'); this.el.fps.textContent = v + ' FPS'; } else this.el.fps.classList.add('hidden'); }
}
