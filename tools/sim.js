// CPU同士を大量に戦わせてバランスを見るツール:  node tools/sim.js [試合数]
require('../js/units.js');
require('../js/engine.js');
require('../js/ai.js');
const NV = globalThis.NV;
const C = NV.CONFIG;
const N = +process.argv[2] || 20;
const LV = process.argv[3] != null ? +process.argv[3] : 2;

function play(pa, pb, seed) {
  const b = new NV.Battle({ parties: [pa.units, pb.units], seed });
  const ai = [new NV.Cpu(b, 0, LV, seed * 3 + 1), new NV.Cpu(b, 1, LV, seed * 7 + 2)];
  let guard = 0;
  while (!b.over && guard++ < C.TPS * (C.TIME_LIMIT + 5)) { ai[0].update(); ai[1].update(); b.step(); }
  return b.over;
}

const res = {};
const durs = {};
let totalErr = 0;
for (const A of NV.PRESETS) for (const B of NV.PRESETS) {
  if (A === B) continue;
  for (let i = 0; i < N; i++) {
    let o;
    try { o = play(A, B, 1000 + i * 17 + A.id.length * 3); } catch (e) { totalErr++; console.error(e); continue; }
    const key = A.arch + '>' + B.arch;
    res[key] = res[key] || { w: 0, l: 0, d: 0, time: 0, n: 0, byTime: 0 };
    const r = res[key];
    r.n++; r.time += o.time;
    if (o.reason === 'time') r.byTime++;
    if (o.winner === 0) r.w++; else if (o.winner === 1) r.l++; else r.d++;
    const pk = A.id + ' vs ' + B.id;
    durs[pk] = durs[pk] || { w: 0, n: 0, t: 0 };
    durs[pk].n++; durs[pk].t += o.time; if (o.winner === 0) durs[pk].w++;
  }
}
console.log('アーキタイプ別（左が勝った割合）');
for (const k of Object.keys(res).sort()) {
  const r = res[k];
  console.log(k.padEnd(14), 'win', (r.w / r.n * 100).toFixed(0).padStart(3) + '%', 'draw', r.d, 'avg', (r.time / r.n).toFixed(0) + 's', 'timeout', r.byTime + '/' + r.n);
}
console.log('\nデッキ別');
for (const k of Object.keys(durs)) {
  const r = durs[k];
  console.log(k.padEnd(18), (r.w / r.n * 100).toFixed(0).padStart(3) + '%', (r.t / r.n).toFixed(0) + 's');
}
if (totalErr) console.log('ERRORS', totalErr);
