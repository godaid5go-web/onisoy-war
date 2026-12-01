/* =========================================================================
 *  CPU（練習用の対戦相手）
 *  level: 0 よわい / 1 ふつう / 2 つよい
 * ========================================================================= */
(function (G) {
  const NV = G.NV;
  const C = NV.CONFIG;

  class Cpu {
    constructor(battle, side, level = 1, seed = 7) {
      this.b = battle;
      this.side = side;
      this.level = level;
      this.rand = NV.mulberry32(seed);
      this.wait = 30;
      const s = battle.sides[side];
      const cnt = { beat: 0, ramp: 0, ctrl: 0, neutral: 0 };
      s.party.forEach(d => cnt[d.arch]++);
      this.arch = ['beat', 'ramp', 'ctrl'].sort((a, b) => cnt[b] - cnt[a])[0];
      if (cnt[this.arch] === 0) this.arch = 'neutral';
      this.farmTarget = { beat: 3, ramp: 8, ctrl: 5, neutral: 4 }[this.arch] - (level === 0 ? 1 : 0);
      this.interval = [32, 16, 8][level];
      this.noise = [1.6, 0.6, 0.25][level];
      this.bombIdx = s.party.findIndex(d => d.ai === 'bomb');
    }

    update() {
      if (this.b.over) return;
      if (--this.wait > 0) return;
      this.wait = this.interval + Math.floor(this.rand() * this.interval * 0.6);
      this.think();
    }

    think() {
      const b = this.b, side = this.side, s = b.sides[side];
      const d = b.dir(side);
      const myBase = C.BASE_X[side];
      let eta = 999, enemyThief = false;
      let nearest = 9999, enemyCount = 0, enemyBig = 0, enemyPower = 0;
      let mine = 0, walls = 0, supports = 0, myFront = 0;
      const myCount = {};
      for (const u of b.units) {
        if (u.st === 'die') continue;
        const distToMyBase = (myBase - u.x) * d * -1; // 自陣からの距離
        if (u.side !== side) {
          enemyCount++;
          if (u.def.tags.includes('big')) enemyBig++;
          if (NV.ab(u.def, 'steal') || NV.ab(u.def, 'burn')) enemyThief = true;
          enemyPower += u.def.cost;
          nearest = Math.min(nearest, Math.abs(u.x - myBase));
          eta = Math.min(eta, Math.max(0, Math.abs(u.x - myBase) - 150) / Math.max(20, u.def.speed));
        } else {
          mine++;
          myCount[u.def.id] = (myCount[u.def.id] || 0) + 1;
          if (u.def.ai === 'wall' || u.def.ai === 'bigwall' || u.def.ai === 'fodder') walls++;
          if (u.def.ai === 'support') supports++;
          myFront = Math.max(myFront, Math.abs(u.x - myBase));
        }
        void distToMyBase;
      }
      const danger = nearest < 420 || eta < 5 ? 2 : eta < 16 ? 1 : 0;
      const money = s.money;
      const cap = b.cap(side);
      const farmCost = b.farmCost(side);

      // 大豆をかせぐキャラ（かねづる・シャチョーなど）は余裕があれば先に出す
      if (danger === 0) {
        const ei = s.party.findIndex(d => (NV.ab(d, 'income') || NV.ab(d, 'commute')) && !myCount[d.id]);
        if (ei >= 0 && b.canSummon(side, ei)) { b.command(side, { a: 'sum', i: ei }); return; }
      }

      // はたけ
      if (s.farm + 1 < this.farmTarget && farmCost > 0) {
        const allowed = danger === 0 || (danger === 1 && (this.arch === 'ramp' || walls >= 2));
        if (allowed && money >= farmCost) { b.command(side, { a: 'farm' }); return; }
        if (this.arch === 'ramp' && danger === 0 && mine >= 1) return; // 畑のためにためる
      }

      // 切り札（大型）をためる
      let budget = money;
      if (this.bombIdx >= 0) {
        const bomb = s.party[this.bombIdx];
        if (b.canSummon(side, this.bombIdx)) { b.command(side, { a: 'sum', i: this.bombIdx }); return; }
        const cost = b.cost(side, bomb);
        const saving = cap >= cost && s.farm + 1 >= Math.min(this.farmTarget, 6) && b.roomFor(side, bomb);
        if (saving) {
          // 基本はためる。城の目の前に敵がいて壁がいない時だけ安い壁を出す
          if (!(danger === 2 && walls === 0)) return;
          budget = Math.min(money, 160);
        }
      }

      // 候補を採点（お金が足りなくても「次に出したいもの」を決めて、ためる）
      let best = -1, bestScore = 0;
      const scores = [];
      s.party.forEach((def, i) => {
        if (i === this.bombIdx) return;
        if (s.cds[i] > 0.5) return;
        if (!b.canSummon(side, i) && s.money >= b.cost(side, def)) return; // 上限などで出せない
        let sc = 1;
        switch (def.ai) {
          case 'fodder': sc = danger ? 1.5 : enemyCount ? 1.0 : 0.6; break;
          case 'wall': sc = danger ? (walls === 0 ? 3 : walls === 1 ? 1.3 : 0.5) : enemyCount ? (walls === 0 ? 1.5 : 0.6) : 0.4; break;
          case 'bigwall': sc = enemyCount ? 1.8 : 0.7; break;
          case 'dps': sc = 1.4 + (walls ? 0.3 : 0); break;
          case 'ranged': sc = 1.5 + (walls ? 0.5 : -0.4); break;
          case 'control': sc = 1.4 + (walls ? 0.4 : -0.3) + (enemyCount > 4 ? 0.4 : 0); break;
          case 'rush': sc = 1.3 + (danger ? 0.3 : 0); break;
          case 'swarm': sc = b.time() < 70 ? 1.9 : 1.2; break;
          case 'support': sc = mine >= 3 && supports < 2 ? 1.8 : 0.2; break;
          case 'warcry': sc = mine >= 6 ? 2.2 : 0.3; break;
          case 'siege': sc = 1.5 + (enemyCount < 4 ? 0.5 : 0); break;
          case 'econ': {
            const ab = def.abilities.map(a => a.type);
            if (ab.includes('income') || ab.includes('commute')) sc = danger ? 0.2 : 2.2;
            else if (ab.includes('bank')) sc = s.farm >= 3 && danger < 2 ? 1.9 : 0.4;
            else sc = (myCount[def.id] ? 0.1 : enemyCount ? 1.4 : 0.6);
            break;
          }
          case 'antibig': sc = enemyBig ? 2.6 : 0.8; break;
          case 'meta': sc = enemyThief && !myCount[def.id] ? 2.4 : 0.15; break;
          default: sc = 1;
        }
        if (def.area && def.atk > 0 && enemyCount >= 4) sc += 0.8;
        sc /= 1 + 0.12 * (myCount[def.id] || 0); // いろいろ出す
        sc *= 1 + (this.rand() - 0.5) * this.noise;
        scores.push({ i, sc, def });
        if (sc > bestScore) { bestScore = sc; best = i; }
      });
      let threshold = this.arch === 'ctrl' && danger === 0 && enemyCount === 0 ? 1.2 : 0.6;
      if (money > cap * 0.85) threshold = 0.2;
      if (best < 0 || bestScore < threshold) {
        if (s.farm + 1 < 8 && farmCost > 0 && money >= farmCost + 400 && danger === 0) b.command(side, { a: 'farm' });
        return;
      }
      const pick = s.party[best];
      if (b.cost(side, pick) <= budget && b.canSummon(side, best)) { b.command(side, { a: 'sum', i: best }); return; }
      // 足りない：ピンチなら安い壁で時間かせぎ、それ以外はためる
      if (danger === 2 && walls < 2) {
        const cheap = scores.filter(o => (o.def.ai === 'wall' || o.def.ai === 'fodder' || o.def.ai === 'swarm') && b.canSummon(side, o.i) && b.cost(side, o.def) <= budget)
          .sort((x, y) => y.sc - x.sc)[0];
        if (cheap) b.command(side, { a: 'sum', i: cheap.i });
      }
    }
  }

  // デッキからCPUの性格をきめる
  NV.Cpu = Cpu;
  NV.pickCpuParty = function (choice, rand) {
    const r = rand || Math.random;
    let pool = NV.PRESETS;
    if (choice && choice !== 'random') pool = NV.PRESETS.filter(p => p.arch === choice);
    return pool[Math.floor(r() * pool.length)].units.slice();
  };
})(typeof window !== 'undefined' ? window : globalThis);
