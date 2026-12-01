/* =========================================================================
 *  画面の流れ・入力・ゲームループ
 *  タイトル → (CPU / オンライン) → 編成 → バトル → 結果 → タイトル
 * ========================================================================= */
(function (G) {
  const NV = G.NV, C = NV.CONFIG;
  const $ = id => document.getElementById(id);
  const root = $('root');
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('onisoi.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('onisoi.' + k, JSON.stringify(v)); } catch (e) { /* なし */ } },
  };
  const S = NV.Sound;
  const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ------------------------------------------------------------ 画面の向き
  let rotated = false, RW = 800, RH = 400;
  function layout() {
    const vw = G.innerWidth, vh = G.innerHeight;
    rotated = vh > vw;
    RW = rotated ? vh : vw; RH = rotated ? vw : vh;
    root.style.width = RW + 'px'; root.style.height = RH + 'px';
    root.style.transform = rotated ? `translateX(${vw}px) rotate(90deg)` : 'none';
    root.style.fontSize = Math.max(13, Math.min(24, Math.round(Math.min(RH * 0.041, RW * 0.021)))) + 'px';
    requestAnimationFrame(sizeCanvases);
  }
  function toLocal(e) { return rotated ? { x: e.clientY, y: G.innerWidth - e.clientX } : { x: e.clientX, y: e.clientY }; }
  function localRect(node) {
    let x = 0, y = 0, n = node;
    while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    return { x, y, w: node.offsetWidth, h: node.offsetHeight };
  }

  // ------------------------------------------------------------ 状態
  const app = {
    screen: 'title',
    party: store.get('party', NV.PRESETS[0].units.slice()),
    cpuLv: store.get('cpuLv', 1),
    cpuArch: store.get('cpuArch', 'random'),
    filter: 'all',
    detail: null,
    mode: null,       // 'cpu' | 'host' | 'guest'
    net: null,
    code: null,
    ready: false,
    B: null,          // バトル中の情報
  };
  app.party = [...new Set(app.party.map(NV.fixId))].filter(id => NV.UNIT_INDEX[id]).slice(0, 5);
  app.showNames = store.get('showNames', false);
  app.adv = store.get('adv', false); // くわしいステータス（上級者むけ）

  // ------------------------------------------------------------ プレイヤー名・成績・ランキング
  // 自分の成績は自分の端末が持つ。対戦のたびに相手と「知っている人の成績」を交換して、ランキングに反映する。
  const cleanName = n => String(n || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').trim().slice(0, 8);
  const PK = G.NV_PROFILE_KEY || 'profile'; // テストで2タブを別人にするため
  const prof = Object.assign({ id: Math.random().toString(36).slice(2, 10), name: '', w: 0, l: 0, d: 0, cw: 0, cl: 0, t: 0 }, store.get(PK, {}));
  store.set(PK, prof);
  const KK = PK === 'profile' ? 'known' : PK + '.known';
  let known = store.get(KK, {});
  const saveProf = () => { prof.t = Date.now(); store.set(PK, prof); };
  const myName = () => prof.name || 'ななしさん';
  function publicProf() { return { id: prof.id, name: myName(), w: prof.w, l: prof.l, d: prof.d, t: prof.t }; }
  function mergeKnown(list) {
    let changed = false;
    for (const r of list || []) {
      if (!r || typeof r.id !== 'string' || r.id === prof.id || r.id.length > 12) continue;
      const rec = { id: r.id, name: cleanName(r.name) || 'ななしさん', w: r.w | 0, l: r.l | 0, d: r.d | 0, t: +r.t || 0 };
      const old = known[rec.id];
      if (!old || rec.t >= old.t) { known[rec.id] = rec; changed = true; }
    }
    if (changed) {
      const ids = Object.keys(known).sort((a, b) => known[b].t - known[a].t).slice(0, 40);
      const k2 = {}; for (const id of ids) k2[id] = known[id]; known = k2;
      store.set(KK, known);
    }
  }
  function knownList() { return Object.values(known).sort((a, b) => b.t - a.t).slice(0, 12); }
  function rankingRows() {
    const rows = [Object.assign(publicProf(), { me: true })].concat(Object.values(known));
    rows.sort((a, b) => (b.w - a.w) || ((b.w / Math.max(1, b.w + b.l)) - (a.w / Math.max(1, a.w + a.l))) || (a.l - b.l));
    return rows;
  }

  function show(name) {
    app.screen = name;
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === 's-' + name);
    S.bgm(name === 'battle' ? 'battle' : name === 'result' ? 'result' : 'menu');
    sizeCanvases();
  }

  // ------------------------------------------------------------ オーバーレイ
  function overlay(title, bodyNodes, buttons) {
    const box = $('ov-box');
    box.textContent = '';
    box.scrollTop = 0;
    if (title) box.appendChild(el('h2', null, title));
    for (const n of bodyNodes || []) box.appendChild(typeof n === 'string' ? el('p', null, n) : n);
    if (buttons && buttons.length) {
      const row = el('div', 'row'); row.style.marginTop = '.6em';
      for (const [label, fn] of buttons) { const b = el('button', 'btn win', label); b.onclick = () => { S.play('tap'); fn(); }; row.appendChild(b); }
      box.appendChild(row);
    }
    $('ov').classList.add('on');
  }
  const closeOverlay = () => $('ov').classList.remove('on');

  function triNode() {
    const d = el('div', 'tri');
    const add = (k) => { const s = el('span', null, NV.ARCH[k].short); s.style.background = NV.ARCH[k].color; d.appendChild(s); };
    add('beat'); d.append(' ▶ '); add('ramp'); d.append(' ▶ '); add('ctrl'); d.append(' ▶ '); add('beat');
    return d;
  }

  function showHelp() {
    overlay('あそびかた', [
      '大豆（だいず）は じどうで たまる。下の キャラを タップすると 自分の しろから 出げき！',
      'キャラは 自動で すすんで たたかう。ダメージを うけると のけぞり、たいりょくが 0で きえる。たおすと 大豆が もらえる。',
      '「はたけ」を そだてると 大豆の たまる はやさと さいふの 大きさが アップ。',
      `あいての しろを こわせば かち。${C.TIME_LIMIT / 60}ふん たったら しろの のこりが 多いほうの かち。`,
      'デッキには 3すくみ が ある（▶ は「つよい」）：',
      triNode(),
      'アタック＝はやく せめる / スタミナ＝大豆を ためて 大がたキャラ / ディフェンス＝かたい壁・はんい こうげき・あしどめ。あいての キャラと 大豆は 見えない。',
    ], [['とじる', closeOverlay]]);
  }

  function showSettings() {
    const make = () => [
      [`こうかおん：${S.prefs.se ? 'ON' : 'OFF'}`, () => { S.setSe(!S.prefs.se); showSettings(); }],
      [`BGM：${S.prefs.bgm ? 'ON' : 'OFF'}`, () => { S.unlock(); S.setBgm(!S.prefs.bgm); showSettings(); }],
      [`くわしいステータス：${app.adv ? 'ON' : 'OFF'}`, () => { app.adv = !app.adv; store.set('adv', app.adv); showSettings(); }],
    ];
    const btns = make();
    if (document.fullscreenEnabled) btns.push(['ぜんがめん', () => { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); closeOverlay(); }]);
    btns.push(['とじる', closeOverlay]);
    const list = el('div', 'note');
    list.append('おとの ファイル：assets/se/なまえ.mp3 と assets/bgm/なまえ.mp3 に おくと なります。');
    const tb = el('table', 'rank');
    for (const [k, d] of NV.SOUND_LIST.se) { const tr = el('tr'); tr.append(el('td', 'nm', 'se/' + k + '.mp3'), el('td', 'nm', d)); tb.appendChild(tr); }
    for (const [k, d] of NV.SOUND_LIST.bgm) { const tr = el('tr'); tr.append(el('td', 'nm', 'bgm/' + k + '.mp3'), el('td', 'nm', d)); tb.appendChild(tr); }
    const det = el('details'); det.appendChild(el('summary', null, 'おとの ファイル名 いちらん')); det.appendChild(tb);
    overlay('せってい', ['「くわしいステータス」を ON にすると、しゃてい・はやさ・のけぞり などの かくれた数字も 見られます（上級者むけ）。', list, det], btns);
  }

  function askName(after) {
    const inp = el('input');
    inp.type = 'text'; inp.maxLength = 8; inp.value = prof.name; inp.placeholder = 'なまえ（8もじまで）';
    inp.className = 'name-in'; inp.setAttribute('aria-label', 'プレイヤーの なまえ');
    const ok = () => { const n = cleanName(inp.value); if (!n) { inp.focus(); return; } prof.name = n; saveProf(); closeOverlay(); updateTitleName(); if (after) after(); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    overlay('プレイヤーの なまえ', ['ランキングや たいせん中に でる なまえ です。', inp], [['けってい', ok], ['やめる', closeOverlay]]);
    setTimeout(() => { try { inp.focus(); } catch (e) { /* なし */ } }, 50);
  }
  function updateTitleName() { const b = $('t-name'); if (b) b.textContent = 'なまえ：' + myName(); }

  function showRanking() {
    const rows = rankingRows();
    const tb = el('table', 'rank');
    const hr = el('tr');
    for (const h of ['', 'なまえ', 'かち', 'まけ', 'しょうりつ']) hr.appendChild(el('th', null, h));
    tb.appendChild(hr);
    let rank = 0, prevKey = null;
    rows.forEach((r, i) => {
      const key = r.w + ':' + r.l;
      if (key !== prevKey) rank = i + 1;
      prevKey = key;
      const tr = el('tr', r.me ? 'me' : '');
      const games = r.w + r.l + r.d;
      tr.appendChild(el('td', null, rank + 'い'));
      tr.appendChild(el('td', 'nm', (r.me ? '▶' : '') + r.name));
      tr.appendChild(el('td', null, String(r.w)));
      tr.appendChild(el('td', null, String(r.l)));
      tr.appendChild(el('td', null, games ? Math.round(r.w / Math.max(1, r.w + r.l) * 100) + '%' : '—'));
      tb.appendChild(tr);
    });
    const wrap = el('div', 'rank-wrap'); wrap.appendChild(tb);
    overlay('ランキング（オンライン たいせん）', [
      wrap,
      el('p', 'note', `CPUせん：${prof.cw}かち ${prof.cl}まけ`),
      el('p', 'note', 'ほかの人の せいせきは、その人と たいせんした ときに とどきます（その人が しっている人の ぶんも）。'),
    ], [['なまえを かえる', () => askName(showRanking)], ['とじる', closeOverlay]]);
  }

  // ------------------------------------------------------------ タイトル（デモ対戦）
  const demoR = new NV.Renderer($('bgcv'));
  let demo = null;
  function newDemo() {
    const r = NV.mulberry32(Date.now() & 0xffff);
    const a = NV.PRESETS[Math.floor(r() * NV.PRESETS.length)], b = NV.PRESETS[Math.floor(r() * NV.PRESETS.length)];
    const battle = new NV.Battle({ parties: [a.units, b.units], seed: (Date.now() & 0xffff) + 1 });
    // タイトルですぐ見どころが出るように、真ん中に何体か置いておく
    battle.sides.forEach(sd => { sd.money = 1200; sd.farm = 3; });
    [a, b].forEach((p, side) => p.units.slice(0, 4).forEach((id, i) => {
      const def = NV.UNIT_INDEX[id];
      if (def.speed > 0 && def.cost < 1000) battle.spawn(def, side, side === 0 ? 1560 + i * 70 : 1140 - i * 70);
    }));
    demo = { battle, ai: [new NV.Cpu(battle, 0, 1, 3), new NV.Cpu(battle, 1, 1, 9)], acc: 0, prev: null, cur: battle.snapshot(0), endT: 0 };
    demoR.reset(0);
    demoR.followFront = false;
    demoR.noMap = true;
  }
  function stepDemo(dt) {
    if (!demo) newDemo();
    const D = demo;
    D.acc += dt * 1.5;
    const step = 1 / C.TPS;
    S.silent = true;
    while (D.acc >= step) {
      D.acc -= step;
      if (!D.battle.over) { D.ai[0].update(); D.ai[1].update(); D.battle.step(); }
      D.prev = D.cur; D.cur = D.battle.snapshot(0);
      demoR.ingest(D.cur);
    }
    S.silent = false;
    if (D.battle.over) { D.endT += dt; if (D.endT > 3) newDemo(); }
    // カメラは前線の真ん中あたりをゆっくり追う
    let lo = C.FIELD, hi = 0;
    for (const u of D.cur.u) { lo = Math.min(lo, u[3]); hi = Math.max(hi, u[3]); }
    const mid = D.cur.u.length ? (lo + hi) / 2 : C.FIELD / 2;
    demoR.cam += (mid * NV.PX - demoR.cam) * Math.min(1, dt * 0.8);
    demoR.clampCam();
    demoR.draw(interp(D.prev, D.cur, D.acc / step), dt);
  }

  // ------------------------------------------------------------ スナップショット補間
  const idMaps = new WeakMap(); // 受け取ったスナップショットは凍結されていることがあるので外に持つ
  function interp(prev, cur, a) {
    if (!cur) return null;
    if (!prev || a >= 1) return cur;
    let m = idMaps.get(prev);
    if (!m) { m = new Map(); for (const u of prev.u) m.set(u[0], u); idMaps.set(prev, m); }
    const u = cur.u.map(c => { const p = m.get(c[0]); if (!p) return c; const v = c.slice(); v[3] = p[3] + (c[3] - p[3]) * a; return v; });
    return Object.assign({}, cur, { u });
  }

  // ------------------------------------------------------------ 編成画面
  function kbCount(d) { return d.kb != null ? d.kb : Math.min(C.KB_MAX_AUTO, Math.floor((d.hp - 1) / C.KB_STEP)); }
  function archTag(k) { const t = el('span', 'tag', NV.ARCH[k].short); t.style.background = NV.ARCH[k].color; return t; }

  function statLines(def, box) {
    const add = (k, v, c) => { const d = el('span', 'sl' + (c ? ' ' + c : '')); d.appendChild(el('span', 'k', k)); d.appendChild(el('span', 'v', v)); box.appendChild(d); };
    add('たいりょく', String(def.hp));
    add('こうげき', NV.attackText(def));
    add('のうりょく', NV.abilityShort(def));
    if (app.adv) {
      const ld = NV.ab(def, 'ld');
      add('しゃてい', def.range >= C.FIELD ? 'ぜんいき' : (ld ? ld.min + '〜' : '') + def.range, 'adv');
      add('はやさ', def.speed ? String(def.speed) : 'うごかない', 'adv');
      add('のけぞり', kbCount(def) + 'かい', 'adv');
    }
  }
  function typeText(def) {
    const t = [];
    if (def.tags.includes('big')) t.push('大型'); else if (def.tags.includes('small')) t.push('小型'); else t.push('ふつう');
    if (def.tags.includes('broco')) t.push('ブロコリー'); if (def.tags.includes('shark')) t.push('シャーク');
    const L = def.look || {}; if (L.fly) t.push('とんでいる');
    return t.join('・');
  }
  function kbHps(def) {
    const n = kbCount(def), hp = def.hp, out = [];
    if (def.kb == null && n * C.KB_STEP < hp) for (let k = 1; k <= n; k++) out.push(hp - k * C.KB_STEP);
    else for (let k = 1; k <= n; k++) out.push(Math.round(hp * (1 - k / (n + 1))));
    return out.length ? 'のこりHP ' + out.join('・') + ' で' : 'なし（たおれる時だけ）';
  }

  function renderDetail(def) {
    const box = $('p-detail');
    box.textContent = '';
    if (!def) {
      box.appendChild(el('h3', null, 'キャラを 5たい えらぼう'));
      box.appendChild(el('p', 'note', 'キャラを タップすると へんせいに 入る／もう一度 タップで はずれる。上の 5わくを タップしても はずせる。'));
      box.appendChild(el('p', 'note', 'デッキには 3すくみ が あります（▶ は「つよい」）'));
      box.appendChild(triNode());
      const b = el('button', 'btn win', 'デッキの あいしょうを くわしく');
      b.onclick = () => { S.play('tap'); showMatchup(); };
      box.appendChild(b);
      return;
    }
    const h = el('h3');
    h.appendChild(NV.portrait(def, 40));
    h.append(def.name + ' ');
    h.appendChild(archTag(def.arch));
    if (def.frame && def.frame.includes('枠')) h.appendChild(el('span', 'tag', def.frame));
    box.appendChild(h);
    const big = el('div', 'stat3');
    statLines(def, big);
    box.appendChild(big);
    const st = el('div', 'stats');
    const ld = NV.ab(def, 'ld');
    const rows = [
      ['まいびょう', def.atk ? NV.dps(def) + 'ダメージ' : '—'], ['しゃてい', def.range ? (ld ? ld.min + '〜' : '') + def.range : '—'],
      ['はやさ', def.speed], ['コスト', def.cost + '大豆'], ['さいせいさん', def.cd + 'びょう'], ['げきは大豆', def.bounty], ['のけぞり', kbCount(def) + 'かい'],
    ];
    if (app.adv) {
      const lim = NV.ab(def, 'limit');
      rows.push(['はつどう', def.attacks ? def.pre + 'びょう' : '—'], ['タイプ', typeText(def)], ['ふっとび', C.KB_DIST + 'くらい'], ['でる数', lim ? lim.n + 'たいまで' : 'せいげんなし']);
    }
    for (const [k, v] of rows) { const d = el('div'); d.appendChild(el('span', null, k)); d.appendChild(el('span', null, String(v))); st.appendChild(d); }
    box.appendChild(st);
    if (app.adv) {
      box.appendChild(el('p', 'note', 'しゃてい＝この きょりに 敵が入ると 止まって こうげきする（前線から どれだけ うしろで まつか）。のけぞり：' + kbHps(def)));
    }
    if (def.abilities.length) {
      const ul = el('ul');
      for (const a of def.abilities) ul.appendChild(el('li', null, NV.abilityText(a)));
      box.appendChild(ul);
    }
    box.appendChild(el('p', 'note', def.desc || ''));
  }

  function showPresets() {
    const list = el('div', 'preset-list');
    for (const p of NV.PRESETS) {
      const b = el('button', 'win preset');
      const top = el('span', 'pt'); top.appendChild(archTag(p.arch)); top.append(' ' + p.name); b.appendChild(top);
      const icons = el('span', 'pi'); for (const id of p.units) icons.appendChild(NV.portrait(NV.UNIT_INDEX[id], 36)); b.appendChild(icons);
      b.appendChild(el('span', 'pd', p.desc || ''));
      b.onclick = () => { if (app.ready) return; S.play('tap'); app.party = p.units.slice(); store.set('party', app.party); app.detail = null; closeOverlay(); renderParty(); };
      list.appendChild(b);
    }
    overlay('おまかせ へんせい', ['えらぶと いまの へんせいと いれかわります。', list], [['とじる', closeOverlay]]);
  }

  function showMatchup() {
    const A = NV.ARCH;
    const card = (k, win, strong, weak, keys) => {
      const d = el('div', 'mu');
      const h = el('div', 'mu-h'); h.appendChild(archTag(k)); h.append(' ' + A[k].name); d.appendChild(h);
      d.appendChild(el('p', null, win));
      const r = el('p', 'note'); r.append('つよい：' + strong + ' ／ よわい：' + weak); d.appendChild(r);
      const ic = el('div', 'pi'); for (const id of keys) ic.appendChild(NV.portrait(NV.UNIT_INDEX[id], 32)); d.appendChild(ic);
      return d;
    };
    overlay('デッキの あいしょう', [
      triNode(),
      el('p', 'note', '▶ の さきの デッキに つよい。じゃんけんの ように、どれも どれかに つよくて どれかに よわい。'),
      card('beat', '安くて速いキャラで はやめに せめて、相手が 大豆を ためきる前に 城を こわす。', 'スタミナ（はたけに お金を つかって 守りが うすい）', 'ディフェンス（はんい攻撃で まとめて やられる）', ['sankyoudai', 'broccoli', 'ouendan', 'onisoisama', 'goutou']),
      card('ramp', 'はたけ・しゅうかく で 大豆を ふやし、超大型キャラで 押しつぶす。', 'ディフェンス（大型には 足止めが きかない）', 'アタック（そだつ前に せめられる）', ['kanezuru', 'shacho', 'chokkinbako', 'awanizaru', 'bakapan']),
      card('ctrl', 'かたい壁・はんい攻撃・鈍足や ふっとばしで、前線を うごかさない。', 'アタック（小さいキャラの むれに つよい）', 'スタミナ（大型に 足止めが きかず、火力も たりない）', ['ishigaki', 'sakuranbima', 'aoraji', 'gshark', 'fshark']),
      el('p', 'note', 'まぜても OK：スタミナ対策に「シャーク」（大型に3倍）、ためこむ相手に「ごうとう」や「強盗のシャーク」など、対策キャラを 1〜2体 入れるのも 作戦。'),
      el('p', 'note', 'メタ（ふだんは割高）：「盾のシャーク」は 城がたたかれると 自動で出てくる 速攻対策。「きんこばん」は 大豆を ぬすまれたり もやされたり しなくなる。'),
    ], [['とじる', closeOverlay]]);
  }

  function renderParty() {
    // わく
    const sl = $('p-slots');
    sl.textContent = '';
    for (let i = 0; i < 5; i++) {
      const id = app.party[i];
      const b = el('button', 'slot' + (id ? ' filled' : ''));
      b.appendChild(el('span', 'n', String(i + 1)));
      if (id) { b.appendChild(NV.portrait(NV.UNIT_INDEX[id], 48)); b.setAttribute('aria-label', NV.UNIT_INDEX[id].name + ' をはずす'); }
      b.onclick = () => {
        if (!id || app.ready) return;
        S.play('tap');
        app.party.splice(i, 1); store.set('party', app.party);
        app.detail = NV.UNIT_INDEX[id];
        renderParty();
      };
      sl.appendChild(b);
    }
    // フィルタ
    const fl = $('p-filters');
    fl.textContent = '';
    for (const t of NV.COST_TABS) {
      const k = t.k;
      const b = el('button', 'btn win' + (app.filter === k ? ' sel' : ''));
      b.appendChild(el('span', null, t.label));
      if (t.sub) b.appendChild(el('small', null, t.sub));
      b.onclick = () => { S.play('tap'); app.filter = k; renderParty(); };
      fl.appendChild(b);
    }
    // 一覧
    const gr = $('p-grid');
    const keep = gr.scrollTop;
    gr.textContent = '';
    const tab = NV.COST_TABS.find(t => t.k === app.filter) || NV.COST_TABS[0];
    const list = NV.UNITS.filter(d => tab.k === 'all' || (d.cost >= tab.min && d.cost <= tab.max)).sort((a, b) => a.cost - b.cost);
    for (const def of list) {
      const inP = app.party.indexOf(def.id);
      const b = el('button', 'card win' + (inP >= 0 ? ' in' : ''));
      b.style.setProperty('--ac', NV.ARCH[def.arch].color);
      const cin = el('span', 'cin');
      const pic = el('span', 'pic'); pic.appendChild(NV.portrait(def, 40)); cin.appendChild(pic);
      const body = el('span', 'cb');
      const top = el('span', 'ct'); top.appendChild(el('span', 'nm', def.name)); top.appendChild(el('span', 'co', def.cost + '大豆')); body.appendChild(top);
      statLines(def, body);
      cin.appendChild(body);
      b.appendChild(cin);
      if (inP >= 0) b.appendChild(el('span', 'chk', String(inP + 1)));
      b.onclick = () => {
        if (app.ready) { app.detail = def; renderDetail(def); return; }
        const i = app.party.indexOf(def.id);
        if (i >= 0) app.party.splice(i, 1);
        else if (app.party.length < 5) app.party.push(def.id);
        else { S.play('deny'); app.detail = def; renderDetail(def); return; }
        S.play('tap');
        store.set('party', app.party);
        app.detail = def;
        renderParty();
      };
      gr.appendChild(b);
    }
    gr.scrollTop = keep;
    renderDetail(app.detail);
    renderPartyInfo();
    $('p-adv').classList.toggle('sel', app.adv);
  }

  function renderPartyInfo() {
    const info = $('p-info');
    info.textContent = '';
    const go = $('p-go');
    const full = app.party.length === 5;
    if (app.mode === 'cpu') {
      const lv = ['よわい', 'ふつう', 'つよい'];
      const b1 = el('button', 'btn win'); b1.style.minHeight = '36px';
      b1.append('CPU：'); b1.appendChild(el('b', null, lv[app.cpuLv]));
      b1.onclick = () => { S.play('tap'); app.cpuLv = (app.cpuLv + 1) % 3; store.set('cpuLv', app.cpuLv); renderPartyInfo(); };
      const archs = ['random', 'beat', 'ramp', 'ctrl'], an = { random: 'おまかせ', beat: 'アタック', ramp: 'スタミナ', ctrl: 'ディフェンス' };
      const b2 = el('button', 'btn win'); b2.style.minHeight = '36px';
      b2.append('あいてのデッキ：'); b2.appendChild(el('b', null, an[app.cpuArch]));
      b2.onclick = () => { S.play('tap'); app.cpuArch = archs[(archs.indexOf(app.cpuArch) + 1) % 4]; store.set('cpuArch', app.cpuArch); renderPartyInfo(); };
      info.append(b1, b2);
      go.textContent = full ? 'しゅつげき！' : `あと ${5 - app.party.length}たい`;
      go.disabled = !full;
      go.classList.remove('ready');
    } else {
      const th = app.net && app.net.theirs;
      info.appendChild(el('span', null, app.code === 'free' ? 'フリーマッチ' : 'へや ' + app.code));
      const st = el('span'); st.append('あいて：' + (th ? theirName(th) + ' ' : '')); st.appendChild(el('b', null, th ? (th.ready ? 'じゅんびOK！' : 'えらびちゅう…') : 'まちぼうけ…'));
      info.appendChild(st);
      info.appendChild(el('span', 'dim', app.net ? app.net.kind : ''));
      go.disabled = !full;
      go.textContent = app.ready ? 'じゅんびOK！（とりけす）' : full ? 'じゅんびOK' : `あと ${5 - app.party.length}たい`;
      go.classList.toggle('ready', app.ready);
    }
  }

  $('p-go').onclick = () => {
    if (app.party.length !== 5) return;
    S.play('tap');
    if (app.mode === 'cpu') return startCpuBattle();
    app.ready = !app.ready;
    if (app.mode === 'guest') app.net.setMine({ ready: app.ready, party: app.ready ? app.party.slice() : null });
    else app.net.setMine({ ready: app.ready });
    renderParty();
    tryStartHost();
  };
  $('p-back').onclick = () => { S.play('tap'); leaveOnline(); show('title'); };
  $('p-preset').onclick = () => { S.play('tap'); showPresets(); };
  $('p-match').onclick = () => { S.play('tap'); showMatchup(); };
  $('p-adv').onclick = () => { S.play('tap'); app.adv = !app.adv; store.set('adv', app.adv); renderParty(); };
  const theirName = th => cleanName(th && th.prof && th.prof.name) || 'あいて';

  function openParty(mode) {
    app.mode = mode;
    app.ready = false;
    app.detail = null;
    show('party');
    renderParty();
  }

  // ------------------------------------------------------------ オンライン（ロビー）
  function onlineBox(nodes) { const b = $('online-box'); b.textContent = ''; for (const n of nodes) b.appendChild(typeof n === 'string' ? el('p', null, n) : n); }
  function btnRow(list) { const r = el('div', 'row'); r.style.marginTop = '.5em'; for (const [t, f, dis] of list) { const b = el('button', 'btn win', t); b.disabled = !!dis; b.onclick = () => { S.play('tap'); f(); }; r.appendChild(b); } return r; }

  function openOnline() {
    leaveOnline();
    if (!prof.name) return askName(openOnline);
    show('online');
    const art = NV.Net.inArtifact();
    onlineBox([
      el('h2', null, 'オンライン たいせん'),
      el('p', null, myName() + ' さん、どうやって あいてを さがす？'),
      btnRow([['すぐに たいせん（ばんごう なし）', freeMatch]]),
      el('p', 'note', '「すぐに たいせん」を 2人が おすと、自動で つながります。おなじ時間に ほかの人も さがしているときは ばんごうで。'),
      btnRow([['ばんごうで へやを つくる', hostRoom], ['ばんごうで へやに はいる', joinPad]]),
      el('p', 'note', 'つうしん：' + NV.Net.kindName() + (art ? '（Claude に サインインして この ページを ひらいている ひと どうし）' : '（インターネット ごしに 2だいを つなぐ）')),
      btnRow([['もどる', () => show('title')]]),
    ]);
  }

  async function freeMatch() {
    onlineBox([el('h2', null, 'あいてを さがしています…')]);
    try {
      const net = await NV.Net.open('w', 'free');
      app.net = net; app.code = 'free';
      wireNet(net);
      net.setMine({ ph: 'wait', prof: publicProf(), known: knownList() });
      const dots = el('div', 'code', '・・・');
      let i = 0;
      app.searchTimer = setInterval(() => { i = (i + 1) % 4; dots.textContent = '・'.repeat(i + 1); }, 400);
      onlineBox([
        el('h2', null, 'あいてを さがしています'),
        dots,
        el('p', 'note', 'もうひとりも「すぐに たいせん」を おしてね。 ／ つうしん：' + net.kind),
        btnRow([['やめる', () => { leaveOnline(); openOnline(); }]]),
      ]);
    } catch (e) { netFail(e); }
  }

  async function hostRoom() {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    onlineBox([el('h2', null, 'へやを じゅんびちゅう…')]);
    try {
      const net = await NV.Net.open('h', code);
      app.net = net; app.code = code;
      wireNet(net);
      net.setMine({ ph: 'wait', prof: publicProf(), known: knownList() });
      onlineBox([
        el('h2', null, 'へやを つくったよ'),
        'あいてに この ばんごうを つたえてね',
        el('div', 'code', code),
        el('p', 'note', 'あいてを まっています… ／ つうしん：' + net.kind),
        btnRow([['やめる', () => { leaveOnline(); openOnline(); }]]),
      ]);
    } catch (e) {
      if (e && e.message === 'code-taken') return hostRoom();
      netFail(e);
    }
  }

  function joinPad() {
    let code = '';
    const disp = el('div', 'code', '____');
    const pad = el('div', 'keypad');
    const upd = () => { disp.textContent = (code + '____').slice(0, 4); ok.disabled = code.length !== 4; };
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'けす', '0']) {
      const b = el('button', 'btn win', k);
      b.onclick = () => { S.play('tap'); if (k === 'けす') code = code.slice(0, -1); else if (code.length < 4) code += k; upd(); };
      pad.appendChild(b);
    }
    const ok = el('button', 'btn win', 'はいる');
    ok.onclick = () => { S.play('tap'); joinRoom(code); };
    pad.appendChild(ok);
    onlineBox([el('h2', null, 'へやの ばんごうを いれてね'), disp, pad, btnRow([['もどる', openOnline]])]);
    upd();
  }

  async function joinRoom(code) {
    onlineBox([el('h2', null, 'へや ' + code + ' を さがしています…')]);
    try {
      const net = await NV.Net.open('g', code);
      app.net = net; app.code = code;
      wireNet(net);
      net.setMine({ ph: 'join', prof: publicProf(), known: knownList() });
      app.joinTimer = setTimeout(() => {
        if (app.net === net && !net.theirs) { leaveOnline(); onlineBox([el('h2', null, 'へやが みつからない…'), 'ばんごうを たしかめて もう一度。あいてが「へやを つくる」に なっているか かくにんしてね。', btnRow([['もどる', openOnline]])]); }
      }, 12000);
    } catch (e) { netFail(e); }
  }

  function netFail(e) {
    console.warn(e);
    const art = NV.Net.inArtifact();
    const msg = art
      ? 'この ひらきかたでは オンライン たいせんが できません。Claude に サインインして、この ページを きょうゆう された ひと どうしで ひらいてね。'
      : 'つうしんの じゅんびに しっぱいしました。インターネットに つながっているか たしかめてね。';
    onlineBox([el('h2', null, 'つながらなかった…'), msg, el('p', 'note', 'エラー：' + (e && e.message || e)), btnRow([['もどる', openOnline]])]);
  }

  function leaveOnline() {
    clearTimeout(app.joinTimer); clearInterval(app.searchTimer);
    if (app.net) { try { app.net.close(); } catch (e) { /* なし */ } }
    app.net = null; app.ready = false;
  }

  function wireNet(net) {
    net.onStatus(s => {
      if (net !== app.net) return;
      if (s === 'left') disconnected('あいてが いなくなりました');
      if (s === 'notfound' && !net.theirs) { leaveOnline(); onlineBox([el('h2', null, 'へやが みつからない…'), 'ばんごうを たしかめて もう一度。', btnRow([['もどる', openOnline]])]); }
    });
    net.onTheirs(th => {
      if (net !== app.net) return;
      clearInterval(app.searchTimer);
      if (th.prof) { app.oppProf = th.prof; mergeKnown([th.prof].concat(Array.isArray(th.known) ? th.known : [])); }
      if (app.mode === 'host' || net.role === 'h') onHostTheirs(th); else onGuestTheirs(th);
    });
  }

  function disconnected(msg) {
    if (app.screen === 'result') { leaveOnline(); return; }
    const B = app.B;
    if (B) B.dead = true;
    leaveOnline();
    overlay('つうしん', [msg], [['メニューへ', () => { closeOverlay(); show('title'); }]]);
  }

  // ホスト側：相手（ゲスト）の状態
  function onHostTheirs(th) {
    if (th.role !== 'g') return;
    if (app.screen === 'online') { S.play('farm'); app.net.setMine({ ph: 'party' }); openParty('host'); return; }
    if (app.screen === 'party') { renderPartyInfo(); tryStartHost(); return; }
    if (app.screen === 'battle' && app.B && th.in && th.in.b === app.B.bid) {
      for (const it of th.in.l || []) {
        if (it.s > app.B.lastSeq) { app.B.lastSeq = it.s; app.B.battle.command(1, it.c); }
      }
    }
  }
  function tryStartHost() {
    if (app.mode !== 'host' || !app.ready || !app.net) return;
    const th = app.net.theirs;
    if (!th || !th.ready) return;
    let gp = Array.isArray(th.party) ? th.party.filter(id => NV.UNIT_INDEX[id]) : [];
    gp = [...new Set(gp)].slice(0, 5);
    if (gp.length < 5) gp = NV.PRESETS[0].units.slice();
    startBattle({ mode: 'host', me: 0, parties: [app.party.slice(), gp] });
  }

  // ゲスト側：相手（ホスト）の状態
  function onGuestTheirs(th) {
    if (th.role !== 'h') return;
    clearTimeout(app.joinTimer);
    if (app.screen === 'online' && (th.ph === 'party' || th.ph === 'wait')) { S.play('farm'); openParty('guest'); return; }
    if (app.screen === 'party') {
      renderPartyInfo();
      if (th.ph === 'battle' && th.bid && th.sn) startBattle({ mode: 'guest', me: 1, bid: th.bid, parties: [[], app.party.slice()] });
      return;
    }
    const B = app.B;
    if (app.screen === 'battle' && B && B.mode === 'guest') {
      if (th.bid !== B.bid) return;
      if (th.sn && (!B.cur || th.sn.t > B.cur.t)) {
        const now = performance.now();
        if (B.recvAt) B.gap = B.gap * 0.8 + Math.min(300, now - B.recvAt) * 0.2;
        B.prev = B.cur; B.cur = th.sn; B.recvAt = now;
        R.ingest(B.cur);
      }
      if (th.ph === 'end' && th.res && !B.over) { B.over = th.res; finishBattle(th.res); }
    }
  }

  // ------------------------------------------------------------ バトル
  const R = new NV.Renderer($('cv'));
  R.onGold = () => { const m = $('b-money'); m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash'); };

  function startCpuBattle() {
    const cpuParty = NV.pickCpuParty(app.cpuArch);
    startBattle({ mode: 'cpu', me: 0, parties: [app.party.slice(), cpuParty] });
  }

  function startBattle(o) {
    const B = {
      mode: o.mode, me: o.me, party: o.me === 0 ? o.parties[0] : o.parties[1],
      acc: 0, prev: null, cur: null, recvAt: 0, gap: 66, seq: 0, list: [], lastSeq: 0, pub: 0, over: null, dead: false,
      bid: o.bid || Math.random().toString(36).slice(2, 8), t0: performance.now(),
      seen: new Set(), sel: null,
      names: [myName(), o.mode === 'cpu' ? 'CPU（' + ['よわい', 'ふつう', 'つよい'][app.cpuLv] + '）' : theirName(app.net && app.net.theirs)],
      oppId: o.mode === 'cpu' ? null : (app.oppProf && app.oppProf.id) || null,
    };
    if (o.mode !== 'guest') {
      B.battle = new NV.Battle({ parties: o.parties, seed: (Math.random() * 1e9) | 0 });
      if (o.mode === 'cpu') B.cpu = new NV.Cpu(B.battle, 1, app.cpuLv, (Math.random() * 1e6) | 0);
      B.cur = B.battle.snapshot(B.me);
    }
    app.B = B;
    show('battle');
    buildHud(B);
    R.reset(B.me);
    sizeCanvases();
    if (o.mode === 'host') app.net.setMine({ ph: 'battle', bid: B.bid, ready: false, sn: fitSn(B.battle.snapshot(1)), res: null, known: null });
    if (o.mode === 'guest') app.net.setMine({ ready: false, in: { b: B.bid, l: [] }, known: null });
    $('lb-me').textContent = B.names[0] + 'の しろ';
    $('lb-en').textContent = B.names[1] + 'の しろ';
    closeInfo();
    R.showNames = app.showNames;
    $('b-names').classList.toggle('sel', app.showNames);
    $('b-pause').textContent = o.mode === 'cpu' ? 'II' : 'こうさん';
    banner('バトル スタート！', 1400);
    S.play('start');
    $('b-tip').style.display = '';
    setTimeout(() => { $('b-tip').style.display = 'none'; }, 6000);
  }

  function fitSn(sn) {
    let s = JSON.stringify(sn);
    if (s.length > 3300) { sn.e = sn.e.slice(-8); s = JSON.stringify(sn); }
    if (s.length > 3300) { sn.u = sn.u.filter(u => u[5] !== 4); }
    return sn;
  }

  function banner(text, ms) {
    const b = $('banner');
    b.textContent = text; b.classList.add('on');
    clearTimeout(banner.t);
    if (ms) banner.t = setTimeout(() => b.classList.remove('on'), ms);
  }

  const hud = { slots: [], last: {} };
  function buildHud(B) {
    const wrap = $('b-slots');
    wrap.textContent = '';
    hud.slots = [];
    hud.last = {};
    B.party.forEach((id, i) => {
      const def = NV.UNIT_INDEX[id];
      const b = el('button', 'btn win uslot');
      b.setAttribute('aria-label', def.name);
      b.appendChild(NV.portrait(def, 44));
      const cost = el('span', 'cost', String(def.cost));
      b.appendChild(cost);
      const cd = el('div', 'cd'); cd.style.height = '0%';
      b.appendChild(cd);
      // タップで召喚／長押しで名前と能力
      let lp = null, shown = false;
      b.addEventListener('pointerdown', e => {
        shown = false;
        clearTimeout(lp);
        lp = setTimeout(() => { shown = true; showSlotTip(def, b); }, 380);
      });
      const end = () => { clearTimeout(lp); hideSlotTip(); };
      b.addEventListener('pointerup', () => { const wasShown = shown; end(); if (!wasShown) tapSlot(i, b); });
      b.addEventListener('pointerleave', end);
      b.addEventListener('pointercancel', end);
      b.addEventListener('contextmenu', e => e.preventDefault());
      b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapSlot(i, b); } });
      wrap.appendChild(b);
      hud.slots.push({ b, cost, cd, def });
    });
    const ic = $('bean-ic');
    const c = ic.getContext('2d'); c.clearRect(0, 0, 7, 6); c.drawImage(NV.icon('bean').cv, 0, 0);
  }

  function showSlotTip(def, btn) {
    const box = $('b-slottip');
    box.textContent = '';
    const h = el('div', 'ih'); h.appendChild(NV.portrait(def, 40)); h.appendChild(el('span', null, def.name)); h.appendChild(el('span', 'co', def.cost + '大豆'));
    box.appendChild(h);
    statLines(def, box);
    if (def.abilities.length) { const ul = el('ul'); for (const a of def.abilities) ul.appendChild(el('li', null, NV.abilityText(a))); box.appendChild(ul); }
    box.classList.add('on');
    const r = localRect(btn), W = root.offsetWidth;
    const w = box.offsetWidth;
    box.style.left = Math.max(6, Math.min(W - w - 6, r.x + r.w / 2 - w / 2)) + 'px';
    box.style.bottom = (root.offsetHeight - r.y + 8) + 'px';
  }
  function hideSlotTip() { $('b-slottip').classList.remove('on'); }

  function sendCmd(cmd) {
    const B = app.B;
    if (!B || B.over) return;
    if (B.mode === 'guest') {
      B.seq++;
      B.list.push({ s: B.seq, c: cmd });
      if (B.list.length > 12) B.list.shift();
      app.net.setMine({ in: { b: B.bid, l: B.list.slice() } });
    } else B.battle.command(B.me, cmd);
  }

  function tapSlot(i, b) {
    S.unlock();
    const B = app.B; if (!B || !B.cur || B.over) return;
    if (!B.cur.ok[i]) { S.play('deny', 0.6); b.classList.remove('deny'); void b.offsetWidth; b.classList.add('deny'); return; }
    S.play('tap', 0.6);
    sendCmd({ a: 'sum', i });
  }
  $('b-farm').onclick = () => {
    S.unlock();
    const B = app.B; if (!B || !B.cur || B.over) return;
    if (!B.cur.fc || B.cur.m < B.cur.fc) { S.play('deny', 0.6); return; }
    S.play('tap', 0.6);
    sendCmd({ a: 'farm' });
  };
  $('b-pause').onclick = () => {
    S.play('tap');
    const B = app.B; if (!B || B.over) return;
    if (B.mode === 'cpu') {
      B.paused = true;
      overlay('ポーズ', [], [['つづける', () => { B.paused = false; closeOverlay(); }], ['こうさん', () => { B.paused = false; closeOverlay(); sendCmd({ a: 'surr' }); }], ['メニューへ', () => { closeOverlay(); app.B = null; show('title'); }]]);
    } else {
      overlay('こうさん する？', ['こうさん すると まけに なります。'], [['こうさんする', () => { closeOverlay(); sendCmd({ a: 'surr' }); }], ['やめる', closeOverlay]]);
    }
  };

  function updateHud(sn) {
    if (!sn) return;
    const Bx = app.B;
    for (const u of sn.u) if (u[2] !== Bx.me) Bx.seen.add(u[1]);
    if (Bx.sel != null) updateInfo(sn);
    const L = hud.last;
    const set = (k, v, fn) => { if (L[k] !== v) { L[k] = v; fn(v); } };
    const me = app.B.me;
    set('m', sn.m, v => { $('m-now').textContent = v; });
    set('cap', sn.cap, v => { $('m-cap').textContent = '/' + v; });
    set('time', sn.tl, v => { $('b-time').textContent = fmtTime(v); $('b-time').style.color = v <= 30 ? '#f87858' : ''; });
    set('hpm', sn.b[me], v => { $('hp-me').style.width = Math.max(0, v / C.BASE_HP * 100) + '%'; });
    set('hpe', sn.b[1 - me], v => { $('hp-en').style.width = Math.max(0, v / C.BASE_HP * 100) + '%'; });
    set('fl', sn.fl + '|' + sn.fc + '|' + (sn.m >= sn.fc), () => {
      $('f-lv').textContent = 'Lv' + (sn.fl + 1);
      $('f-cost').textContent = sn.fc ? sn.fc + '大豆' : 'MAX';
      $('b-farm').classList.toggle('no', !sn.fc || sn.m < sn.fc);
      $('b-farm').style.filter = !sn.fc || sn.m < sn.fc ? 'grayscale(.8) brightness(.7)' : '';
    });
    hud.slots.forEach((s, i) => {
      set('c' + i, sn.co[i], v => { s.cost.textContent = v; });
      set('cd' + i, sn.cd[i], v => { s.cd.style.height = v + '%'; });
      set('ok' + i, sn.ok[i], v => { s.b.classList.toggle('no', !v); });
    });
  }

  // ---- キャラ情報（タップで表示） ----
  function closeInfo() { $('b-info').classList.remove('on'); if (app.B) app.B.sel = null; R.selId = null; }
  function openInfo(id) {
    const B = app.B; if (!B) return;
    B.sel = id; R.selId = id;
    B.selDef = null;
    $('b-info').classList.add('on');
    updateInfo(B.cur, true);
  }
  function updateInfo(sn, force) {
    const B = app.B;
    const u = sn.u.find(x => x[0] === B.sel);
    const box = $('b-info-body');
    if (!u || u[5] === 4) {
      if (!B.selGone) B.selGone = performance.now();
      if (performance.now() - B.selGone > 1200) closeInfo();
      return;
    }
    B.selGone = 0;
    const def = NV.UNITS[u[1]];
    const key = u[0] + '|' + u[4] + '|' + u[6];
    if (!force && box.dataset.k === key) return;
    box.dataset.k = key;
    box.textContent = '';
    const mine = u[2] === B.me;
    const h = el('div', 'ih');
    h.appendChild(NV.portrait(def, 40, mine ? 0 : 1));
    const nm = el('span', null, def.name); nm.style.color = mine ? '#a4e4fc' : '#f87858';
    h.appendChild(nm);
    h.appendChild(el('span', 'note', mine ? 'じぶん' : 'あいて'));
    box.appendChild(h);
    const hp = Math.ceil(def.hp * u[4] / 100);
    const add = (k, v) => { const d = el('div', 'sl'); d.appendChild(el('span', 'k', k)); d.appendChild(el('span', 'v', v)); box.appendChild(d); };
    add('たいりょく', hp + ' / ' + def.hp);
    add('こうげき', NV.attackText(def));
    add('のうりょく', NV.abilityShort(def));
    const st = [];
    if (u[6] & 8) st.push('パワーアップ中'); if (u[6] & 1) st.push('鈍足'); if (u[6] & 2) st.push('停止'); if (u[6] & 4) st.push('弱体');
    if (st.length) add('じょうたい', st.join('・'));
    if (app.adv) {
      const ld = NV.ab(def, 'ld');
      add('しゃてい', def.range >= C.FIELD ? 'ぜんいき' : (ld ? ld.min + '〜' : '') + def.range);
      add('はやさ', def.speed + ' ／ のけぞり' + kbCount(def) + 'かい');
    }
  }

  function showZukan() {
    const B = app.B; if (!B) return;
    if (B.mode === 'cpu') B.paused = true;
    const sec = (title, defs, team) => {
      const d = el('div', 'zk');
      d.appendChild(el('h3', null, title));
      if (!defs.length) d.appendChild(el('p', 'note', 'まだ でてきていません。しゅつげき すると ここに でます。'));
      for (const def of defs) {
        const r = el('div', 'zr');
        r.appendChild(NV.portrait(def, 36, team));
        const b = el('div', 'cb');
        const top = el('div', 'ct'); top.appendChild(el('span', 'nm', def.name)); top.appendChild(el('span', 'co', def.cost + '大豆')); b.appendChild(top);
        statLines(def, b);
        r.appendChild(b);
        d.appendChild(r);
      }
      return d;
    };
    const mine = B.party.map(id => NV.UNIT_INDEX[id]);
    const theirs = [...B.seen].map(i => NV.UNITS[i]);
    const wrap = el('div', 'zk-wrap');
    wrap.append(sec('じぶんの キャラ', mine, 0), sec('あいての キャラ（でてきた ぶん）', theirs, 1));
    overlay('ずかん' + (B.mode === 'cpu' ? '（ポーズ中）' : ''), [wrap], [['とじる', () => { closeOverlay(); if (B.mode === 'cpu') B.paused = false; }]]);
  }
  $('b-zukan').onclick = () => { S.play('tap'); showZukan(); };
  $('b-names').onclick = () => {
    S.play('tap');
    app.showNames = !app.showNames; store.set('showNames', app.showNames);
    R.showNames = app.showNames;
    $('b-names').classList.toggle('sel', app.showNames);
  };
  $('b-info-x').onclick = () => { S.play('tap'); closeInfo(); };

  function battleFrame(dt, now) {
    const B = app.B;
    if (!B || B.dead) return;
    const step = 1 / C.TPS;
    let alpha = 1;
    if (B.mode !== 'guest') {
      if (!B.paused && !B.over) {
        B.acc += Math.min(dt, 0.25) * (C.TEMPO || 1);
        while (B.acc >= step) {
          B.acc -= step;
          if (B.cpu) B.cpu.update();
          B.battle.step();
          B.prev = B.cur; B.cur = B.battle.snapshot(B.me);
          R.ingest(B.cur);
          if (B.mode === 'host' && ++B.pub % 2 === 0) app.net.setMine({ sn: fitSn(B.battle.snapshot(1)) });
          if (B.battle.over) {
            B.over = B.battle.over;
            if (B.mode === 'host') app.net.setMine({ ph: 'end', res: B.over, sn: null, in: null });
            finishBattle(B.over);
            break;
          }
        }
      }
      alpha = B.acc / step;
    } else {
      // ゲストは届いた状態を少し速めに補間（ホストのテンポに合わせる）
      alpha = B.recvAt ? Math.min(1, (now - B.recvAt) / Math.max(33, B.gap)) : 1;
      if (B.recvAt && now - B.recvAt > 10000 && !B.over) disconnected('つうしんが とぎれました');
    }
    R.draw(interp(B.prev, B.cur, alpha), dt);
    updateHud(B.cur);
  }

  function finishBattle(over) {
    const B = app.B;
    const me = B.me;
    const win = over.winner === me, draw = over.winner === -1;
    // 成績
    if (B.mode === 'cpu') { if (win) prof.cw++; else if (!draw) prof.cl++; saveProf(); }
    else {
      if (win) prof.w++; else if (draw) prof.d++; else prof.l++;
      saveProf();
      if (B.oppId && known[B.oppId]) {
        const o = known[B.oppId];
        if (win) o.l++; else if (draw) o.d++; else o.w++;
        o.t = Date.now(); store.set(KK, known);
      }
      try { app.net && app.net.setMine({ prof: publicProf() }); } catch (e) { /* なし */ }
    }
    closeInfo();
    banner(draw ? 'ひきわけ' : win ? 'しょうり！' : 'はいぼく…', 0);
    S.play(win ? 'win' : 'lose');
    if (win) R.flash = 0.8;
    setTimeout(() => {
      $('banner').classList.remove('on');
      showResult(over, me);
      if (B.mode !== 'cpu') setTimeout(leaveOnline, 1500);
    }, 2200);
  }

  // ------------------------------------------------------------ 結果
  function showResult(over, me) {
    show('result');
    const head = $('r-head');
    head.textContent = '';
    const win = over.winner === me, draw = over.winner === -1;
    const B = app.B || { names: [myName(), 'あいて'] };
    head.appendChild(el('div', 'big' + (win || draw ? '' : ' lose'), draw ? 'ひきわけ' : win ? 'しょうり！' : 'はいぼく…'));
    head.appendChild(el('div', 'vs', `${B.names[0]}  VS  ${B.names[1]}`));
    const why = { base: win ? 'あいての しろを こわした！' : draw ? 'りょうほうの しろが こわれた' : 'しろを こわされた…', time: 'じかんぎれ（しろの のこりで はんてい）', surrender: win ? 'あいてが こうさんした' : 'こうさんした' }[over.reason];
    head.appendChild(el('div', null, why + ' ／ ' + fmtTime(over.time)));
    const mv = el('div', 'mvp');
    [me, 1 - me].forEach((s, k) => {
      const sd = over.sides[s];
      const d = el('div');
      d.appendChild(el('span', null, (k === 0 ? B.names[0] : B.names[1]) + 'の MVP'));
      if (sd.mvp && NV.UNIT_INDEX[sd.mvp.id]) { const def = NV.UNIT_INDEX[sd.mvp.id]; d.appendChild(NV.portrait(def, 56, k)); d.appendChild(el('span', null, `${def.name} ${sd.mvp.dmg}ダメージ`)); }
      else d.appendChild(el('span', 'dim', 'なし'));
      mv.appendChild(d);
    });
    head.appendChild(mv);
    [me, 1 - me].forEach((s, k) => {
      const row = el('div', 'party-row');
      row.appendChild(el('span', 'note', (k === 0 ? B.names[0] : B.names[1]) + ' '));
      for (const id of over.sides[s].party) if (NV.UNIT_INDEX[id]) row.appendChild(NV.portrait(NV.UNIT_INDEX[id], 28, k));
      head.appendChild(row);
    });
    if (app.B && app.B.mode !== 'cpu') head.appendChild(el('div', 'note', `${myName()}：${prof.w}かち ${prof.l}まけ（オンライン）`));
    const btn = el('button', 'btn win go', 'リトライ（メニューへ）');
    btn.style.marginTop = '.3em';
    btn.onclick = () => { S.play('tap'); app.B = null; leaveOnline(); show('title'); };
    head.appendChild(btn);

    const st = $('r-stats');
    st.textContent = '';
    const tb = el('table');
    const th = el('thead'); const tr0 = el('tr');
    tr0.append(el('th', null, ''), el('th', null, B.names[0]), el('th', null, ''), el('th', null, B.names[1]));
    th.appendChild(tr0); tb.appendChild(th);
    const a = over.sides[me].stats, b = over.sides[1 - me].stats;
    const rows = [
      ['キャラへの ダメージ', 'dmgUnits'], ['しろへの ダメージ', 'dmgBase'], ['たおした かず', 'kills'], ['たおされた かず', 'losses'],
      ['しょうかん かいすう', 'summons'], ['つかった 大豆（キャラ）', 'spent'], ['はたけに つかった 大豆', 'farmSpent'],
      ['しぜんに たまった 大豆', 'income'], ['げきはで もらった 大豆', 'bounty'], ['ぬすんだ 大豆', 'stolen'], ['もやした 大豆', 'burned'], ['かいふく した りょう', 'healed'], ['はたけ さいだい Lv', 'maxFarm'],
    ];
    const tbody = el('tbody');
    for (const [label, key] of rows) {
      const va = a[key] || 0, vb = b[key] || 0;
      if ((key === 'stolen' || key === 'burned') && !va && !vb) continue;
      if (key === 'healed' && !va && !vb) continue;
      const tr = el('tr');
      tr.appendChild(el('th', null, label));
      tr.appendChild(el('td', null, String(va)));
      const bar = el('td', 'bar'); const b2 = el('div', 'b2');
      const tot = va + vb || 1;
      const i1 = el('i'); i1.style.width = (va / tot * 100) + '%'; i1.style.background = NV.TEAM_COL[0];
      const i2 = el('i'); i2.style.width = (vb / tot * 100) + '%'; i2.style.background = NV.TEAM_COL[1];
      b2.append(i1, i2); bar.appendChild(b2); tr.appendChild(bar);
      tr.appendChild(el('td', null, String(vb)));
      tbody.appendChild(tr);
    }
    const trT = el('tr'); trT.appendChild(el('th', null, 'しろの のこり')); trT.appendChild(el('td', null, String(over.sides[me].baseHp))); trT.appendChild(el('td')); trT.appendChild(el('td', null, String(over.sides[1 - me].baseHp)));
    tbody.appendChild(trT);
    tb.appendChild(tbody);
    st.appendChild(tb);
  }

  // ------------------------------------------------------------ キャンバスのサイズ
  function sizeCanvases() {
    if (app.screen === 'title') demoR.resize(RW, RH, Math.round(RH * 0.12), Math.round(RH * 0.04));
    if (app.screen === 'battle') {
      const top = $('hud-top'), bot = $('hud-bot');
      R.resize(RW, RH, top.offsetHeight + 4, bot.offsetHeight + 2);
      const m = localRect($('b-money'));
      R.moneyPos = { x: m.x + m.w * 0.3, y: m.y + m.h / 2 };
      const mm = R.minimapRect();
      $('b-tip').style.top = (mm.y + mm.h + 6) + 'px';
    }
  }

  // ------------------------------------------------------------ ステージのドラッグ
  const cv = $('cv');
  let drag = null;
  cv.addEventListener('pointerdown', e => {
    S.unlock();
    const p = toLocal(e);
    const mm = R.minimapRect();
    const onMap = p.x >= mm.x - 10 && p.x <= mm.x + mm.w + 10 && p.y >= mm.y - 10 && p.y <= mm.y + mm.h + 14;
    drag = { x: p.x, y: p.y, sx: p.x, moved: 0, map: onMap, t: performance.now() };
    if (onMap) R.centerOnFrac((p.x - mm.x) / mm.w);
    try { cv.setPointerCapture(e.pointerId); } catch (er) { /* なし */ }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = toLocal(e);
    if (drag.map) { const mm = R.minimapRect(); R.centerOnFrac((p.x - mm.x) / mm.w); return; }
    const dx = p.x - drag.x;
    drag.moved += Math.abs(dx);
    drag.x = p.x;
    if (drag.moved > 6) R.panBy(dx);
  });
  const endDrag = () => {
    if (drag && !drag.map && drag.moved < 8 && performance.now() - drag.t < 450) {
      const B = app.B;
      const id = B && B.cur ? R.pick(drag.sx, drag.y, B.cur) : null;
      if (id != null) { S.play('tap', 0.5); openInfo(id); }
      else { R.followFront = true; closeInfo(); }
    }
    drag = null;
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', () => { drag = null; });
  root.addEventListener('contextmenu', e => e.preventDefault());
  root.addEventListener('pointerdown', () => S.unlock(), { capture: true });

  // ------------------------------------------------------------ タイトルのメニュー
  for (const b of document.querySelectorAll('#s-title .item')) {
    b.onclick = () => {
      S.unlock(); S.play('tap');
      const a = b.dataset.act;
      if (a === 'cpu') { leaveOnline(); openParty('cpu'); }
      else if (a === 'online') openOnline();
      else if (a === 'help') showHelp();
      else if (a === 'settings') showSettings();
      else if (a === 'rank') showRanking();
      else if (a === 'name') askName();
    };
  }

  // ------------------------------------------------------------ ループ
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    try {
      if (app.screen === 'title') stepDemo(dt);
      else if (app.screen === 'battle') battleFrame(dt, now);
    } catch (e) { console.error(e); }
    requestAnimationFrame(loop);
  }

  G.addEventListener('resize', layout);
  G.addEventListener('pagehide', () => { if (app.net) app.net.close(); });
  G.addEventListener('orientationchange', () => setTimeout(layout, 120));
  document.addEventListener('visibilitychange', () => { if (document.hidden && app.B && app.B.mode === 'cpu' && !app.B.over) { app.B.paused = true; $('b-pause').click(); } });

  layout();
  NV.Assets.findSounds().catch(() => {});
  NV.Assets.load().then(async () => {
    try { if (document.fonts && document.fonts.load) await Promise.race([document.fonts.load('16px DotGothic16'), new Promise(r => setTimeout(r, 2500))]); } catch (e) { /* なし */ }
    $('loading').remove();
    show('title');
    updateTitleName();
    layout();
    requestAnimationFrame(loop);
  });

  NV.app = app; // デバッグ用
  NV.dbg = { get demo() { return demo; }, demoR, R };
})(window);
