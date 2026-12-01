/* =========================================================================
 *  描画（ファミコン風）
 *  低解像度のバッファにドットで描いて、整数倍に拡大して表示する。
 *  文字だけは拡大後の画面にドットフォント（DotGothic16）で描く。
 * ========================================================================= */
(function (G) {
  const NV = G.NV;
  const C = NV.CONFIG;
  const F = NV.NES;
  const PX = 0.22;                      // ステージ座標 → ドット
  const FONT = "'DotGothic16','MS Gothic',monospace";
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  // 奥行き（レーン）：出した順に前後にずらして、重なっても見えるようにする
  const LANES = [0, 5, -5, 9, -9, 2, -7, 7, -2, 11, -11];
  const zOf = id => LANES[id % LANES.length];
  const FLY = 13; // 飛んでいるキャラの高さ
  NV.PX = PX;

  // ---------------------------------------------------------- 背景パーツ
  let BG = null;
  function bgParts() {
    if (BG) return BG;
    const mk = (g, pal) => { const cv = document.createElement('canvas'); cv.width = g.w; cv.height = g.h; const c = cv.getContext('2d'); for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const v = g.get(x, y); if (v !== '.') { c.fillStyle = pal[v] || v; c.fillRect(x, y, 1, 1); } } return cv; };
    const cloud = new NV.Grid(34, 14);
    cloud.ell(9, 9, 7, 4.5, 'w', false); cloud.ell(17, 6, 8, 5.5, 'w', false); cloud.ell(25, 9, 7, 4.5, 'w', false);
    cloud.rect(4, 10, 26, 2, 'c');
    cloud.outline();
    const hill = new NV.Grid(64, 26);
    hill.ell(32, 26, 30, 25, 'l', false);
    for (const [x, y] of [[24, 10], [38, 14], [30, 18], [44, 20]]) { hill.rect(x, y, 1, 3, 'L'); hill.rect(x + 3, y + 1, 1, 2, 'L'); }
    hill.outline();
    const far = new NV.Grid(90, 34);
    far.ell(45, 34, 44, 30, 'G', false);
    const ground = new NV.Grid(16, 16);
    ground.rect(0, 0, 16, 16, 'b');
    ground.rect(0, 0, 16, 1, 'G'); ground.rect(0, 1, 16, 2, 'l'); ground.rect(0, 3, 16, 1, 'L');
    for (const [x, y] of [[2, 6], [9, 8], [5, 12], [13, 13], [12, 5], [1, 14]]) { ground.set(x, y, 'B'); ground.set(x + 1, y, 'B'); }
    for (const [x, y] of [[6, 6], [14, 10], [3, 10]]) ground.set(x, y, 'Y');
    BG = { cloud: mk(cloud, F), hill: mk(hill, F), far: mk(far, { G: '#58d854' }), ground: mk(ground, F) };
    // 火花
    const sp1 = NV.Grid.from(['.......', '...w...', '...y...', '.wyyyw.', '...y...', '...w...', '.......']);
    const sp2 = NV.Grid.from(['.........', '.w.....w.', '..y...y..', '...yoy...', '....w....', '...yoy...', '..y...y..', '.w.....w.', '.........']);
    BG.spark = [mk(sp1, F), mk(sp2, F)];
    return BG;
  }

  // ドットの丸
  function pcircle(c, cx, cy, r, col) {
    c.fillStyle = col;
    cx = Math.round(cx); cy = Math.round(cy); r = Math.max(1, Math.round(r));
    for (let y = -r; y <= r; y++) { const w = Math.round(Math.sqrt(r * r - y * y)); c.fillRect(cx - w, cy + y, w * 2 + 1, 1); }
  }
  function pring(c, cx, cy, rx, ry, col, step = 1) {
    c.fillStyle = col;
    const n = Math.max(12, Math.round((rx + ry) * 1.6));
    for (let i = 0; i < n; i += step) { const a = i / n * Math.PI * 2; c.fillRect(Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), 1, 1); }
  }

  class Renderer {
    constructor(canvas) {
      this.cv = canvas;
      this.c = canvas.getContext('2d');
      this.buf = document.createElement('canvas');
      this.b = this.buf.getContext('2d');
      this.me = 0;
      this.k = 2;
      this.Wv = 400; this.Hv = 200;
      this.cam = 500;
      this.fx = []; this.pop = [];
      this.prev = new Map(); this.seen = new Map();
      this.lastEv = 0; this.lastBase = null;
      this.baseShake = [0, 0];
      this.t = 0; this.flash = 0;
      this.followFront = true;
      this.onGold = null;
      this.moneyPos = null;
    }

    reset(me) {
      this.me = me; this.fx = []; this.pop = []; this.prev = new Map(); this.seen = new Map();
      this.lastEv = 0; this.lastBase = null; this.flash = 0; this.followFront = true;
      this.cam = C.FIELD * PX; this.clampCam();
    }

    resize(w, h, top, bottom) {
      this.W = w; this.H = h;
      const dpr = Math.min(3, G.devicePixelRatio || 1);
      const k = clamp(Math.round(Math.min(h / 170, w / 330)), 1, 8);
      this.k = k;
      this.Wv = Math.ceil(w / k); this.Hv = Math.ceil(h / k);
      this.buf.width = this.Wv; this.buf.height = this.Hv;
      this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
      this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
      this.dpr = dpr;
      this.topV = Math.ceil(top / k);
      this.groundV = this.Hv - Math.ceil(bottom / k) - 13;
      this.clampCam();
    }

    vx(x) { return (this.me === 0 ? x : C.FIELD - x) * PX; }
    sxv(v) { return Math.round(v - this.cam + this.Wv / 2); }
    clampCam() {
      const half = this.Wv / 2, L = C.FIELD * PX;
      if (half * 2 >= L + 10) { this.cam = L / 2; return; }
      this.cam = clamp(this.cam, half - 6, L + 6 - half);
    }
    panBy(dxCss) { this.cam -= dxCss / this.k; this.followFront = false; this.clampCam(); }
    centerOnFrac(f) { this.cam = f * C.FIELD * PX; this.followFront = false; this.clampCam(); }
    minimapRect() {
      const w = Math.round(Math.min(170, this.Wv * 0.42));
      const x = Math.round((this.Wv - w) / 2), y = this.topV + 2;
      return { x: x * this.k, y: y * this.k, w: w * this.k, h: 7 * this.k, vx: x, vy: y, vw: w };
    }

    // ----------------------------------------------- スナップショット受信時
    ingest(sn) {
      const S = NV.Sound, me = this.me;
      const cur = new Map();
      for (const a of sn.u) cur.set(a[0], a);
      if (this.lastBase) for (let s = 0; s < 2; s++) if (sn.b[s] < this.lastBase[s]) {
        this.baseShake[s] = 0.25;
        if (performance.now() - (this._bh || 0) > 280) { this._bh = performance.now(); S.play('baseHit', s === me ? 0.9 : 0.45); }
      }
      this.lastBase = sn.b.slice();
      for (const a of sn.u) {
        const [id, , side, x, , st, , hc] = a;
        const p = this.prev.get(id);
        const onScreen = Math.abs(this.sxv(this.vx(x)) - this.Wv / 2) < this.Wv * 0.7;
        if (!p) {
          if (!this.seen.has(id)) { this.seen.set(id, {}); this.puff(x, F.w, 5, 6); S.play('summon', side === me ? 1 : 0.35); }
        } else {
          if (hc !== p[7]) this.onHit(a, sn, onScreen);
          if (st === 3 && p[5] !== 3) { this.dust(x, side); if (onScreen) S.play('kb', 0.5); }
          if (st === 4 && p[5] !== 4) { const sd = this.seen.get(id); if (sd) sd.dieAt = this.t; this.puff(x, F.w, 8, 9); if (onScreen) S.play('death', 0.7); }
        }
      }
      this.prev = cur;
      for (const e of sn.e) {
        const [eid, k, side, x, amt] = e;
        if (eid <= this.lastEv) continue;
        this.lastEv = eid;
        if (k === 'gold') {
          this.popText(x, 26, '+' + amt, '#fce0a8', true);
          S.play('coin', 0.9);
          this.fx.push({ k: 'coin', x, t: 0, life: 0.7 });
          if (this.onGold) this.onGold(amt);
        } else if (k === 'steal') {
          this.popText(x, 30, side === me ? '+' + amt + ' ぬすんだ' : '-' + amt + ' ぬすまれた', side === me ? '#a4e4fc' : '#f87858');
          S.play('steal', 0.8);
        } else if (k === 'warcry') {
          this.fx.push({ k: 'ring', x, t: 0, life: 0.9, col: side === me ? F.y : F.r });
          this.popText(x, 34, side === me ? 'ぜんいん パワーアップ！' : 'あいてが パワーアップ', '#fcfcfc');
          S.play('warcry', 0.9);
        } else if (k === 'boom') {
          this.fx.push({ k: 'boom', x, t: 0, life: 0.6 });
          S.play('boom', 0.9);
        } else if (k === 'mh') {
          this.fx.push({ k: 'mhwin', x, n: amt, t: 0, life: 1.1 });
          S.play('multi', 0.7);
        } else if (k === 'crit') {
          this.popText(x, 24, 'かいしん！', '#f87858');
          S.play('crit', 0.8);
        } else if (k === 'farm') {
          this.popText(C.BASE_X[me], 70, 'はたけ Lv' + amt + '！', '#b8f818');
          S.play('farm', 1);
        } else if (k === 'snipe') {
          this.fx.push({ k: 'boom', x, t: 0, life: 0.8, big: true });
          this.fx.push({ k: 'beam', x, from: e[2], t: 0, life: 0.35 });
          this.baseShake[1 - side] = 0.4;
          S.play('boom', 1);
        } else if (k === 'spawn') {
          this.puff(x, F.G, 4, 5);
        } else if (k === 'auto') {
          this.popText(x, 40, side === me ? 'じどう しゅつげき！' : 'あいてが じどう しゅつげき', '#a4e4fc');
          S.play('summon', 1);
        } else if (k === 'commute') {
          this.popText(x, 26, '+' + amt, '#fce0a8', true);
          S.play('coin', 0.7);
          this.fx.push({ k: 'coin', x, t: 0, life: 0.7 });
          if (this.onGold) this.onGold(amt);
        } else if (k === 'burn') {
          this.popText(x, 30, side === me ? '-' + amt + ' もやした' : '-' + amt + ' もやされた', side === me ? '#fca044' : '#f87858');
          S.play('steal', 0.7);
        } else if (k === 'guard') {
          this.popText(x, 30, side === me ? 'きんこが まもった！' : 'まもられた！', '#d8d8d8');
        } else if (k === 'bank') {
          this.popText(x, 34, 'さいふ +' + amt, '#fce0a8');
          S.play('coin', 1);
        }
      }
    }

    onHit(a, sn, onScreen) {
      const [, di, side, x] = a;
      const def = NV.UNITS[di];
      if (NV.ab(def, 'baseSnipe')) return; // 'snipe' イベントで描く
      const d = side === 0 ? -1 : 1;
      const ld = NV.ab(def, 'ld');
      const lo = ld ? ld.min : -30, hi = def.range;
      const enemy = 1 - side;
      const tg = [];
      for (const b of sn.u) {
        if (b[2] === side || b[5] === 4) continue;
        const r = (b[3] - x) * d;
        if (r >= lo && r <= hi) tg.push({ x: b[3], r, h: 10 });
      }
      const br = (C.BASE_X[enemy] - x) * d;
      if (br >= lo && br <= hi) tg.push({ x: C.BASE_X[enemy] + d * 60, r: br, h: 30 });
      tg.sort((p, q) => p.r - q.r);
      const list = def.area ? tg : tg.slice(0, 1);
      if (!list.length) list.push({ x: x + d * Math.min(hi, 120), h: 10 });
      if (def.area) this.fx.push({ k: 'arc', x: x + d * ((Math.max(0, lo) + hi) / 2), w: Math.max(80, hi - Math.max(0, lo)), t: 0, life: 0.24 });
      for (const q of list) this.fx.push({ k: 'spark', x: q.x, h: q.h, t: 0, life: 0.22 });
      if (onScreen) NV.Sound.play(def.area ? 'hitArea' : 'hit', 0.5);
      const st = def.abilities.find(q => q.type === 'stop' || q.type === 'slow' || q.type === 'weaken');
      if (st) for (const q of list) this.fx.push({ k: 'status', x: q.x, t: 0, life: 0.45, col: st.type === 'stop' ? F.c : st.type === 'slow' ? F.v : F.p });
    }

    puff(x, col, n, spread) { for (let i = 0; i < n; i++) this.fx.push({ k: 'smoke', x: x + (Math.random() - 0.5) * spread / PX, y: -Math.random() * spread, vx: (Math.random() - 0.5) * 30, vy: -8 - Math.random() * 10, r: 1 + Math.random() * 2, t: 0, life: 0.4 + Math.random() * 0.3, col }); }
    dust(x, side) { const d = side === 0 ? 1 : -1; for (let i = 0; i < 3; i++) this.fx.push({ k: 'smoke', x, y: -1, vx: d * (20 + Math.random() * 20), vy: -4, r: 1, t: 0, life: 0.35, col: F.Y }); }
    popText(x, y, text, col, gold) { this.pop.push({ x, y, text, col, gold, t: 0, life: gold ? 1.3 : 1.1 }); }

    // ----------------------------------------------- 描画
    draw(vm, dt) {
      this.t += dt;
      const b = this.b;
      if (this.followFront && vm) this.autoCam(vm, dt);
      b.imageSmoothingEnabled = false;
      this.drawBg();
      for (let s = 0; s < 2; s++) { this.drawBase(s); if (this.baseShake[s] > 0) this.baseShake[s] -= dt; }
      this._labs = [];
      if (vm) {
        const list = vm.u.slice().sort((p, q) => (zOf(p[0]) - zOf(q[0])) || (p[0] - q[0]));
        for (const u of list) this.drawUnit(u);
      }
      this.drawFx(dt);
      if (vm && !this.noMap) this.drawMinimap(vm);
      // 拡大して表示
      const c = this.c, k = this.k;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.imageSmoothingEnabled = false;
      c.drawImage(this.buf, 0, 0, this.Wv * k, this.Hv * k);
      this.drawText(vm, dt);
      if (this.flash > 0) { c.fillStyle = `rgba(252,252,252,${Math.min(1, this.flash)})`; c.fillRect(0, 0, this.W, this.H); this.flash -= dt * 2.5; }
    }

    autoCam(vm, dt) {
      let front = C.BASE_X[this.me];
      const d = this.me === 0 ? -1 : 1;
      for (const u of vm.u) if (u[2] === this.me && u[5] !== 4 && (u[3] - front) * d > 0) front = u[3];
      const target = this.vx(front) - this.Wv * 0.22;
      this.cam = lerp(this.cam, target, Math.min(1, dt * 2));
      this.clampCam();
    }

    drawBg() {
      const b = this.b, P = bgParts(), W = this.Wv, gy = this.groundV;
      const sky = NV.Assets.img['bg:sky'];
      if (sky) { b.drawImage(sky, 0, 0, W, gy); }
      else {
        b.fillStyle = '#3cbcfc'; b.fillRect(0, 0, W, gy);
        b.fillStyle = '#a4e4fc'; b.fillRect(0, gy - 30, W, 30);
        for (let x = 0; x < W; x += 2) b.fillRect(x, gy - 31 - ((x / 2) % 2), 1, 1);
        // 遠景
        const off1 = Math.round(this.cam * 0.25);
        for (let i = -1; i < W / 110 + 2; i++) b.drawImage(P.far, Math.round(i * 110 - (off1 % 110)), gy - 34);
        // 雲
        const off2 = this.cam * 0.4 - this.t * 3;
        for (let i = -1; i < W / 120 + 2; i++) {
          const x = Math.round(i * 120 - (((off2 % 120) + 120) % 120));
          b.drawImage(P.cloud, x + (i % 2) * 30, this.topV + 12 + ((i + 10) % 3) * 9);
        }
        // 丘
        const off3 = Math.round(this.cam * 0.6);
        for (let i = -1; i < W / 150 + 2; i++) b.drawImage(P.hill, Math.round(i * 150 - (off3 % 150)) + ((i * 37) % 40), gy - 25);
      }
      // 地面
      const ground = NV.Assets.img['bg:ground'];
      const gimg = ground || P.ground;
      const gh = ground ? Math.max(16, this.Hv - gy) : 16;
      const gw = ground ? Math.round(ground.width * gh / ground.height) : 16;
      const off = Math.round(this.cam) % gw;
      for (let y = gy; y < this.Hv; y += gh) for (let x = -off - gw; x < W + gw; x += gw) b.drawImage(gimg, x, y, gw, gh);
    }

    drawBase(side) {
      const b = this.b;
      const mine = side === this.me;
      const team = mine ? NV.TEAM_COL[0] : NV.TEAM_COL[1];
      const x = this.sxv(this.vx(C.BASE_X[side])) + (this.baseShake[side] > 0 ? ((this.t * 40 | 0) % 2 ? 1 : -1) : 0);
      const img = NV.Assets.img[mine ? 'base:mine' : 'base:enemy'];
      const gy = this.groundV + 3;
      if (img) {
        const h = Math.round(NV.Assets.manifest.bases && NV.Assets.manifest.bases.height || img.height);
        const w = Math.round(img.width * h / img.height);
        b.drawImage(img, x - (w >> 1), gy - h, w, h);
        this._baseTop = gy - h;
        return;
      }
      const s = NV.baseSprite(team);
      if (x < -s.w || x > this.Wv + s.w) return;
      b.save();
      if (!mine) { b.translate(x, 0); b.scale(-1, 1); b.drawImage(s.cv, -(s.w >> 1), gy - s.h); }
      else b.drawImage(s.cv, x - (s.w >> 1), gy - s.h);
      b.restore();
      this._baseTop = gy - s.h;
    }

    drawUnit(u) {
      const [id, di, side, x, hp, st, flags, , atk] = u;
      const def = NV.UNITS[di];
      const sx = this.sxv(this.vx(x));
      if (sx < -40 || sx > this.Wv + 40) return;
      const b = this.b;
      const mine = side === this.me;
      const team = mine ? NV.TEAM_COL[0] : NV.TEAM_COL[1];
      const faceLeft = mine !== !!(flags & 64);
      let y = this.groundV + zOf(id);
      const L0 = def.look || {};
      if (L0.fly && st !== 4) {
        // 地面に影
        b.fillStyle = 'rgba(0,0,0,.25)';
        b.fillRect(sx - 4, y - 1, 9, 2);
        y -= FLY + Math.round(Math.sin(this.t * 4 + id) * 1.5);
      }
      let f = 'w0', mode = '';
      if (st === 0) f = Math.floor(this.t * (3 + def.speed / 35) + id) % 2 ? 'w1' : 'w0';
      if (st === 1 && atk >= 0) { const at = atk / 30; f = at < def.pre ? 'wind' : at < def.pre + 0.25 ? 'hit' : 'w0'; }
      if (st === 3) { y -= 3; mode = Math.floor(this.t * 20) % 2 ? 'flash' : ''; }
      if (st === 4) {
        const sd = this.seen.get(id) || {};
        const p = sd.dieAt != null ? (this.t - sd.dieAt) / C.DIE_TIME : 0.5;
        if (Math.floor(this.t * 16) % 2) return;
        y -= Math.round(p * 8);
        mode = 'flash';
      }
      if (flags & 2 && st !== 4) mode = 'ice';
      const L = L0;
      if (L.shape === 'ghost') y -= 3 + Math.round(Math.sin(this.t * 4 + id) * 1.5);
      const img = NV.Assets.unitImg(def.id, f === 'hit' || f === 'wind' ? 'attack' : 'walk');
      let topY;
      if (img) {
        const cfg = NV.Assets.unitCfg(def.id) || {};
        const fr = cfg.frames || 1;
        const fi = fr > 1 ? Math.floor(this.t * (cfg.fps || 8) + id) % fr : 0;
        const fw = img.width / fr, fh = img.height;
        const h = Math.round(cfg.height || fh);
        const w = Math.round(fw * h / fh);
        const foot = Math.round((cfg.footY || 0) * h);
        b.save();
        b.translate(sx, 0); if (!faceLeft) b.scale(-1, 1);
        b.drawImage(img, fi * fw, 0, fw, fh, -(w >> 1), y - h + foot, w, h);
        b.restore();
        b.fillStyle = team; b.fillRect(sx - 3, y - h - 2, 6, 1);
        topY = y - h;
      } else {
        const s = NV.sprite(def, team, f, mode);
        b.save();
        b.translate(sx, 0); if (!faceLeft) b.scale(-1, 1);
        b.drawImage(s.cv, -Math.round(s.fx), y - s.fy);
        b.restore();
        topY = y - s.bodyH;
      }
      if (st === 4) return;
      if (this.showNames) this._labs.push({ sx, topY, mine, name: def.name, z: zOf(id) });
      if (id === this.selId && Math.floor(this.t * 4) % 2 === 0) {
        const ay = topY - 14;
        b.fillStyle = '#000'; for (let i = 0; i < 5; i++) b.fillRect(sx - 4 + i, ay + i, 9 - i * 2, 1);
        b.fillStyle = '#fcfcfc'; for (let i = 0; i < 4; i++) b.fillRect(sx - 3 + i, ay + i, 7 - i * 2, 1);
      }
      if (hp < 100) {
        b.fillStyle = '#000'; b.fillRect(sx - 6, topY - 4, 12, 3);
        b.fillStyle = hp > 50 ? '#58d854' : hp > 25 ? '#f8b800' : '#f83800';
        b.fillRect(sx - 5, topY - 3, Math.max(1, Math.round(10 * hp / 100)), 1);
      }
      let ix = sx - 8;
      const icon = n => { const ic = NV.icon(n); b.drawImage(ic.cv, ix, topY - 6 - ic.h); ix += ic.w; };
      if (flags & 8) icon('up');
      if (flags & 1) icon('slow');
      if (flags & 2) icon('stop');
      if (flags & 4) icon('weak');
      if (flags & 16) icon('heal');
    }

    drawFx(dt) {
      const b = this.b, P = bgParts(), gy = this.groundV;
      const keep = [];
      for (const f of this.fx) {
        f.t += dt;
        if (f.t >= f.life) continue;
        keep.push(f);
        const p = f.t / f.life;
        const x = this.sxv(this.vx(f.x));
        if (f.k === 'spark') {
          const sp = P.spark[p < 0.5 ? 0 : 1];
          b.drawImage(sp, x - (sp.width >> 1), gy - (f.h || 10) - (sp.height >> 1));
        } else if (f.k === 'arc') {
          const rx = f.w * PX / 2;
          b.fillStyle = (this.t * 30 | 0) % 2 ? F.w : F.Y;
          for (let i = 0; i <= 20; i++) { const a = Math.PI + i / 20 * Math.PI; b.fillRect(Math.round(x + Math.cos(a) * rx), Math.round(gy - 8 + Math.sin(a) * 7 * (1 - p * 0.3)), 2, 1); }
        } else if (f.k === 'smoke') {
          const xx = this.sxv(this.vx(f.x + (f.vx || 0) * f.t / PX * 0.2));
          pcircle(b, xx, gy + f.y + (f.vy || 0) * f.t, f.r * (1 - p * 0.6), f.col);
        } else if (f.k === 'status') {
          pring(b, x, gy - 8, 3 + p * 8, 2 + p * 5, f.col, 2);
        } else if (f.k === 'ring') {
          pring(b, x, gy - 6, 8 + p * 150, 4 + p * 26, f.col);
        } else if (f.k === 'beam') {
          // バカパンの砲撃：自分の城のほうから飛んでくる線
          const fromX = this.sxv(this.vx(C.BASE_X[f.from]));
          b.fillStyle = (this.t * 30 | 0) % 2 ? F.y : F.w;
          const y0 = gy - 40, y1 = gy - 8;
          const n = 30;
          for (let i = 0; i <= n * p * 2 && i <= n; i++) { const q = i / n; b.fillRect(Math.round(lerp(fromX, x, q)), Math.round(lerp(y0, y1, q) - Math.sin(q * Math.PI) * 50), 2, 2); }
        } else if (f.k === 'boom') {
          const r = (f.big ? 8 : 4) + p * (f.big ? 40 : 24);
          pcircle(b, x, gy - 8, r, p < 0.3 ? F.w : p < 0.6 ? F.y : F.O);
          if (p > 0.3) pcircle(b, x, gy - 8, r * 0.55, F.r);
        } else if (f.k === 'coin') {
          const tx = this.moneyPos ? this.moneyPos.x / this.k : this.Wv - 50, ty = this.moneyPos ? this.moneyPos.y / this.k : 10;
          const e = p * p;
          const cx = lerp(x, tx, e), cy = lerp(gy - 14, ty, e) - Math.sin(p * Math.PI) * 24;
          const ic = NV.icon('bean'); b.drawImage(ic.cv, Math.round(cx - 3), Math.round(cy - 3));
        }
      }
      this.fx = keep;
    }

    drawMinimap(vm) {
      const b = this.b, r = this.minimapRect();
      const L = C.FIELD * PX;
      b.fillStyle = '#000'; b.fillRect(r.vx - 2, r.vy - 1, r.vw + 4, 9);
      b.fillStyle = '#0000bc'; b.fillRect(r.vx - 1, r.vy, r.vw + 2, 7);
      const mx = v => Math.round(r.vx + v / L * r.vw);
      const half = this.Wv / 2;
      b.fillStyle = '#3cbcfc';
      const x0 = mx(clamp(this.cam - half, 0, L)), x1 = mx(clamp(this.cam + half, 0, L));
      b.fillRect(x0, r.vy, 1, 7); b.fillRect(x1, r.vy, 1, 7); b.fillRect(x0, r.vy, x1 - x0, 1); b.fillRect(x0, r.vy + 6, x1 - x0, 1);
      for (const u of vm.u) {
        if (u[5] === 4) continue;
        b.fillStyle = u[2] === this.me ? '#a4e4fc' : '#f87858';
        b.fillRect(mx(this.vx(u[3])), r.vy + 3 + (zOf(u[0]) > 0 ? 1 : 0) - (u[2] === this.me ? 1 : 0), 1, 1);
      }
      b.fillStyle = NV.TEAM_COL[1]; b.fillRect(r.vx - 1, r.vy + 1, 2, 5);
      b.fillStyle = NV.TEAM_COL[0]; b.fillRect(r.vx + r.vw - 1, r.vy + 1, 2, 5);
    }

    // タップした場所のキャラ（なければ null）
    pick(x, y, sn) {
      const vx = x / this.k, vy = y / this.k;
      let best = null, bd = 1e9;
      for (const u of sn.u) {
        if (u[5] === 4) continue;
        const def = NV.UNITS[u[1]];
        const sx = this.sxv(this.vx(u[3]));
        const sp = NV.sprite(def, NV.TEAM_COL[0], 'w0');
        const feet = this.groundV + zOf(u[0]) - (def.look && def.look.fly ? FLY : 0);
        const top = feet - sp.bodyH - (def.look && def.look.shape === 'ghost' ? 4 : 0);
        const half = Math.max(7, sp.bodyW / 2) + 3;
        if (vx < sx - half || vx > sx + half || vy < top - 8 || vy > feet + 5) continue;
        const d = Math.abs(vx - sx) + Math.abs(vy - (top + feet) / 2) * 0.5;
        if (d < bd) { bd = d; best = u[0]; }
      }
      return best;
    }

    // ----------------------------------------------- 文字（拡大後の画面）
    text(t, x, y, col, size, align = 'center') {
      const c = this.c, k = this.k;
      c.font = `${size}px ${FONT}`;
      c.textAlign = align; c.textBaseline = 'alphabetic';
      const o = Math.max(1, Math.round(size / 16));
      c.fillStyle = '#000';
      for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [o, o]]) c.fillText(t, x + dx, y + dy);
      c.fillStyle = col; c.fillText(t, x, y);
      void k;
    }

    drawText(vm, dt) {
      const k = this.k, c = this.c;
      const fs = Math.max(12, 8 * k);
      // 城のHP
      for (let s = 0; s < 2; s++) {
        const x = this.sxv(this.vx(C.BASE_X[s]));
        if (x < -30 || x > this.Wv + 30) continue;
        const hp = vm ? vm.b[s] : C.BASE_HP;
        this.text(`${Math.max(0, Math.round(hp))}/${C.BASE_HP}`, x * k, (this._baseTop - 3) * k, '#fcfcfc', fs);
      }
      // なまえ
      if (this.showNames && this._labs) {
        const ns = Math.max(11, Math.round(6 * k));
        const c2 = this.c;
        c2.font = `${ns}px ${FONT}`;
        const rows = [[], [], []];
        const shown = [];
        for (const l of this._labs.sort((p, q) => p.sx - q.sx)) {
          const w = c2.measureText(l.name).width / k + 3;
          const x0 = l.sx - w / 2, x1 = l.sx + w / 2;
          if (shown.some(o => o.name === l.name && o.mine === l.mine && Math.abs(o.sx - l.sx) < w * 0.8)) continue;
          shown.push(l);
          // 重ならない段をさがす（3段まで。入らなければ省略）
          const r = rows.findIndex(row => !row.some(o => x0 < o[1] && x1 > o[0]));
          if (r < 0) continue;
          rows[r].push([x0, x1]);
          // 段をそろえて重ならないように（地面からの高さで決める）
          const base = Math.min(l.topY - 8, this.groundV - 30);
          this.text(l.name, l.sx * k, (base - r * 9) * k, l.mine ? '#a4e4fc' : '#f8b8b0', ns);
        }
      }
      // ポップ
      const keep = [];
      for (const q of this.pop) {
        q.t += dt; if (q.t >= q.life) continue; keep.push(q);
        const p = q.t / q.life;
        if (p > 0.7 && Math.floor(this.t * 16) % 2) continue;
        const x = this.sxv(this.vx(q.x)) * k;
        const rise = q.gold ? Math.min(1, p * 4) * 10 + p * 6 : p * 14;
        const y = (this.groundV - q.y - rise) * k;
        const size = q.gold ? Math.round(fs * 1.5) : fs;
        if (q.gold) {
          const ic = NV.icon('bean');
          c.font = `${size}px ${FONT}`;
          const w = c.measureText(q.text).width;
          c.imageSmoothingEnabled = false;
          const ik = Math.max(2, Math.round(size / 8));
          c.drawImage(ic.cv, x - w / 2 - ic.w * ik - 2, y - size * 0.7, ic.w * ik, ic.h * ik);
          this.text(q.text, x + 2, y, q.col, size);
        } else this.text(q.text, x, y, q.col, size);
      }
      this.pop = keep;
      // Nかいヒット ウィンドウ
      for (const f of this.fx) {
        if (f.k !== 'mhwin') continue;
        const x = this.sxv(this.vx(f.x)) * k;
        const y = (this.groundV - 48) * k;
        const t = `${f.n}かいヒット`;
        c.font = `${fs}px ${FONT}`;
        const w = c.measureText(t).width + fs * 1.2, h = fs * 1.7;
        NV.ffBox(c, x - w / 2, y - h / 2, w, h, k);
        this.text(t, x, y + fs * 0.35, '#fcfcfc', fs);
      }
    }
  }

  // FF3風の青いウィンドウ（キャンバス版）
  NV.ffBox = function (c, x, y, w, h, k) {
    const u = Math.max(1, Math.round(k / 1.5));
    c.fillStyle = '#000'; c.fillRect(x - u, y - u, w + u * 2, h + u * 2);
    c.fillStyle = '#fcfcfc'; c.fillRect(x, y, w, h);
    c.fillStyle = '#000'; c.fillRect(x + u, y + u, w - u * 2, h - u * 2);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#2038ec'); g.addColorStop(1, '#0000a8');
    c.fillStyle = g; c.fillRect(x + u * 2, y + u * 2, w - u * 4, h - u * 4);
  };

  NV.Renderer = Renderer;
})(window);
