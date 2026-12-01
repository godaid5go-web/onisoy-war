/* =========================================================================
 *  ファミコン風ドット絵スプライト（仮グラフィック）
 *  図形を点で塗って黒フチをつける方式なので、キャラを増やしても look を書くだけで絵が出る。
 *  色は NES（ファミコン）のパレットに寄せる。すべて「左向き」。
 * ========================================================================= */
(function (G) {
  const NV = G.NV;

  // ファミコンのパレット（2C02 近似）
  const NES = ['#7c7c7c', '#0000fc', '#0000bc', '#4428bc', '#940084', '#a80020', '#a81000', '#881400', '#503000', '#007800', '#006800', '#005800', '#004058',
    '#bcbcbc', '#0078f8', '#0058f8', '#6844fc', '#d800cc', '#e40058', '#f83800', '#e45c10', '#ac7c00', '#00b800', '#00a800', '#00a844', '#008888',
    '#f8f8f8', '#3cbcfc', '#6888fc', '#9878f8', '#f878f8', '#f85898', '#f87858', '#fca044', '#f8b800', '#b8f818', '#58d854', '#58f898', '#00e8d8', '#787878',
    '#fcfcfc', '#a4e4fc', '#b8b8f8', '#d8b8f8', '#f8b8f8', '#f8a4c0', '#f0d0b0', '#fce0a8', '#f8d878', '#d8f878', '#b8f8b8', '#b8f8d8', '#00fcfc', '#d8d8d8', '#000000'];
  const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const NESRGB = NES.map(hex);
  function snap(h) {
    const [r, g, b] = hex(h);
    let best = NES[0], bd = 1e9;
    NESRGB.forEach((c, i) => { const d = (c[0] - r) ** 2 * 0.3 + (c[1] - g) ** 2 * 0.59 + (c[2] - b) ** 2 * 0.11; if (d < bd) { bd = d; best = NES[i]; } });
    return best;
  }
  function lighten(h, k) { const [r, g, b] = hex(h); return '#' + [r, g, b].map(v => Math.round(v + (255 - v) * k).toString(16).padStart(2, '0')).join(''); }

  const FIXED = {
    k: '#000000', w: '#fcfcfc', g: '#bcbcbc', d: '#7c7c7c', b: '#ac7c00', B: '#503000',
    y: '#f8b800', Y: '#fce0a8', r: '#f83800', R: '#a81000', o: '#fca044', O: '#e45c10',
    l: '#00b800', L: '#005800', c: '#a4e4fc', C: '#3cbcfc', u: '#0078f8', U: '#0000bc',
    p: '#f8b8f8', P: '#f878f8', v: '#d8b8f8', V: '#6844fc', s: '#f0d0b0', G: '#b8f818',
  };
  NV.NES = FIXED;
  NV.TEAM_COL = ['#0078f8', '#f83800'];

  // ------------------------------------------------------------ グリッド
  class Grid {
    constructor(w, h) { this.w = w; this.h = h; this.a = new Array(w * h).fill('.'); }
    get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? '.' : this.a[y * this.w + x]; }
    set(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.a[y * this.w + x] = c; }
    ell(cx, cy, rx, ry, c, shade = true) {
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d > 1) continue;
        let col = c;
        if (shade && c === '1') {
          if (dx * 0.5 + dy * 0.85 > 0.48) col = '2';
          else if (dx < -0.05 && dy < -0.3 && dx + dy < -0.75 && d < 0.8) col = '3';
        }
        this.set(x, y, col);
      }
      return this;
    }
    rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); return this; }
    line(x0, y0, x1, y1, c) {
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let e = dx + dy;
      for (;;) { this.set(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
      return this;
    }
    // 体の部分だけ色を置き換える（バンドなど）
    rowIn(y, c, x0 = 0, x1 = this.w) { for (let x = x0; x < x1; x++) { const v = this.get(x, y); if (v !== '.' && v !== 'k') this.set(x, y, c); } return this; }
    outline(c = 'k') {
      const add = [];
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) !== '.') continue;
        const n = [this.get(x - 1, y), this.get(x + 1, y), this.get(x, y - 1), this.get(x, y + 1)];
        if (n.some(v => v !== '.' && v !== c)) add.push([x, y]);
      }
      for (const [x, y] of add) this.set(x, y, c);
      return this;
    }
    blit(src, ox, oy) { for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) { const v = src.a[y * src.w + x]; if (v !== '.') this.set(ox + x, oy + y, v); } return this; }
    static from(rows) { const g = new Grid(rows[0].length, rows.length); rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.' && ch !== ' ') g.set(x, y, ch); })); return g; }
    rotL() { const g = new Grid(this.h, this.w); for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) g.set(y, this.w - 1 - x, this.get(x, y)); return g; }
  }
  NV.Grid = Grid;

  // ------------------------------------------------------------ 小物（道具）
  const P = rows => Grid.from(rows);
  const PROPS = {
    axe: { g: P(['......', '.ggg..', '.gggb.', '..g.b.', '....b.', '....b.', '....b.', '....b.', '....b.', '......']), grip: [4, 7], swing: true },
    hammer: { g: P(['.......', '.ddddd.', '.ddddd.', '...b...', '...b...', '...b...', '...b...', '...b...', '.......']), grip: [3, 6], swing: true },
    sword: { g: P(['.....', '..w..', '..w..', '..w..', '..w..', '..w..', '.yyy.', '..b..', '.....']), grip: [2, 7], swing: true },
    staff: { g: P(['.....', '.vv..', '.vv..', '..b..', '..b..', '..b..', '..b..', '..b..', '..b..', '.....']), grip: [2, 7], swing: true },
    ice: { g: P(['.....', '..c..', '.cwc.', '..c..', '..b..', '..b..', '..b..', '..b..', '.....']), grip: [2, 6], swing: true },
    flag: { g: P(['........', '.tttttb.', '.ttwttb.', '.tttttb.', '......b.', '......b.', '......b.', '......b.', '......b.', '........']), grip: [6, 7], swing: false },
    shield: { g: P(['.......', '..ggg..', '.ggtgg.', '.gtttg.', '.ggtgg.', '..ggg..', '.......']), grip: [3, 3], swing: false },
    stone: { g: P(['.......', '.ddddd.', '.dgddd.', '.ddddd.', '.dddgd.', '.ddddd.', '.......']), grip: [3, 3], swing: false },
    drum: { g: P(['.......', '.Yrrrr.', '.Yrwrr.', '.Yrrrr.', '.......']), grip: [3, 2], swing: false },
    bag: { g: P(['......', '..b...', '.yyyy.', '.yyyy.', '.yyyy.', '......']), grip: [2, 2], at: 'back' },
    clock: { g: P(['.......', '..www..', '.wwkww.', '.wwkkw.', '.wwwww.', '..www..', '.......']), grip: [3, 3], swing: false },
    basket: { g: P(['.......', '.y.y.y.', '.bbbbb.', '.bbbbb.', '..bbb..', '.......']), grip: [3, 3], swing: false },
    coin: { g: P(['......', '..yy..', '.yyYy.', '.yyyy.', '..yy..', '......']), grip: [3, 5], at: 'head' },
    crown: { g: P(['.......', '.y.y.y.', '.yyyyy.', '.yrrry.', '.......']), grip: [3, 4], at: 'head' },
    leaf: { g: P(['......', '...l..', '..ll..', '.lll..', '.ll...', '..b...', '......']), grip: [2, 5], swing: false },
    fuse: { g: P(['.....', '..o..', '..b..', '.b...', '.....']), grip: [1, 3], at: 'head' },
    cross: { g: P(['.....', '..y..', '.yyy.', '..y..', '..y..', '..y..', '..b..', '..b..', '.....']), grip: [2, 6], swing: true },
    glove: { g: P(['.......', '.rrr...', 'rrrrr..', 'rrrrrw.', 'rrrrr..', '.rrr...', '.......']), grip: [5, 3], swing: true },
    brief: { g: P(['.......', '..BB...', '.bbbbb.', '.bbybb.', '.bbbbb.', '.......']), grip: [3, 1], swing: false },
    ribbon: { g: P(['.......', '.pp.pp.', '.ppPpp.', '.pp.pp.', '.......']), grip: [3, 3], at: 'head' },
    flame: { g: P(['........', '...y....', '..yo..y.', '..oro.o.', '.orrroo.', '.orRro..', '........']), grip: [4, 6], at: 'head' },
  };
  for (const k in PROPS) {
    const p = PROPS[k];
    p.g.outline();
    if (p.swing) { p.s = p.g.rotL(); p.sgrip = [p.grip[1], p.g.w - 1 - p.grip[0]]; }
  }

  // ------------------------------------------------------------ 体の形
  // 返り値: { g: Grid, hand:[x,y], head:[x,y], back:[x,y] }
  // f: 'w0' | 'w1' | 'wind' | 'hit'
  const SHAPES = {
    bean(f) {
      const g = new Grid(16, 17);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 8 + lean;
      g.ell(cx, 7.5, 6.4, 5.6, '1');
      g.rowIn(4, 't'); g.set(cx + 6, 4, 't'); g.set(cx + 7, 5, 't');
      g.outline();
      g.set(cx - 4, 7, 'k'); g.set(cx - 4, 8, 'k'); g.set(cx - 1, 7, 'k'); g.set(cx - 1, 8, 'k');
      g.set(cx - 3, 10, 'k'); g.set(cx - 2, 10, 'k');
      legs(g, cx, 14, f, 3);
      return { g, hand: [cx - 6, 9], head: [cx, 1], back: [cx + 6, 7], eyes: [[cx - 4, 7], [cx - 1, 7]] };
    },
    beanS(f) {
      const g = new Grid(12, 13);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 6 + lean;
      g.ell(cx, 5.5, 4.8, 4.4, '1');
      g.rowIn(3, 't'); g.set(cx + 5, 3, 't');
      g.outline();
      g.set(cx - 3, 5, 'k'); g.set(cx - 1, 5, 'k'); g.set(cx - 2, 7, 'k');
      legs(g, cx, 11, f, 2);
      return { g, hand: [cx - 4, 7], head: [cx, 0], back: [cx + 4, 5] };
    },
    wall(f) {
      const g = new Grid(20, 21);
      const lean = f === 'hit' ? -1 : 0;
      const cx = 10 + lean;
      g.ell(cx, 9.5, 8.4, 8, '1');
      g.rowIn(4, 't'); g.rowIn(5, 't');
      g.outline();
      for (const [x, y] of [[cx - 5, 8], [cx - 5, 9], [cx - 1, 8], [cx - 1, 9], [cx - 3, 12], [cx - 2, 12]]) g.set(x, y, 'k');
      legs(g, cx, 18, f, 4);
      return { g, hand: [cx - 8, 12], head: [cx, 1], back: [cx + 8, 9], eyes: [[cx - 5, 8], [cx - 1, 8]] };
    },
    oni(f) {
      const g = new Grid(16, 19);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 8 + lean;
      g.ell(cx, 9.5, 6.4, 5.6, '1');
      g.set(cx - 4, 2, 'Y'); g.set(cx - 4, 3, 'Y'); g.set(cx - 3, 3, 'Y');
      g.set(cx + 3, 2, 'Y'); g.set(cx + 3, 3, 'Y'); g.set(cx + 2, 3, 'Y');
      g.rowIn(6, 't');
      g.outline();
      g.set(cx - 4, 9, 'k'); g.set(cx - 4, 10, 'k'); g.set(cx - 1, 9, 'k'); g.set(cx - 1, 10, 'k');
      g.set(cx - 3, 12, 'k'); g.set(cx - 2, 12, 'k'); g.set(cx - 3, 13, 'w');
      legs(g, cx, 16, f, 3);
      return { g, hand: [cx - 6, 11], head: [cx, 3], back: [cx + 6, 9], eyes: [[cx - 4, 9], [cx - 1, 9]] };
    },
    tall(f) {
      const g = new Grid(16, 34);
      const a = f === 'w0' ? 2 : f === 'w1' ? -2 : 0;
      const lean = f === 'hit' ? -1 : 0;
      g.line(6 + lean, 10, 5 + a, 31, '2'); g.line(10 + lean, 10, 11 - a, 31, '2');
      g.ell(8 + lean, 6, 5.6, 5, '1');
      g.rowIn(3, 't');
      g.outline();
      g.set(5 + lean, 6, 'k'); g.set(8 + lean, 6, 'k'); g.set(6 + lean, 8, 'k');
      g.rect(3 + a, 32, 3, 1, 'k'); g.rect(10 - a, 32, 3, 1, 'k');
      return { g, hand: [3, 7], head: [8, 0], back: [13, 6] };
    },
    quad(f) {
      const g = new Grid(26, 17);
      const lean = f === 'hit' ? -1 : 0;
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      for (const [x, ph] of [[9, 1], [12, -1], [18, 1], [21, -1]]) g.line(x + lean, 9, x + lean + a * ph * 2, 15, '1');
      g.ell(15 + lean, 7, 8.6, 4.6, '1');
      g.ell(17 + lean, 6, 2.5, 1.8, '2', false); g.ell(12 + lean, 8, 1.6, 1.4, '2', false);
      g.ell(6 + lean, 5, 3.8, 3.4, '1');
      g.rect(2 + lean, 5, 3, 3, 'p');
      g.set(7 + lean, 1, 'Y'); g.set(8 + lean, 0, 'Y');
      g.rect(9 + lean, 3, 2, 6, 't');
      g.outline();
      g.set(5 + lean, 4, 'k');
      return { g, hand: [3, 6], head: [6, 1], back: [20, 4] };
    },
    unicorn(f) {
      const g = new Grid(30, 23);
      const lean = f === 'hit' ? -2 : f === 'wind' ? 1 : 0;
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      for (const [x, ph] of [[11, 1], [14, -1], [20, 1], [23, -1]]) g.line(x + lean, 16, x + lean + a * ph * 2, 21, '1');
      g.ell(17 + lean, 13, 8.6, 4.8, '1');
      g.line(8 + lean, 7, 11 + lean, 12, '1'); g.line(9 + lean, 7, 12 + lean, 12, '1'); g.line(10 + lean, 7, 13 + lean, 11, '1');
      g.ell(6 + lean, 7, 4, 3.2, '1');
      g.rect(1 + lean, 7, 3, 2, 'p');
      // ツノ
      g.line(6 + lean, 4, 3 + lean, 0, 'y');
      // たてがみ（にじ色）
      [['r', 10, 4], ['y', 11, 5], ['l', 12, 7], ['u', 13, 9], ['V', 14, 10]].forEach(([c, x, y]) => { g.set(x + lean, y, c); g.set(x + lean + 1, y, c); });
      // しっぽ
      [['r', 26, 10], ['y', 27, 11], ['l', 27, 12], ['u', 28, 13], ['V', 28, 14]].forEach(([c, x, y]) => { g.set(x + lean, y, c); g.set(x + lean + 1, y, c); });
      g.rect(10 + lean, 9, 2, 4, 't');
      g.outline();
      g.set(5 + lean, 6, 'k');
      return { g, hand: [2, 6], head: [6, 1], back: [22, 9] };
    },
    monkey(f) {
      const g = new Grid(38, 50);
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      g.line(29, 36, 34, 30, '2'); g.line(34, 30, 34, 23, '2'); g.line(34, 23, 32, 21, '2');
      g.ell(14 + a, 43, 4.2, 5, '1'); g.ell(23 - a, 43, 4.2, 5, '1');
      g.ell(19, 30, 11, 12.5, '1');
      g.ell(17, 33, 6, 7.5, 'Y', false);
      g.ell(24, 11, 2.8, 3.2, 's', false);
      g.ell(16, 12, 8.4, 7.6, '1');
      g.ell(14, 14, 5.8, 4.6, 's', false);
      g.rowIn(6, 't', 8, 25);
      if (f === 'wind') g.ell(8, 17, 3.6, 8.5, '1');
      else if (f === 'hit') g.ell(5, 31, 8.5, 3.6, '1');
      else g.ell(9, 30, 3.8, 10, '1');
      g.outline();
      g.rect(11, 12, 1, 2, 'k'); g.rect(15, 12, 1, 2, 'k');
      g.rect(11, 17, 5, 1, 'k'); g.set(12, 15, 'k'); g.set(14, 15, 'k');
      g.rect(10 + a, 48, 8, 1, 'k'); g.rect(19 - a, 48, 8, 1, 'k');
      return { g, hand: [6, 30], head: [16, 3], back: [29, 26] };
    },
    broco(f) { return brocoGen(f, 1); },
    brocoL(f) { return brocoGen(f, 1.35); },
    crabbox(f) {
      const g = new Grid(20, 17);
      const lean = f === 'hit' ? -1 : 0;
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      for (let i = 0; i < 3; i++) { g.line(6 + i * 3, 12, 5 + i * 3 + a * (i % 2 ? 1 : -1), 15, '2'); }
      g.rect(5 + lean, 4, 11, 9, '1'); g.set(5 + lean, 4, '.'); g.set(15 + lean, 4, '.');
      g.rect(6 + lean, 11, 9, 1, '2'); g.rect(14 + lean, 5, 1, 6, '2');
      const up = f === 'wind' ? -2 : f === 'hit' ? 1 : 0;
      g.ell(2.5 + lean, 7 + up, 2.6, 2.2, '1'); g.set(1 + lean, 7 + up, '.'); g.set(0 + lean, 7 + up, '.');
      g.line(4 + lean, 9, 3 + lean, 8 + up, '1');
      g.ell(17.5 + lean, 9, 1.8, 1.6, '1');
      g.line(8 + lean, 3, 8 + lean, 1, '2'); g.line(12 + lean, 3, 12 + lean, 1, '2');
      g.rowIn(6, 't', 5, 16);
      g.outline();
      g.set(8 + lean, 0, 'w'); g.set(12 + lean, 0, 'w');
      g.rect(9 + lean, 4, 3, 1, 'k');
      g.set(8 + lean, 8, 'k'); g.set(11 + lean, 8, 'k'); g.set(9 + lean, 10, 'k'); g.set(10 + lean, 10, 'k');
      return { g, hand: [2, 7], head: [10, 0], back: [16, 7] };
    },
    shark(f) { return sharkGen(f, 1); },
    sharkL(f) { return sharkGen(f, 1.4); },
    sharkman(f) {
      const g = new Grid(18, 23);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      g.line(7, 15, 6 + a, 21, '2'); g.line(10, 15, 11 - a, 21, '2');
      g.rect(6 + lean, 9, 6, 7, '1');
      g.rect(6 + lean, 13, 6, 1, 't');
      g.line(6 + lean, 10, 3 + lean + (f === 'hit' ? -2 : 0), 13 + (f === 'wind' ? -3 : 0), '1');
      g.ell(8 + lean, 5.5, 5.2, 3.6, '1');
      g.rect(2 + lean, 6, 4, 2, '1');
      g.rect(7 + lean, 0, 2, 3, 'r'); g.rect(9 + lean, 1, 2, 2, 'r'); g.rect(11 + lean, 2, 1, 2, 'r');
      g.outline();
      g.set(5 + lean, 4, 'k');
      g.rect(2 + lean, 7, 4, 1, 'k'); g.set(3 + lean, 6, 'w'); g.set(5 + lean, 6, 'w');
      g.rect(5 + a, 22, 3, 1, 'k'); g.rect(10 - a, 22, 3, 1, 'k');
      return { g, hand: [3, 12], head: [8, 0], back: [12, 10] };
    },
    owl(f) {
      const g = new Grid(20, 19);
      const big = f === 'wind' || f === 'hit' ? 2 : 0;
      g.ell(10, 9, 6.5 + big, 6.5 + big, '1');
      g.ell(9, 11, 4 + big * 0.6, 3.6 + big * 0.6, '2', false);
      g.set(5 - big, 2 - big, '1'); g.set(6 - big, 3 - big, '1'); g.set(14 + big, 2 - big, '1'); g.set(13 + big, 3 - big, '1');
      g.rowIn(5, 't');
      g.outline();
      g.ell(7, 7.5, 1.8, 1.8, 'w', false); g.ell(11.5, 7.5, 1.8, 1.8, 'w', false);
      g.set(6, 7, 'k'); g.set(11, 7, 'k');
      g.set(9, 9, 'o'); g.set(9, 10, 'o');
      g.set(8, 16 + big, 'o'); g.set(11, 16 + big, 'o');
      return { g, hand: [4, 10], head: [10, 1], back: [16, 9] };
    },
    human(f, L) {
      const g = new Grid(14, 23);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      g.line(6, 15, 5 + a, 20, 'd'); g.line(8, 15, 9 - a, 20, 'd');
      g.rect(4 + lean, 9, 6, 7, '2');
      g.rect(4 + lean, 14, 6, 1, 't');
      g.line(4 + lean, 10, 2 + lean + (f === 'hit' ? -2 : 0), 13 + (f === 'wind' ? -3 : 0), '2');
      g.ell(7 + lean, 5, 4, 4, '1');
      if (L && L.cap) { g.rect(3 + lean, 1, 8, 2, 'k'); g.rect(1 + lean, 3, 5, 1, 'k'); }
      else g.rect(4 + lean, 1, 7, 2, 'B');
      if (L && L.face === 'mustache') { g.set(6 + lean, 10, 'r'); g.set(6 + lean, 11, 'r'); g.set(6 + lean, 12, 'r'); }
      g.outline();
      g.rect(4 + a, 21, 3, 1, 'k'); g.rect(8 - a, 21, 3, 1, 'k');
      return { g, hand: [2, 13], head: [7, 0], back: [10, 10], eyes: [[4 + lean, 5], [7 + lean, 5]] };
    },
    bread(f) {
      const g = new Grid(46, 33);
      const lean = f === 'hit' ? -1 : 0;
      g.rect(4 + lean, 12, 38, 16, '1');
      g.ell(23 + lean, 13, 20, 10, '2');
      g.ell(23 + lean, 14, 18.5, 8.5, '1', false);
      g.ell(23 + lean, 9, 17, 6, '2', false);
      for (const x of [13, 21, 29, 36]) g.line(x + lean, 5, x - 3 + lean, 10, 'Y');
      g.rowIn(26, 't', 4, 42);
      g.ell(2 + lean, 22, 2, 3, '1');
      g.outline();
      g.rect(11 + lean, 17, 2, 3, 'k'); g.rect(17 + lean, 17, 2, 3, 'k');
      g.rect(12 + lean, 22, 5, 1, 'k'); g.set(11 + lean, 21, 'k'); g.set(17 + lean, 21, 'k');
      g.rect(9 + lean, 31, 5, 1, 'k'); g.rect(32 + lean, 31, 5, 1, 'k');
      g.rect(10 + lean, 29, 3, 2, 'B'); g.rect(33 + lean, 29, 3, 2, 'B');
      return { g, hand: [3, 22], head: [23, 3], back: [40, 18] };
    },
    cherry(f) {
      const g = new Grid(18, 21);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 9 + lean;
      g.rect(cx - 3, 10, 6, 6, 'Y');
      g.line(cx - 3, 5, cx, 1, 'L'); g.line(cx + 3, 4, cx, 1, 'L');
      g.rect(cx, 0, 3, 1, 'l');
      g.ell(cx - 3, 7.5, 3.6, 3.4, '1');
      g.ell(cx + 3.5, 7, 3.6, 3.4, '1');
      g.rowIn(11, 't', cx - 3, cx + 3);
      g.outline();
      g.set(cx - 2, 13, 'k'); g.set(cx + 1, 13, 'k');
      legs(g, cx, 17, f, 2);
      return { g, hand: [cx - 5, 12], head: [cx, 0], back: [cx + 5, 10] };
    },
    monkeyS(f) {
      const g = new Grid(17, 18);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 8 + lean;
      g.line(cx + 5, 12, cx + 7, 9, '2'); g.line(cx + 7, 9, cx + 7, 7, '2');
      g.ell(cx + 0.5, 11, 4.6, 4, '1');
      g.ell(cx + 4.5, 4.5, 1.6, 1.8, 's', false);
      g.ell(cx, 5.5, 4.4, 4, '1');
      g.ell(cx - 1, 6.5, 3, 2.6, 's', false);
      g.rowIn(2, 't', cx - 4, cx + 5);
      g.outline();
      g.set(cx - 2, 7, 'k');
      legs(g, cx, 15, f, 2);
      return { g, hand: [cx - 4, 11], head: [cx, 1], back: [cx + 4, 9], eyes: [[cx - 3, 5], [cx, 5]] };
    },
    safe(f) {
      const g = new Grid(16, 17);
      const lean = f === 'hit' ? -1 : 0;
      g.rect(2 + lean, 2, 12, 11, '1');
      g.rect(3 + lean, 3, 10, 9, '2');
      g.rect(4 + lean, 4, 8, 7, '1');
      g.rowIn(3, 't', 3, 13);
      g.outline();
      g.ell(9.5 + lean, 8.5, 1.8, 1.8, 'w', false); g.set(9 + lean, 7, 'k');
      g.rect(12 + lean, 6, 1, 4, 'd');
      g.set(5 + lean, 6, 'k'); g.set(7 + lean, 6, 'k');
      legs(g, 8 + lean, 14, f, 3);
      return { g, hand: [2, 8], head: [8, 1], back: [14, 7] };
    },
    ghost(f, L) {
      const g = new Grid(16, 18);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 8 + lean;
      g.ell(cx, 7, 6, 5.8, '1');
      if (L && L.horns) { g.set(cx - 4, 0, 'Y'); g.set(cx - 4, 1, 'Y'); g.set(cx - 3, 1, 'Y'); g.set(cx + 3, 0, 'Y'); g.set(cx + 3, 1, 'Y'); g.set(cx + 2, 1, 'Y'); }
      g.rect(cx - 6, 7, 12, 7, '1');
      for (let x = cx - 6; x < cx + 6; x++) if ((x + (f === 'w1' ? 1 : 0)) % 3 === 0) g.set(x, 13, '.');
      for (let x = cx - 6; x < cx + 6; x++) g.set(x, 12, g.get(x, 12) === '1' && x > cx + 1 ? '2' : g.get(x, 12));
      g.rowIn(3, 't');
      g.outline();
      g.set(cx - 4, 6, 'k'); g.set(cx - 4, 7, 'k'); g.set(cx - 1, 6, 'k'); g.set(cx - 1, 7, 'k');
      g.rect(cx - 3, 9, 2, 2, 'k');
      return { g, hand: [cx - 6, 8], head: [cx, 0], back: [cx + 6, 6] };
    },
    box(f) {
      const g = new Grid(18, 15);
      const lean = f === 'hit' ? -1 : 0;
      g.rect(3 + lean, 2, 12, 9, '1'); g.set(3 + lean, 2, '.'); g.set(14 + lean, 2, '.'); g.set(3 + lean, 10, '.'); g.set(14 + lean, 10, '.');
      g.rect(4 + lean, 9, 10, 1, '2'); g.rect(13 + lean, 3, 1, 7, '2');
      g.rect(1 + lean, 5, 2, 3, 'p');
      g.rowIn(4, 't');
      g.outline();
      g.rect(7 + lean, 2, 4, 1, 'k');
      g.set(5 + lean, 6, 'k'); g.set(8 + lean, 6, 'k');
      legs(g, 9 + lean, 12, f, 4);
      return { g, hand: [2, 8], head: [9, 1], back: [15, 6] };
    },
    crab(f) {
      const g = new Grid(34, 23);
      const lean = f === 'hit' ? -1 : 0;
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      for (let i = 0; i < 3; i++) {
        g.line(13 + i * 3, 15, 10 + i * 3 + a * (i % 2 ? 1 : -1), 21, '2');
        g.line(21 + i * 3, 15, 24 + i * 3 - a * (i % 2 ? 1 : -1), 21, '2');
      }
      g.ell(19 + lean, 12, 10.5, 6, '1');
      for (const [x, y] of [[15, 11], [21, 9], [24, 13], [18, 14]]) g.ell(x + lean, y, 1.6, 1.2, '2', false);
      g.rowIn(8, 't');
      // ハサミ
      const up = f === 'wind' ? -2 : f === 'hit' ? 1 : 0;
      g.line(10 + lean, 12, 7 + lean, 11 + up, '1');
      g.ell(4.5 + lean, 10 + up, 4.2, 3, '1');
      g.rect(1 + lean, 10 + up, 3, 1, '.');
      // 目の棒
      g.line(14 + lean, 6, 14 + lean, 2, '2'); g.line(18 + lean, 6, 18 + lean, 2, '2');
      g.outline();
      g.set(14 + lean, 1, 'w'); g.set(18 + lean, 1, 'w'); g.set(14 + lean, 0, 'k'); g.set(18 + lean, 0, 'k');
      return { g, hand: [3, 10], head: [16, 0], back: [28, 10] };
    },
    giant(f) {
      const g = new Grid(34, 50);
      const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
      g.rect(11 + a, 36, 5, 12, '2'); g.rect(19 - a, 36, 5, 12, '2');
      g.ell(17, 25, 10.5, 12.5, '1');
      g.ell(15, 9, 6.6, 6, '1');
      for (const [x, y] of [[22, 20], [12, 31], [21, 32]]) g.ell(x, y, 2.4, 1.4, 'l', false);
      g.rowIn(5, 't');
      // 腕
      if (f === 'wind') g.ell(9, 14, 3.6, 8, '1');
      else if (f === 'hit') g.ell(5, 30, 7.5, 3.4, '1');
      else g.ell(8, 26, 3.6, 9, '1');
      g.outline();
      g.rect(11, 9, 1, 2, 'k'); g.rect(15, 9, 1, 2, 'k'); g.rect(11, 13, 4, 1, 'k');
      g.rect(10 + a, 48, 7, 1, 'k'); g.rect(18 - a, 48, 7, 1, 'k');
      return { g, hand: [6, 30], head: [15, 2], back: [26, 22] };
    },
    bird(f) {
      const g = new Grid(22, 19);
      const fl = f === 'w0' ? -1 : f === 'w1' ? 1 : 0;
      const lean = f === 'hit' ? -1 : 0;
      g.ell(13 + lean, 4 + fl, 2.4, 4, '2', false);
      g.ell(11 + lean, 10, 6.6, 5.6, '1');
      g.ell(17 + lean, 8 - fl, 4.2, 2.4, '2', false);
      g.ell(16 + lean, 14 + fl, 3.4, 2.2, '2', false);
      g.rowIn(7, 't', 0, 15 + lean);
      g.rect(2 + lean, 10, 3, 1, 'o'); g.set(3 + lean, 11, 'o');
      g.outline();
      g.set(7 + lean, 8, 'k'); g.set(7 + lean, 9, 'k');
      g.set(10, 16, 'o'); g.set(12, 16, 'o'); g.set(10, 17, 'k'); g.set(12, 17, 'k');
      return { g, hand: [4, 10], head: [11, 3], back: [18, 10] };
    },
    birdL(f) {
      const g = new Grid(30, 26);
      const fl = f === 'w0' ? -2 : f === 'w1' ? 2 : 0;
      const lean = f === 'hit' ? -1 : 0;
      const wing = (cx, cy, rx, ry) => { g.ell(cx, cy, rx, ry, 'r', false); g.ell(cx, cy, rx * 0.75, ry * 0.75, 'y', false); g.ell(cx, cy, rx * 0.5, ry * 0.5, 'l', false); g.ell(cx, cy, rx * 0.25, ry * 0.3, 'u', false); };
      wing(18 + lean, 6 + fl, 3.6, 6);
      g.ell(15 + lean, 14, 9, 7.6, '1');
      wing(24 + lean, 11 - fl, 6, 3.4);
      wing(22 + lean, 20 + fl, 5, 3);
      g.rowIn(10, 't', 0, 21 + lean);
      g.rect(2 + lean, 14, 5, 2, 'o'); g.rect(3 + lean, 16, 2, 1, 'o');
      g.outline();
      g.rect(9 + lean, 11, 1, 2, 'k'); g.set(10 + lean, 11, 'w');
      g.set(14, 23, 'o'); g.set(17, 23, 'o'); g.set(14, 24, 'k'); g.set(17, 24, 'k');
      return { g, hand: [5, 14], head: [15, 5], back: [24, 14] };
    },
    mush(f) {
      const g = new Grid(18, 19);
      const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
      const cx = 9 + lean;
      g.rect(cx - 3, 8, 6, 7, 'Y');
      g.ell(cx, 8, 8, 6, '1');
      g.rect(cx - 8, 8, 17, 6, '.');
      g.rect(cx - 3, 8, 6, 7, 'Y');
      for (const [x, y] of [[cx - 4, 4], [cx + 1, 3], [cx + 4, 6]]) { g.set(x, y, 'w'); g.set(x + 1, y, 'w'); }
      g.rowIn(8, 't');
      g.outline();
      g.set(cx - 2, 10, 'k'); g.set(cx + 1, 10, 'k'); g.set(cx - 1, 12, 'k');
      legs(g, cx, 16, f, 2);
      return { g, hand: [cx - 4, 11], head: [cx, 1], back: [cx + 4, 10] };
    },
  };

  function brocoGen(f, k) {
    const W = Math.round(17 * k), H = Math.round(19 * k);
    const g = new Grid(W, H);
    const lean = f === 'hit' ? -1 : f === 'wind' ? 1 : 0;
    const cx = W / 2 + lean;
    const sy = Math.round(10 * k);
    g.rect(Math.round(cx - 3 * k), sy, Math.round(6 * k), Math.round(5 * k), 'G');
    for (const [dx, dy, r, c] of [[-4, 6, 3.2, '1'], [0, 4.5, 3.6, '1'], [4, 6, 3.2, '2'], [-2, 8, 3, '2'], [2.5, 8.2, 3, '1']]) g.ell(cx + dx * k, dy * k, r * k, r * 0.9 * k, c, false);
    g.rowIn(sy, 't', Math.round(cx - 3 * k), Math.round(cx + 3 * k));
    g.outline();
    g.set(cx - 2 * k, sy + 2 * k, 'k'); g.set(cx + 1 * k, sy + 2 * k, 'k');
    legs(g, Math.round(cx), sy + Math.round(5 * k) + 1, f, Math.round(2 * k));
    return { g, hand: [Math.round(cx - 4 * k), sy + 2], head: [Math.round(cx), 1], back: [Math.round(cx + 4 * k), sy], eyes: [[Math.round(cx - 2 * k), sy + Math.round(2 * k)], [Math.round(cx + k), sy + Math.round(2 * k)]] };
  }
  function sharkGen(f, k) {
    const W = Math.round(26 * k), H = Math.round(17 * k);
    const g = new Grid(W, H);
    const lean = f === 'hit' ? -1 : 0;
    const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
    const X = v => Math.round(v * k) + lean, Y = v => Math.round(v * k);
    g.line(X(10), Y(12), X(10) + a, Y(16), '2'); g.line(X(16), Y(12), X(16) - a, Y(16), '2');
    g.ell(X(12), Y(8.5), 9.5 * k, 4.6 * k, '1');
    g.ell(X(11), Y(10.5), 6.5 * k, 2 * k, 'w', false);
    for (let i = 0; i < Math.round(4 * k); i++) g.line(X(13) + i, Y(4) - i, X(13) + i, Y(5), '1');
    for (let i = 0; i < Math.round(4 * k); i++) g.line(X(21) + i, Y(8) - i - 1, X(21) + i, Y(9) + i, '1');
    g.rect(X(8), Y(4.5), Math.max(2, Math.round(2 * k)), Y(7.5), 't');
    g.outline();
    g.set(X(5), Y(7), 'k');
    g.rect(X(3), Y(10), Math.round(4 * k), 1, 'k');
    for (let i = 0; i < Math.round(4 * k); i += 2) g.set(X(3) + i, Y(10) - 1, 'w');
    return { g, hand: [X(3), Y(10)], head: [X(12), Y(3)], back: [X(16), Y(5)] };
  }

  // 顔の小物（サングラス・メガネ）
  function face(body, kind) {
    const e = body.eyes; if (!e || !kind) return;
    const g = body.g;
    const x0 = Math.min(e[0][0], e[1][0]), x1 = Math.max(e[0][0], e[1][0]), y = e[0][1];
    if (kind === 'sunglasses') {
      g.rect(x0 - 1, y, x1 - x0 + 3, 2, 'k');
      g.set(x0, y, 'w');
    } else if (kind === 'mustache') {
      g.rect(x0 - 1, y + 2, x1 - x0 + 3, 1, 'k'); g.set(x0 - 2, y + 3, 'k'); g.set(x1 + 2, y + 3, 'k');
    } else if (kind === 'megane') {
      for (const [ex, ey] of e) { g.rect(ex - 1, ey - 1, 3, 1, 'k'); g.rect(ex - 1, ey + 2, 3, 1, 'k'); g.set(ex - 1, ey, 'k'); g.set(ex - 1, ey + 1, 'k'); g.set(ex + 1, ey, 'k'); g.set(ex + 1, ey + 1, 'k'); g.set(ex, ey, 'w'); g.set(ex, ey + 1, 'k'); }
    }
  }

  function legs(g, cx, y, f, spread) {
    const a = f === 'w0' ? 1 : f === 'w1' ? -1 : 0;
    const l = cx - spread, r = cx + spread - 1;
    g.set(l, y, 'k'); g.set(r, y, 'k');
    g.set(l - a, y + 1, 'k'); g.set(r + a, y + 1, 'k');
    g.set(l - a - 1, y + 2, 'k'); g.set(l - a, y + 2, 'k');
    g.set(r + a, y + 2, 'k'); g.set(r + a + 1, y + 2, 'k');
  }

  function shapeOf(def) {
    const L = def.look || {};
    let s = L.shape || 'bean';
    if (s === 'bean' && (L.size || 1) < 0.85) s = 'beanS';
    if (s === 'bird' && (L.size || 1) > 1.2) s = 'birdL';
    if (s === 'broco' && (L.size || 1) > 1.25) s = 'brocoL';
    if (s === 'shark' && (L.size || 1) > 1.3) s = 'sharkL';
    if (!SHAPES[s]) s = 'bean';
    return s;
  }

  // 1キャラ1フレームのグリッド（小物込み）
  function build(def, f) {
    const L = def.look || {};
    const body = SHAPES[shapeOf(def)](f, L);
    face(body, L.face);
    const prop = PROPS[L.prop];
    if (!prop) return body;
    const pad = 10;
    const g = new Grid(body.g.w + pad * 2, body.g.h + pad);
    g.blit(body.g, pad, pad);
    const at = prop.at || 'hand';
    const anchor = at === 'head' ? body.head : at === 'back' ? body.back : body.hand;
    const striking = f === 'hit' && prop.swing;
    const pg = striking ? prop.s : prop.g;
    const gr = striking ? prop.sgrip : prop.grip;
    let ox = anchor[0] + pad - gr[0], oy = anchor[1] + pad - gr[1];
    if (at === 'head') oy -= 2;
    if (f === 'wind' && prop.swing) oy -= 2;
    const front = new Grid(g.w, g.h);
    front.blit(pg, ox, oy);
    if (at === 'back') { const bg = new Grid(g.w, g.h); bg.blit(front, 0, 0); bg.blit(body.g, pad, pad); return { g: bg, pad }; }
    g.blit(front, 0, 0);
    return { g, pad };
  }

  // パレット
  function paletteFor(def, team, mode) {
    const L = def.look || {};
    const c1 = snap(L.color || '#f2d27a');
    const c2 = snap(L.color2 || '#c99a3a');
    const pal = Object.assign({}, FIXED, { 1: c1, 2: c2 === c1 ? snap(lighten(c1, -0.3)) : c2, 3: snap(lighten(c1, 0.55)), t: team });
    if (mode === 'flash') for (const k in pal) if (k !== 'k') pal[k] = '#fcfcfc';
    if (mode === 'ice') for (const k in pal) if (k !== 'k') pal[k] = k === 't' ? team : '#a4e4fc';
    return pal;
  }

  function toCanvas(g, pal) {
    const cv = document.createElement('canvas');
    cv.width = g.w; cv.height = g.h;
    const c = cv.getContext('2d');
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const v = g.a[y * g.w + x];
      if (v === '.') continue;
      c.fillStyle = pal[v] || '#ff00ff';
      c.fillRect(x, y, 1, 1);
    }
    return cv;
  }

  // 足元の位置（キャンバス内の座標）
  const cache = new Map();
  NV.sprite = function (def, team, f, mode = '') {
    const key = def.id + '|' + team + '|' + f + '|' + mode;
    let s = cache.get(key);
    if (s) return s;
    const b = build(def, f);
    const g = b.g;
    // 足元 = いちばん下の行、中央は本体の中心
    const body = SHAPES[shapeOf(def)]('w0', def.look || {}).g;
    const pad = b.pad || 0;
    s = { cv: toCanvas(g, paletteFor(def, team, mode)), fx: pad + body.w / 2, fy: (b.pad ? pad : 0) + body.h, w: g.w, h: g.h, bodyH: body.h, bodyW: body.w };
    cache.set(key, s);
    return s;
  };

  // ------------------------------------------------------------ 本拠地
  const baseCache = new Map();
  NV.baseSprite = function (team) {
    if (baseCache.has(team)) return baseCache.get(team);
    const g = new Grid(56, 74);
    // 石垣
    for (let y = 52; y < 74; y++) { const inset = Math.floor((y - 52) * -0.3 + 7); g.rect(inset, y, 56 - inset * 2, 1, 'd'); }
    for (let y = 55; y < 74; y += 4) for (let x = (y % 8 ? 6 : 10); x < 50; x += 8) g.set(x, y, 'g');
    // 建物
    g.rect(12, 30, 32, 22, 'w');
    g.rect(24, 40, 8, 12, 'B');
    g.rect(15, 34, 4, 4, 'k'); g.rect(37, 34, 4, 4, 'k');
    // 屋根
    for (let i = 0; i < 9; i++) g.rect(6 + i, 30 - i, 44 - i * 2, 1, 't');
    for (let i = 0; i < 8; i++) g.rect(15 + i, 20 - i, 26 - i * 2, 1, 't');
    g.rect(14, 21, 28, 1, 'w');
    g.ell(28, 16, 4, 3, 'y', false);
    // 旗
    g.line(28, 12, 28, 2, 'B');
    g.rect(21, 2, 7, 5, 't');
    g.outline();
    // 影の線
    g.rect(12, 51, 32, 1, 'k');
    const pal = Object.assign({}, FIXED, { t: team });
    const s = { cv: toCanvas(g, pal), w: g.w, h: g.h };
    baseCache.set(team, s);
    return s;
  };

  // 小さなアイコン
  const ICONS = {
    bean: P(['.......', '..yyy..', '.yyYyy.', '.yyyyy.', '..yyy..', '.......']),
    up: P(['.....', '..r..', '.rrr.', '..r..', '..r..', '.....']),
    slow: P(['......', '.vvv..', '.v.v..', '.vvvV.', '.VVVVV', '......']),
    stop: P(['.....', '.ccc.', '.cwc.', '.ccc.', '.....']),
    weak: P(['.....', '..V..', '..V..', '.VVV.', '..V..', '.....']),
    heal: P(['.....', '..l..', '.lll.', '..l..', '.....']),
  };
  for (const k in ICONS) ICONS[k].outline();
  const iconCache = {};
  NV.icon = function (name) {
    if (!iconCache[name]) { const g = ICONS[name]; iconCache[name] = { cv: toCanvas(g, FIXED), w: g.w, h: g.h }; }
    return iconCache[name];
  };

  // DOM 用アイコン（ドットを整数倍に拡大）
  NV.portrait = function (def, size = 64, teamIdx = 0) {
    const img = NV.Assets && NV.Assets.unitImg(def.id, 'icon');
    const cv = document.createElement('canvas');
    cv.className = 'px';
    if (img) {
      cv.width = cv.height = size;
      const c = cv.getContext('2d');
      c.imageSmoothingEnabled = false;
      const cfg = NV.Assets.unitCfg(def.id) || {};
      const fr = cfg.icon ? 1 : (cfg.frames || 1);
      const sw = img.width / fr, sh = img.height;
      const k = Math.min(size / sw, size / sh);
      c.drawImage(img, 0, 0, sw, sh, (size - sw * k) / 2, (size - sh * k) / 2, sw * k, sh * k);
      return cv;
    }
    const sp = NV.sprite(def, NV.TEAM_COL[teamIdx], 'w0');
    // どのキャラも同じ倍率で描く（小さいキャラは小さく見える）
    const k = Math.max(1, Math.floor(size / 20));
    const box = Math.max(sp.bodyW, sp.bodyH + 2);
    const dk = box * k > size ? Math.min(k, size / box) : k;
    cv.width = size; cv.height = size;
    const c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    const dx = Math.round(size / 2 - sp.fx * dk), dy = Math.round(size - 2 - sp.fy * dk);
    c.drawImage(sp.cv, dx, dy, Math.round(sp.w * dk), Math.round(sp.h * dk));
    return cv;
  };
})(window);
