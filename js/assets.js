/* =========================================================================
 *  素材ローダー & サウンド
 *  manifest.js に書かれたファイルがあればそれを使い、なければ仮の音・絵を使う
 * ========================================================================= */
(function (G) {
  const NV = G.NV;
  const M = G.NV_ASSETS || {};
  const store = { img: {}, ok: {} };

  function loadImg(src) {
    return new Promise(res => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
  }

  // 音ファイルの名前一覧（assets/se/◯◯.mp3, assets/bgm/◯◯.mp3 に置くだけで鳴る）
  NV.SOUND_LIST = {
    se: [
      ['tap', 'ボタンをおした'], ['deny', '出せない・足りない'], ['summon', 'キャラを出した'], ['start', 'バトル開始'],
      ['hit', '単体攻撃が当たった'], ['hitArea', '範囲攻撃が当たった'], ['kb', 'のけぞった'], ['death', 'たおれた'],
      ['coin', '大豆ゲット'], ['baseHit', '城にダメージ'], ['farm', 'はたけレベルアップ'], ['warcry', 'おうえん（全体強化）'],
      ['boom', '爆発・バカパンの砲撃'], ['steal', 'ぬすむ・もやす'], ['crit', 'かいしん'], ['multi', 'Nかいヒット'],
      ['win', '勝った'], ['lose', '負けた'],
    ],
    bgm: [['menu', 'タイトル・編成'], ['battle', 'バトル中'], ['result', '結果画面']],
  };
  function probe(src) {
    return new Promise(res => {
      const a = new Audio();
      let done = false;
      const fin = ok => { if (done) return; done = true; a.removeAttribute('src'); res(ok); };
      a.preload = 'metadata';
      a.addEventListener('loadedmetadata', () => fin(true));
      a.addEventListener('error', () => fin(false));
      setTimeout(() => fin(false), 5000);
      a.src = src;
    });
  }

  NV.Assets = {
    manifest: M,
    img: store.img,
    // manifest が空の音は、決まった名前のファイルがあるか調べる
    async findSounds() {
      M.se = M.se || {}; M.bgm = M.bgm || {};
      const jobs = [];
      for (const [k] of NV.SOUND_LIST.se) if (!M.se[k]) jobs.push(probe('assets/se/' + k + '.mp3').then(ok => { if (ok) M.se[k] = 'assets/se/' + k + '.mp3'; }));
      for (const [k] of NV.SOUND_LIST.bgm) if (!M.bgm[k]) jobs.push(probe('assets/bgm/' + k + '.mp3').then(ok => { if (ok) M.bgm[k] = 'assets/bgm/' + k + '.mp3'; }));
      await Promise.all(jobs);
    },
    async load(onProgress) {
      const jobs = [];
      const add = (key, src) => { if (src) jobs.push(loadImg(src).then(im => { if (im) store.img[key] = im; })); };
      for (const id in (M.units || {})) {
        const u = M.units[id] || {};
        add('u:' + id + ':walk', u.walk);
        add('u:' + id + ':attack', u.attack);
        add('u:' + id + ':icon', u.icon);
      }
      const b = M.bases || {};
      add('base:mine', b.mine); add('base:enemy', b.enemy);
      const bg = M.bg || {};
      add('bg:sky', bg.sky); add('bg:ground', bg.ground);
      for (const k in (M.fx || {})) if (M.fx[k] && M.fx[k].src) add('fx:' + k, M.fx[k].src);
      let done = 0;
      const total = jobs.length;
      const wrapped = jobs.map(p => p.then(() => { done++; onProgress && onProgress(done, total); }));
      await Promise.race([Promise.all(wrapped), new Promise(r => setTimeout(r, 8000))]);
    },
    unitImg(id, pose) { return store.img['u:' + id + ':' + pose] || (pose !== 'walk' ? store.img['u:' + id + ':walk'] : null); },
    unitCfg(id) { return (M.units || {})[id] || null; },
  };

  // ---------------------------------------------------------------- Audio
  const prefs = { se: true, bgm: true, vol: 0.8 };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('onisoi.audio') || '{}')); } catch (e) { /* なし */ }
  const savePrefs = () => { try { localStorage.setItem('onisoi.audio', JSON.stringify(prefs)); } catch (e) { /* なし */ } };

  let ctx = null, master = null, seBus = null, bgmBus = null, noiseBuf = null;
  const lastPlay = {};
  let volMul = 1;
  const fileSE = {};
  let bgmEl = null, bgmName = null, seqTimer = null;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
    const AC = G.AudioContext || G.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
    master = ctx.createGain(); master.gain.value = prefs.vol; master.connect(ctx.destination);
    seBus = ctx.createGain(); seBus.gain.value = 0.55; seBus.connect(master);
    bgmBus = ctx.createGain(); bgmBus.gain.value = 0.16; bgmBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function tone(type, f0, f1, dur, vol, t0 = 0, bus) {
    const t = ctx.currentTime + t0;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * (bus ? 1 : volMul)), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || seBus);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq = 1200, q = 0.8, t0 = 0, sweepTo) {
    const t = ctx.currentTime + t0;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol * volMul), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(seBus);
    s.start(t); s.stop(t + dur + 0.02);
  }

  const SYNTH = {
    tap: () => tone('square', 880, 1100, 0.05, 0.12),
    deny: () => { tone('square', 220, 180, 0.09, 0.12); tone('square', 180, 150, 0.09, 0.1, 0.09); },
    summon: () => { tone('sine', 380, 920, 0.13, 0.32); tone('triangle', 760, 1200, 0.08, 0.12, 0.05); },
    hit: () => { noise(0.07, 0.5, 1800, 1.2); tone('sine', 160, 70, 0.08, 0.35); },
    hitArea: () => { noise(0.16, 0.6, 900, 0.7, 0, 300); tone('sine', 120, 50, 0.14, 0.4); },
    kb: () => noise(0.18, 0.25, 600, 2, 0, 2400),
    death: () => { tone('square', 620, 140, 0.26, 0.14); noise(0.22, 0.25, 500, 0.6, 0.05, 200); },
    coin: () => { tone('square', 1320, 1320, 0.07, 0.12); tone('square', 1980, 1980, 0.14, 0.12, 0.07); },
    baseHit: () => { tone('sine', 90, 40, 0.25, 0.5); noise(0.2, 0.3, 300, 0.7); },
    farm: () => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.12, 0.25, i * 0.07)),
    warcry: () => { for (let i = 0; i < 3; i++) { tone('sine', 110, 55, 0.18, 0.6, i * 0.14); noise(0.1, 0.35, 250, 0.7, i * 0.14); } },
    boom: () => { noise(0.5, 0.8, 400, 0.5, 0, 80); tone('sine', 70, 30, 0.45, 0.6); },
    steal: () => { tone('square', 1500, 2200, 0.05, 0.1); tone('square', 1500, 2400, 0.05, 0.1, 0.07); },
    crit: () => { tone('square', 1760, 2640, 0.12, 0.15); noise(0.08, 0.4, 3000, 1.5); },
    multi: () => [0, 1, 2].forEach(i => tone('triangle', 990 + i * 220, 990 + i * 220, 0.06, 0.18, i * 0.06)),
    start: () => { tone('sine', 120, 60, 0.35, 0.7); noise(0.3, 0.4, 300, 0.6); [392, 523, 659].forEach((f, i) => tone('square', f, f, 0.12, 0.12, 0.2 + i * 0.09)); },
    win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone('square', f, f, i === 5 ? 0.5 : 0.14, 0.14, i * 0.13)),
    lose: () => [392, 370, 349, 262].forEach((f, i) => tone('triangle', f, f * 0.98, i === 3 ? 0.6 : 0.22, 0.25, i * 0.24)),
  };

  function playFile(name, vol) {
    const src = (M.se || {})[name];
    if (!src) return false;
    let pool = fileSE[name];
    if (!pool) pool = fileSE[name] = { list: [], bad: false };
    if (pool.bad) return false;
    let el = pool.list.find(a => a.paused || a.ended);
    if (!el && pool.list.length < 6) {
      el = new Audio(src); el.preload = 'auto';
      el.addEventListener('error', () => { pool.bad = true; });
      pool.list.push(el);
    }
    if (!el) return true;
    try { el.currentTime = 0; el.volume = Math.max(0, Math.min(1, prefs.vol * vol)); const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* なし */ }
    return true;
  }

  // 仮BGM（ちいさな自動演奏）
  const SONGS = {
    menu: { bpm: 104, wave: 'triangle',
      lead: [72, 0, 76, 0, 79, 0, 76, 74, 72, 0, 69, 0, 67, 0, 0, 0, 69, 0, 72, 0, 74, 0, 72, 69, 67, 0, 64, 0, 62, 0, 0, 0],
      bass: [48, 0, 0, 0, 55, 0, 0, 0, 45, 0, 0, 0, 52, 0, 0, 0, 41, 0, 0, 0, 48, 0, 0, 0, 43, 0, 0, 0, 50, 0, 0, 0] },
    battle: { bpm: 150, wave: 'square',
      lead: [69, 0, 72, 69, 74, 0, 72, 0, 76, 0, 74, 72, 69, 0, 0, 0, 67, 0, 69, 72, 74, 0, 76, 0, 79, 0, 76, 74, 72, 0, 69, 0],
      bass: [45, 45, 57, 45, 45, 45, 57, 45, 41, 41, 53, 41, 43, 43, 55, 43, 45, 45, 57, 45, 45, 45, 57, 45, 41, 41, 53, 41, 40, 40, 52, 40] },
    result: { bpm: 96, wave: 'triangle',
      lead: [72, 0, 0, 74, 76, 0, 79, 0, 77, 0, 76, 0, 74, 0, 0, 0, 72, 0, 0, 71, 72, 0, 74, 0, 72, 0, 0, 0, 0, 0, 0, 0],
      bass: [48, 0, 0, 0, 0, 0, 0, 0, 53, 0, 0, 0, 0, 0, 0, 0, 55, 0, 0, 0, 0, 0, 0, 0, 48, 0, 0, 0, 0, 0, 0, 0] },
  };
  const midi = n => 440 * Math.pow(2, (n - 69) / 12);
  function startSeq(name) {
    const song = SONGS[name];
    if (!song || !ensure()) return;
    const step = 60 / song.bpm / 2;
    let i = 0, next = ctx.currentTime + 0.1;
    stopSeq();
    seqTimer = setInterval(() => {
      if (!ctx) return;
      while (next < ctx.currentTime + 0.25) {
        const k = i % song.lead.length;
        const t0 = next - ctx.currentTime;
        if (song.lead[k]) tone(song.wave, midi(song.lead[k]), 0, step * 1.6, 0.18, t0, bgmBus);
        if (song.bass[k]) tone('triangle', midi(song.bass[k]), 0, step * 1.8, 0.35, t0, bgmBus);
        if (name === 'battle' && k % 4 === 0) { /* キック */ tone('sine', 110, 45, 0.12, 0.35, t0, bgmBus); }
        i++; next += step;
      }
    }, 60);
  }
  function stopSeq() { if (seqTimer) clearInterval(seqTimer); seqTimer = null; }

  NV.Sound = {
    prefs,
    unlock() { ensure(); if (bgmName && prefs.bgm && !bgmEl && !seqTimer) this.bgm(bgmName, true); },
    silent: false,
    play(name, vol = 1) {
      if (!prefs.se || this.silent) return;
      const now = performance.now();
      if (lastPlay[name] && now - lastPlay[name] < 45) return;
      lastPlay[name] = now;
      if (playFile(name, vol)) return;
      if (!ensure() || !SYNTH[name]) return;
      try { volMul = vol; SYNTH[name](); } catch (e) { /* なし */ } finally { volMul = 1; }
    },
    bgm(name, force) {
      if (bgmName === name && !force && (bgmEl || seqTimer)) return;
      bgmName = name;
      if (bgmEl) { bgmEl.pause(); bgmEl = null; }
      stopSeq();
      if (!prefs.bgm || !name) return;
      const src = (M.bgm || {})[name];
      if (src) {
        bgmEl = new Audio(src); bgmEl.loop = true; bgmEl.volume = prefs.vol * 0.6;
        const p = bgmEl.play(); if (p && p.catch) p.catch(() => { bgmEl = null; });
        return;
      }
      if (ctx) startSeq(name);
    },
    setSe(on) { prefs.se = on; savePrefs(); },
    setBgm(on) { prefs.bgm = on; savePrefs(); if (!on) { if (bgmEl) bgmEl.pause(); bgmEl = null; stopSeq(); } else this.bgm(bgmName, true); },
  };
})(window);
