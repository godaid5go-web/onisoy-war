// 1試合の流れを表示:  node tools/trace.js ramp ctrl [lv] [seed]
require('../js/units.js');
require('../js/engine.js');
require('../js/ai.js');
const NV = globalThis.NV;
const C = NV.CONFIG;
const [a = 'ramp', bname = 'ctrl', lv = '2', seed = '5'] = process.argv.slice(2);
const P = id => NV.PRESETS.find(p => p.id === id);
const b = new NV.Battle({ parties: [P(a).units, P(bname).units], seed: +seed });
const ai = [new NV.Cpu(b, 0, +lv, 11), new NV.Cpu(b, 1, +lv, 22)];
const sumLog = [[], []];
const orig = b.summon.bind(b);
b.summon = (side, i) => { const ok = orig(side, i); if (ok) sumLog[side].push(Math.round(b.time()) + 's:' + b.sides[side].party[i].id); return ok; };
let next = 0;
while (!b.over) {
  ai[0].update(); ai[1].update(); b.step();
  if (b.time() >= next) {
    next += 20;
    const line = b.sides.map(s => {
      const cnt = {};
      for (const u of b.units) if (u.side === s.side && u.st !== 'die') cnt[u.def.id] = (cnt[u.def.id] || 0) + 1;
      const front = b.units.filter(u => u.side === s.side && u.st !== 'die').reduce((m, u) => Math.max(m, Math.abs(u.x - C.BASE_X[s.side])), 0);
      return `[${s.side}] base ${s.baseHp} $${Math.floor(s.money)}/${b.cap(s.side)} farm${s.farm + 1} front${Math.round(front)} ` + JSON.stringify(cnt);
    });
    console.log(Math.round(b.time()) + 's', line.join('  |  '));
  }
}
console.log(JSON.stringify(b.over, null, 0).slice(0, 900));
console.log('summons0', sumLog[0].join(' '));
console.log('summons1', sumLog[1].join(' '));
