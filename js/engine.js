/* =========================================================================
 *  バトルエンジン（画面に依存しない純粋な計算部分）
 *  ホスト（またはCPU戦の自分）だけがこれを動かし、ゲストには状態を送る。
 *  side 0 = 右側の軍（ホスト） / side 1 = 左側の軍（ゲスト/CPU）
 * ========================================================================= */
(function (G) {
  const NV = G.NV;
  const C = NV.CONFIG;
  const DT = 1 / C.TPS;
  const BACK = 30;           // 少し後ろまで攻撃が届く
  const HIT_GAP = 0.12;      // Nかいヒットの間隔（秒）
  const ST = { walk: 0, atk: 1, idle: 2, kb: 3, die: 4 };
  NV.ST = ST;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  NV.mulberry32 = mulberry32;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  function newStats() {
    return { dmgUnits: 0, dmgBase: 0, kills: 0, losses: 0, summons: 0, spent: 0, farmSpent: 0,
             income: 0, bounty: 0, stolen: 0, lostToSteal: 0, healed: 0, maxFarm: 1, byUnit: {} };
  }

  class Battle {
    constructor({ parties, seed = 1, names = ['あなた', 'あいて'] }) {
      this.rand = mulberry32(seed >>> 0);
      this.tick = 0;
      this.units = [];
      this.nextId = 1;
      this.events = [];
      this.evId = 1;
      this.queue = [];
      this.over = null;
      this.names = names;
      this.sides = [0, 1].map(s => ({
        side: s,
        party: parties[s].map(id => NV.UNIT_INDEX[id]).filter(Boolean),
        money: C.START_MONEY,
        farm: 0,
        capBonus: 0,
        incBonus: 0,
        cds: [0, 0, 0, 0, 0],
        autoCd: [0, 0, 0, 0, 0],
        baseHp: C.BASE_HP,
        mods: { inc: 0, discount: 0, cdBoost: 0, bounty: 1, guard: false },
        stats: newStats(),
      }));
    }

    // ---------- 公開API ----------
    dir(side) { return side === 0 ? -1 : 1; }
    time() { return this.tick / C.TPS; }
    timeLeft() { return Math.max(0, C.TIME_LIMIT - this.time()); }
    cap(side) { const s = this.sides[side]; return C.FARM[s.farm].cap + s.capBonus; }
    incomePerSec(side) { const s = this.sides[side]; return C.FARM[s.farm].inc + s.incBonus + s.mods.inc; }
    farmCost(side) { const s = this.sides[side]; return s.farm >= C.FARM.length - 1 ? 0 : C.FARM[s.farm].up; }
    cost(side, def) { return Math.round(def.cost * (1 - this.sides[side].mods.discount)); }
    aliveCount(side) { let n = 0; for (const u of this.units) if (u.side === side && u.st !== 'die') n++; return n; }
    command(side, cmd) { this.queue.push({ side, cmd }); }

    canSummon(side, i) {
      const s = this.sides[side];
      const def = s.party[i];
      if (!def || this.over) return false;
      if (s.cds[i] > 0) return false;
      if (s.money < this.cost(side, def)) return false;
      return this.roomFor(side, def);
    }
    roomFor(side, def) {
      const sw = NV.ab(def, 'swarm');
      const n = sw ? sw.n : 1;
      if (this.aliveCount(side) + n > C.UNIT_CAP) return false;
      const lim = NV.ab(def, 'limit');
      if (lim) {
        let c = 0; for (const u of this.units) if (u.side === side && u.def === def && u.st !== 'die') c++;
        if (c >= lim.n) return false;
      }
      return true;
    }

    // ---------- 1ステップ ----------
    step() {
      if (this.over) return;
      // コマンド
      const q = this.queue; this.queue = [];
      for (const { side, cmd } of q) this.applyCommand(side, cmd);
      if (this.over) return;

      this.updateMods();

      // 経済
      for (const s of this.sides) {
        const inc = this.incomePerSec(s.side) * DT;
        const cap = this.cap(s.side);
        const before = s.money;
        s.money = Math.min(cap, s.money + inc);
        s.stats.income += Math.max(0, s.money - before);
        for (let i = 0; i < 5; i++) {
          if (s.cds[i] > 0) s.cds[i] = Math.max(0, s.cds[i] - DT * (1 + s.mods.cdBoost));
          if (s.autoCd[i] > 0) s.autoCd[i] -= DT;
        }
      }

      // ユニット
      const list = this.units.slice();
      for (const u of list) this.updateUnit(u);
      this.units = this.units.filter(u => !u.dead);

      this.tick++;
      if (this.events.length && this.events[0].t < this.tick - 90) {
        this.events = this.events.filter(e => e.t >= this.tick - 90);
      }
      this.checkEnd();
    }

    applyCommand(side, cmd) {
      if (!cmd) return;
      if (cmd.a === 'sum') this.summon(side, cmd.i | 0);
      else if (cmd.a === 'farm') this.farmUp(side);
      else if (cmd.a === 'surr') this.finish(1 - side, 'surrender');
    }

    event(e) { e.id = this.evId++; e.t = this.tick; this.events.push(e); }

    summon(side, i) {
      if (!this.canSummon(side, i)) return false;
      const s = this.sides[side];
      const def = s.party[i];
      const cost = this.cost(side, def);
      s.money -= cost;
      s.cds[i] = def.cd;
      s.stats.spent += cost;
      s.stats.summons++;
      this.deploy(side, def);
      return true;
    }

    deploy(side, def) {
      const s = this.sides[side];
      const sw = NV.ab(def, 'swarm');
      const n = sw ? sw.n : 1;
      const d = this.dir(side);
      const fresh = [];
      for (let k = 0; k < n; k++) {
        let x = C.BASE_X[side] - d * k * 26;
        if (def.speed === 0) {
          let c = 0; for (const u of this.units) if (u.side === side && u.def === def) c++;
          x = C.BASE_X[side] + d * (NV.ab(def, 'baseSnipe') ? 40 : 70 + (c % 3) * 45);
        }
        fresh.push(this.spawn(def, side, x));
      }
      const wc = NV.ab(def, 'warcry');
      if (wc) {
        for (const u of this.units) if (u.side === side && u.st !== 'die') u.buffs.push({ atk: wc.atk, spd: wc.spd, t: wc.dur });
        this.event({ k: 'warcry', side, x: fresh[0].x });
      }
      const bk = NV.ab(def, 'bank');
      if (bk) {
        s.capBonus += bk.cap; s.incBonus += bk.income;
        this.event({ k: 'bank', side, x: fresh[0].x, amt: bk.cap });
      }
      return fresh;
    }

    farmUp(side) {
      const s = this.sides[side];
      if (s.farm >= C.FARM.length - 1) return false;
      const cost = C.FARM[s.farm].up;
      if (s.money < cost) return false;
      s.money -= cost;
      s.farm++;
      s.stats.farmSpent += cost;
      s.stats.maxFarm = Math.max(s.stats.maxFarm, s.farm + 1);
      this.event({ k: 'farm', side, lv: s.farm + 1 });
      return true;
    }

    spawn(def, side, x) {
      const hp = def.hp;
      let n = def.kb != null ? def.kb : Math.min(C.KB_MAX_AUTO, Math.floor((hp - 1) / C.KB_STEP));
      const th = [];
      if (def.kb == null && n <= C.KB_MAX_AUTO && n * C.KB_STEP < hp) {
        for (let k = 1; k <= n; k++) th.push(hp - k * C.KB_STEP);
      } else {
        for (let k = 1; k <= n; k++) th.push(hp * (1 - k / (n + 1)));
      }
      const u = {
        id: this.nextId++, def, side, x, hp, maxHp: hp, st: 'walk',
        atkCd: 0, atkT: -1, hitsDone: 0, th, kbIdx: 0, kbT: 0, kbFrom: x, kbTo: x, dieT: 0,
        slowT: 0, slowM: 1, stopT: 0, weakT: 0, weakM: 1, buffs: [], auraAtk: 0, auraSpd: 0,
        healT: 0, healFx: 0, kbGrace: 0, packAtk: 0, packSpd: 0, spT: 0, back: false, survived: false, grow: 1, hc: 0, dmg: 0, kills: 0, born: this.tick,
        ghost: !!NV.ab(def, 'ghost'), noBounty: false, dead: false,
      };
      this.units.push(u);
      return u;
    }

    // 場にいるユニットからの効果
    updateMods() {
      for (const s of this.sides) s.mods = { inc: 0, discount: 0, cdBoost: 0, bounty: 1, guard: false };
      for (const u of this.units) { u.auraAtk = 0; u.auraSpd = 0; u.packAtk = 0; u.packSpd = 0; }
      for (const u of this.units) {
        if (u.st === 'die') continue;
        const m = this.sides[u.side].mods;
        for (const a of u.def.abilities) {
          switch (a.type) {
            case 'income': m.inc += a.perSec; break;
            case 'discount': m.discount = Math.max(m.discount, a.pct); break;
            case 'cdBoost': m.cdBoost = Math.max(m.cdBoost, a.pct); break;
            case 'bountyUp': m.bounty = Math.max(m.bounty, a.mult); break;
            case 'guardMoney': m.guard = true; break;
            case 'pack': {
              let n = 0;
              for (const v of this.units) if (v !== u && v.side === u.side && v.st !== 'die' && v.def.tags.includes(a.tag) && Math.abs(v.x - u.x) <= a.radius) n++;
              n = Math.min(a.max, n);
              u.packAtk = n * (a.atk || 0); u.packSpd = n * (a.spd || 0);
              break;
            }
            case 'aura':
              for (const v of this.units) {
                if (v.side !== u.side || v.st === 'die' || Math.abs(v.x - u.x) > a.radius) continue;
                v.auraAtk = Math.max(v.auraAtk, a.atk || 0);
                v.auraSpd = Math.max(v.auraSpd, a.spd || 0);
              }
              break;
            case 'healAura':
              u.healT += DT;
              if (u.healT >= a.every) {
                u.healT -= a.every;
                for (const v of this.units) {
                  if (v.side !== u.side || v.st === 'die' || Math.abs(v.x - u.x) > a.radius || v.hp >= v.maxHp) continue;
                  const h = Math.min(a.amt, v.maxHp - v.hp);
                  v.hp += h; v.healFx = 0.5;
                  this.sides[u.side].stats.healed += h;
                }
              }
              break;
          }
        }
      }
    }

    atkMult(u) {
      let m = 1 + u.auraAtk + u.packAtk;
      for (const b of u.buffs) m += b.atk || 0;
      if (u.weakT > 0) m *= u.weakM;
      return m * u.grow;
    }
    spdMult(u) {
      let m = 1 + u.auraSpd + u.packSpd;
      for (const b of u.buffs) m += b.spd || 0;
      if (u.slowT > 0) m *= u.slowM;
      return m;
    }
    immune(u, what) { const im = NV.ab(u.def, 'immune'); return !!(im && im.list.includes(what)); }

    // e が u から見てどれだけ前にいるか。すりぬけてきた敵は後ろにいても「ふりむいて」攻撃できる
    rel(u, e, d) { const r = (e.x - u.x) * d; return e.ghost && r < 0 ? -r : r; }

    // 前方でいちばん近い敵（ユニット or 本拠地）までの距離
    nearest(u) {
      const d = this.dir(u.side);
      const enemy = 1 - u.side;
      let best = (C.BASE_X[enemy] - u.x) * d;
      if (!u.ghost) {
        for (const e of this.units) {
          if (e.side === u.side || e.st === 'die') continue;
          const r = this.rel(u, e, d);
          if (r >= -BACK && r < best) best = r;
        }
      }
      return best;
    }

    updateUnit(u) {
      if (u.slowT > 0) u.slowT -= DT;
      if (u.weakT > 0) u.weakT -= DT;
      if (u.healFx > 0) u.healFx -= DT;
      if (u.kbGrace > 0) u.kbGrace -= DT;
      if (u.buffs.length) { for (const b of u.buffs) b.t -= DT; u.buffs = u.buffs.filter(b => b.t > 0); }

      if (u.st === 'die') {
        u.dieT -= DT;
        const p = 1 - Math.max(0, u.dieT) / C.DIE_TIME;
        u.x = u.kbFrom + (u.kbTo - u.kbFrom) * Math.min(1, p * 1.6);
        if (u.dieT <= 0) u.dead = true;
        return;
      }
      if (u.st === 'kb') {
        u.kbT -= DT;
        const p = 1 - Math.max(0, u.kbT) / C.KB_TIME;
        const e = 1 - (1 - p) * (1 - p);
        u.x = u.kbFrom + (u.kbTo - u.kbFrom) * e;
        if (u.kbT <= 0) u.st = 'walk';
        return;
      }
      if (u.stopT > 0) { u.stopT -= DT; return; }
      if (u.atkCd > 0) u.atkCd -= DT;

      const def = u.def;
      const sp = NV.ab(def, 'spawner');
      if (sp) {
        u.spT += DT;
        const need = u.spawned ? sp.every : (sp.first != null ? sp.first : sp.every);
        if (u.spT >= need) {
          const cd = NV.UNIT_INDEX[sp.unit];
          if (cd && this.aliveCount(u.side) < C.UNIT_CAP) {
            u.spT = 0; u.spawned = true;
            this.spawn(cd, u.side, u.x + this.dir(u.side) * 8);
            this.event({ k: 'spawn', side: u.side, x: u.x });
          }
        }
      }
      if (NV.ab(def, 'commute')) { this.commute(u); return; }
      if (u.atkT >= 0) {
        u.atkT += DT;
        const mh = NV.ab(def, 'multiHit');
        const nh = mh ? mh.n : 1;
        while (u.hitsDone < nh && u.atkT >= def.pre + u.hitsDone * HIT_GAP && u.st !== 'die') {
          u.hitsDone++;
          this.doHit(u, u.hitsDone === nh && nh > 1 ? nh : 0);
          if (NV.ab(def, 'kamikaze')) { this.vanish(u); return; }
        }
        if (u.st !== 'atk') return;
        const end = Math.min(def.rate * 0.9, def.pre + (nh - 1) * HIT_GAP + 0.3);
        if (u.atkT >= end && u.hitsDone >= nh) { u.atkT = -1; u.st = 'idle'; }
        return;
      }

      const r = this.nearest(u);
      const inRange = r <= def.range;
      if (inRange) {
        if (def.attacks && u.atkCd <= 0) {
          u.st = 'atk'; u.atkT = 0; u.hitsDone = 0; u.atkCd = def.rate;
        } else {
          u.st = 'idle';
        }
      } else if (def.speed > 0) {
        u.st = 'walk';
        const d = this.dir(u.side);
        u.x += d * def.speed * this.spdMult(u) * DT;
        u.x = clamp(u.x, C.BASE_X[1], C.BASE_X[0]);
      } else {
        u.st = 'idle';
      }
    }

    // シャチョー：前線と本拠地をいったりきたり
    commute(u) {
      const d = this.dir(u.side), base = C.BASE_X[u.side];
      const a = NV.ab(u.def, 'commute');
      const dist = (u.x - base) * d;
      const sp = u.def.speed * this.spdMult(u) * DT;
      u.st = 'walk';
      if (!u.back) {
        let front = 0;
        for (const v of this.units) if (v.side === u.side && v !== u && v.st !== 'die' && !NV.ab(v.def, 'commute')) front = Math.max(front, (v.x - base) * d);
        const turnAt = clamp(front, 300, 1100);
        if (dist >= turnAt || this.nearest(u) < 260) u.back = true;
        else u.x += d * sp;
      } else {
        u.x -= d * sp;
        if ((u.x - base) * d <= 20) {
          u.x = base + d * 20; u.back = false;
          const s = this.sides[u.side];
          const before = s.money;
          s.money = Math.min(this.cap(u.side), s.money + a.amt);
          s.stats.income += s.money - before;
          this.event({ k: 'commute', side: u.side, x: u.x, amt: a.amt });
        }
      }
      u.x = clamp(u.x, C.BASE_X[1], C.BASE_X[0]);
    }

    takeMoney(fromSide, amt) {
      const vs = this.sides[fromSide];
      if (vs.mods.guard) return 0;
      const n = Math.min(Math.floor(vs.money), amt);
      if (n > 0) vs.money -= n;
      return Math.max(0, n);
    }

    doHit(u, multiDone) {
      const def = u.def;
      const d = this.dir(u.side);
      const enemy = 1 - u.side;
      const ld = NV.ab(def, 'ld');
      const lo = ld ? ld.min : -BACK;
      const hi = def.range;
      const baseR = (C.BASE_X[enemy] - u.x) * d;
      const baseIn = baseR >= lo && baseR <= hi;
      const sn = NV.ab(def, 'baseSnipe');
      if (sn) {
        const eb = C.BASE_X[enemy];
        let g = null, gd = 1e9;
        for (const e of this.units) {
          if (e.side === u.side || e.st === 'die') continue;
          const dd = Math.abs(e.x - eb);
          if (dd <= sn.guard && dd < gd) { g = e; gd = dd; }
        }
        if (g) this.hitUnit(u, g); else this.hitBase(u, enemy);
        u.hc++;
        this.event({ k: 'snipe', side: u.side, x: g ? g.x : eb + d * 40 });
        return;
      }
      let targets = [];
      if (!u.ghost) {
        for (const e of this.units) {
          if (e.side === u.side || e.st === 'die') continue;
          const r = this.rel(u, e, d);
          if (r >= lo && r <= hi) targets.push({ e, r });
        }
      }
      if (!def.area) {
        let best = null;
        for (const t of targets) if (!best || t.r < best.r) best = t;
        if (baseIn && (!best || baseR <= best.r)) { targets = []; best = null; }
        targets = best ? [best] : [];
        if (!best && !baseIn) return;
        if (best) this.hitUnit(u, best.e);
        else this.hitBase(u, enemy);
      } else {
        if (!targets.length && !baseIn) return;
        for (const t of targets) this.hitUnit(u, t.e);
        if (baseIn) this.hitBase(u, enemy);
      }
      u.hc++;
      const st = NV.ab(def, 'steal');
      if (st && baseIn) {
        const vs = this.sides[enemy];
        const amt = this.takeMoney(enemy, st.amt);
        if (amt > 0) {
          const me = this.sides[u.side];
          me.money = Math.min(this.cap(u.side), me.money + amt);
          me.stats.stolen += amt; vs.stats.lostToSteal += amt;
          this.event({ k: 'steal', side: u.side, x: u.x + d * 40, amt });
        } else if (vs.mods.guard) this.event({ k: 'guard', side: enemy, x: u.x + d * 40 });
      }
      const bn = NV.ab(def, 'burn');
      if (bn) {
        const vs = this.sides[enemy];
        const amt = this.takeMoney(enemy, bn.amt);
        if (amt > 0) {
          this.sides[u.side].stats.burned = (this.sides[u.side].stats.burned || 0) + amt;
          vs.stats.lostToSteal += amt;
          this.event({ k: 'burn', side: u.side, x: u.x + d * 60, amt });
        } else if (vs.mods.guard) this.event({ k: 'guard', side: enemy, x: u.x + d * 60 });
      }
      if (multiDone) this.event({ k: 'mh', side: u.side, x: u.x + d * (ld ? (ld.min + hi) / 2 : hi / 2), n: multiDone });
    }

    baseDamage(u) {
      let dmg = u.def.atk * this.atkMult(u);
      const bd = NV.ab(u.def, 'baseDmg');
      if (bd) dmg *= bd.mult;
      return dmg;
    }

    hitBase(u, enemy) {
      const s = this.sides[enemy];
      const dmg = Math.round(this.baseDamage(u));
      s.baseHp = Math.max(0, s.baseHp - dmg);
      this.sides[u.side].stats.dmgBase += dmg;
      this.credit(u, dmg);
      // 城がダメージを受けたら自動出撃するキャラ
      s.party.forEach((def, i) => {
        const ad = NV.ab(def, 'autoDeploy');
        if (!ad || s.autoCd[i] > 0 || s.baseHp <= 0) return;
        if (this.rand() >= ad.chance || !this.roomFor(enemy, def)) return;
        s.autoCd[i] = ad.cd;
        const f = this.deploy(enemy, def);
        if (f && f[0]) this.event({ k: 'auto', side: enemy, x: f[0].x });
      });
    }

    credit(u, dmg) {
      u.dmg += dmg;
      const bu = this.sides[u.side].stats.byUnit;
      bu[u.def.id] = (bu[u.def.id] || 0) + dmg;
    }

    hitUnit(u, e) {
      const def = u.def;
      let dmg = def.atk * this.atkMult(u);
      const cr = NV.ab(def, 'crit');
      if (cr && this.rand() < cr.chance) { dmg *= 2; this.event({ k: 'crit', side: u.side, x: e.x }); }
      const sg = NV.ab(def, 'strong');
      if (sg && e.def.tags.includes(sg.tag)) dmg *= sg.mult;
      dmg = Math.round(dmg);
      const real = Math.min(dmg, e.hp);
      this.sides[u.side].stats.dmgUnits += real;
      this.credit(u, real);
      // 状態異常
      for (const a of def.abilities) {
        if (a.type === 'slow' && !this.immune(e, 'slow') && this.rand() < a.chance) { e.slowT = Math.max(e.slowT, a.dur); e.slowM = a.mult; }
        if (a.type === 'stop' && !this.immune(e, 'stop') && this.rand() < a.chance) { e.stopT = Math.max(e.stopT, a.dur); }
        if (a.type === 'weaken' && !this.immune(e, 'weaken') && this.rand() < a.chance) { e.weakT = Math.max(e.weakT, a.dur); e.weakM = a.mult; }
      }
      const kn = NV.ab(def, 'knock');
      const forceKb = kn && (kn.sure || e.kbGrace <= 0) && !this.immune(e, 'knock') && this.rand() < kn.chance;
      let kbDist = C.KB_DIST;
      if (forceKb) {
        if (!kn.sure) e.kbGrace = C.KNOCK_GRACE;
        if (kn.perTag) {
          let n = 0; for (const v of this.units) if (v.side === u.side && v.st !== 'die' && v.def.tags.includes(kn.perTag)) n++;
          kbDist += Math.min(kn.perMax || 999, n * kn.per);
        }
      }
      this.damage(e, dmg, u, forceKb, kbDist);
    }

    damage(e, dmg, src, forceKb, kbDist) {
      if (e.st === 'die') return;
      e.hp -= dmg;
      if (e.hp <= 0) {
        if (NV.ab(e.def, 'survive') && !e.survived) {
          e.survived = true; e.hp = 1; this.knockback(e); return;
        }
        this.kill(e, src);
        return;
      }
      let kb = false;
      while (e.kbIdx < e.th.length && e.hp <= e.th[e.kbIdx]) { e.kbIdx++; kb = true; }
      if ((kb || forceKb) && (e.st !== 'kb' || forceKb)) this.knockback(e, forceKb ? kbDist : C.KB_DIST);
    }

    knockback(e, dist = C.KB_DIST) {
      const d = this.dir(e.side);
      e.st = 'kb'; e.kbT = C.KB_TIME; e.atkT = -1;
      e.kbFrom = e.x;
      e.kbTo = clamp(e.x - d * dist, C.BASE_X[1], C.BASE_X[0]);
    }

    vanish(u) {
      u.noBounty = true;
      u.st = 'die'; u.dieT = C.DIE_TIME * 0.6; u.kbFrom = u.x; u.kbTo = u.x; u.atkT = -1; u.hp = 0;
      this.event({ k: 'boom', side: u.side, x: u.x + this.dir(u.side) * 60 });
    }

    kill(e, src) {
      const d = this.dir(e.side);
      e.hp = 0;
      e.st = 'die'; e.dieT = C.DIE_TIME; e.atkT = -1;
      e.kbFrom = e.x; e.kbTo = clamp(e.x - d * C.KB_DIST * 1.3, C.BASE_X[1], C.BASE_X[0]);
      const killer = 1 - e.side;
      const ks = this.sides[killer];
      ks.stats.kills++;
      this.sides[e.side].stats.losses++;
      if (src) {
        src.kills++;
        const gr = NV.ab(src.def, 'grow');
        if (gr) src.grow = Math.min(gr.max, src.grow + gr.atk);
      }
      if (!e.noBounty) {
        const amt = Math.round(e.def.bounty * ks.mods.bounty);
        const before = ks.money;
        ks.money = Math.min(this.cap(killer), ks.money + amt);
        ks.stats.bounty += Math.max(0, ks.money - before);
        this.event({ k: 'gold', side: killer, x: e.x, amt });
      }
      const rf = NV.ab(e.def, 'refund');
      if (rf) { const os = this.sides[e.side]; os.money = Math.min(this.cap(e.side), os.money + rf.amt); }
      const ex = NV.ab(e.def, 'explode');
      if (ex) {
        this.event({ k: 'boom', side: e.side, x: e.x });
        for (const v of this.units) {
          if (v.side === e.side || v.st === 'die' || Math.abs(v.x - e.x) > ex.radius) continue;
          this.damage(v, ex.dmg, null, false);
        }
      }
    }

    checkEnd() {
      if (this.over) return;
      const h0 = this.sides[0].baseHp, h1 = this.sides[1].baseHp;
      if (h0 <= 0 || h1 <= 0) {
        this.finish(h0 <= 0 && h1 <= 0 ? -1 : h0 <= 0 ? 1 : 0, 'base');
      } else if (this.time() >= C.TIME_LIMIT) {
        const r0 = h0 / C.BASE_HP, r1 = h1 / C.BASE_HP;
        this.finish(Math.abs(r0 - r1) < 1e-6 ? -1 : r0 > r1 ? 0 : 1, 'time');
      }
    }

    finish(winner, reason) {
      if (this.over) return;
      this.over = {
        winner, reason, time: Math.round(this.time()),
        sides: this.sides.map(s => {
          let mvp = null;
          for (const id in s.stats.byUnit) if (!mvp || s.stats.byUnit[id] > mvp.dmg) mvp = { id, dmg: s.stats.byUnit[id] };
          const st = Object.assign({}, s.stats);
          for (const k in st) if (typeof st[k] === 'number') st[k] = Math.round(st[k]);
          return { party: s.party.map(d => d.id), baseHp: Math.round(s.baseHp), stats: st, mvp };
        }),
      };
      this.event({ k: 'end', winner });
    }

    // ---------- 描画/通信用の状態 ----------
    flags(u) {
      let f = 0;
      if (u.slowT > 0) f |= 1;
      if (u.stopT > 0) f |= 2;
      if (u.weakT > 0) f |= 4;
      if (u.auraAtk > 0 || u.packAtk > 0 || u.buffs.length) f |= 8;
      if (u.back) f |= 64;
      if (u.healFx > 0) f |= 16;
      if (u.survived) f |= 32;
      return f;
    }

    // side から見た状態（自分の大豆などは見えるが、相手のは含まない）
    snapshot(side, evWindow = 30) {
      const s = this.sides[side];
      const ev = [];
      for (const e of this.events) {
        if (e.t < this.tick - evWindow) continue;
        if (e.k === 'gold' && e.side !== side) continue;
        if ((e.k === 'farm' || e.k === 'bank' || e.k === 'commute') && e.side !== side) continue;
        ev.push([e.id, e.k, e.side, Math.round(e.x || 0), e.amt || e.n || e.lv || 0, e.winner == null ? 0 : e.winner]);
      }
      return {
        t: this.tick,
        tl: Math.ceil(this.timeLeft()),
        b: [Math.round(this.sides[0].baseHp), Math.round(this.sides[1].baseHp)],
        m: Math.floor(s.money),
        cap: this.cap(side),
        inc: Math.round(this.incomePerSec(side) * 10) / 10,
        fl: s.farm,
        fc: this.farmCost(side),
        cd: s.party.map((d, i) => Math.round(s.cds[i] / d.cd * 100)),
        co: s.party.map(d => this.cost(side, d)),
        ok: s.party.map((d, i) => this.canSummon(side, i) ? 1 : 0),
        u: this.units.map(u => [u.id, u.def.idx, u.side, Math.round(u.x), Math.max(0, Math.ceil(u.hp / u.maxHp * 100)),
          ST[u.st], this.flags(u), u.hc % 1000, u.atkT >= 0 ? Math.min(250, Math.round(u.atkT * 30)) : -1]),
        e: ev,
      };
    }
  }

  NV.Battle = Battle;
})(typeof window !== 'undefined' ? window : globalThis);
