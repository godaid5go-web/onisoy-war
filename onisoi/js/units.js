/* =========================================================================
 *  おにそい大戦争（仮） — ゲーム設定 & キャラクターデータ
 *  キャラを追加するときは UNITS の末尾に1件足すだけでOK。
 *
 *  ステータスの意味
 *    hp      体力
 *    atk     攻撃力（1ヒットあたり）
 *    rate    攻撃間隔（秒）…攻撃を始めてから次の攻撃を始めるまで
 *    pre     発生（秒）…攻撃モーション開始からダメージが出るまで
 *    range   射程（ドット）…この距離に敵がいると立ち止まって攻撃する
 *    area    true=範囲攻撃（射程内の全員）/ false=単体攻撃（いちばん手前の1体）
 *    speed   移動速度（ドット/秒）
 *    cost    召喚コスト（大豆）
 *    cd      再生産時間（秒）
 *    bounty  倒されたとき相手が得る大豆（省略時はコストの35%）
 *    kb      のけぞり回数（省略時は体力から自動：250ダメージごとに1回、最大4回）
 *    tags    'small' 小型 / 'big' 大型（特効の対象になる）
 *    abilities 特殊能力（下の一覧）
 *
 *  特殊能力 {type: ...}
 *    攻撃時    slow(鈍足) stop(停止) weaken(攻撃力ダウン) knock(ふっとばす)
 *              crit(クリティカル) strong(特効) baseDmg(城特効) steal(大豆ぬすみ)
 *              multiHit(Nかいヒット) ld(遠方攻撃) kamikaze(1回で消える)
 *    いる間    aura(周囲強化) healAura(回復) income(大豆生産) discount(コスト減)
 *              cdBoost(再生産UP) bountyUp(撃破大豆UP)
 *    召喚時    warcry(全体強化) bank(さいふ強化) swarm(複数召喚)
 *    倒れた時  explode(爆発) refund(大豆返却)
 *    その他    ghost(敵を無視して城へ) survive(1度だけ耐える) grow(撃破で成長)
 *              immune(状態異常無効) limit(場に出せる上限)
 * ========================================================================= */
(function (G) {
  const NV = G.NV = G.NV || {};

  NV.CONFIG = {
    TPS: 30,                 // 1秒あたりの計算回数
    TEMPO: 1.1,              // バトル全体の速さ（1.1 = 1.1倍速。収入・移動・再生産・制限時間すべて）
    FIELD: 2700,             // ステージの横幅
    BASE_X: [2550, 150],     // 本拠地の位置 [自分(右), 相手(左)]（ホスト視点）
    BASE_HP: 7000,           // 本拠地の体力
    START_MONEY: 200,        // 開始時の大豆
    TIME_LIMIT: 300,         // 制限時間（秒）。時間切れは城の残り体力%で判定
    UNIT_CAP: 35,            // 片側の同時出撃上限
    KB_STEP: 250,            // 自動のけぞり：このダメージごとに1回
    KB_MAX_AUTO: 4,          // 自動のけぞりの最大回数
    KB_DIST: 110,            // のけぞりで下がる距離
    KB_TIME: 0.45,           // のけぞり時間（秒）
    DIE_TIME: 0.8,           // 倒れる演出の時間（秒）
    KNOCK_GRACE: 3.5,        // 「ふっとばす」能力を受けたあと、次にふっとばされない時間（ハメ防止）
    BOUNTY_RATE: 0.35,       // bounty省略時：コスト×この値
    // はたけ（働きネコ枠）: Lvごとの 収入/秒・さいふ上限・次のLvへのコスト
    FARM: [
      { inc: 15, cap: 600,  up: 150 },
      { inc: 22, cap: 900,  up: 300 },
      { inc: 29, cap: 1200, up: 450 },
      { inc: 36, cap: 1500, up: 600 },
      { inc: 43, cap: 1800, up: 750 },
      { inc: 50, cap: 2100, up: 900 },
      { inc: 57, cap: 2400, up: 1050 },
      { inc: 64, cap: 2700, up: 0 },
    ],
  };

  // 3すくみ: アタック → スタミナ → ディフェンス → アタック（矢印は「有利」）
  // 内部の名前は beat / ramp / ctrl のまま（表示名だけ変える）
  NV.ARCH = {
    beat:    { name: 'アタック',     short: 'アタック',     color: '#e4572e', beats: 'ramp',
               desc: '安くて速いキャラで序盤から押しまくる。はたけに投資する相手（スタミナ）に強い。' },
    ramp:    { name: 'スタミナ',     short: 'スタミナ',     color: '#3aa35b', beats: 'ctrl',
               desc: '大豆をためて超大型キャラで押しつぶす。大型には足止めが効きにくいのでディフェンスに強い。' },
    ctrl:    { name: 'ディフェンス', short: 'ディフェンス', color: '#2f7fd1', beats: 'beat',
               desc: 'かたい壁・範囲攻撃・鈍足・ふっとばしで前線を守る。数で来るアタックに強い。' },
    neutral: { name: 'ニュートラル', short: 'きほん',   color: '#8a8070', beats: null,
               desc: 'どのデッキにも入る基本キャラと対策キャラ。' },
  };

  // look は仮グラフィック用（画像を入れたら無視される）
  //   shape: 形 / color, color2: 色 / prop: 持ち物 / face: 顔の小物 / fly: 飛んで見える / size: 大きさ
  NV.UNITS = [
    // ---------------- きほん（本家の基本5種にあたる枠） ----------------
    { id: 'daizuhei', name: 'だいずへい', frame: 'ネコ枠', arch: 'neutral', ai: 'fodder',
      hp: 150, atk: 22, rate: 1.2, pre: 0.27, range: 140, area: false, speed: 60,
      cost: 60, cd: 2, tags: ['small'],
      look: { shape: 'bean', color: '#f2d27a', color2: '#d9a441', prop: 'none', size: 1 },
      desc: 'いちばん基本のまめ兵。安くてすぐ出せるので、壁にも数あわせにも。' },
    { id: 'kabemame', name: 'かべまめ', frame: 'タンクネコ枠', arch: 'neutral', ai: 'wall',
      hp: 650, atk: 5, rate: 2, pre: 0.3, range: 110, area: false, speed: 45,
      cost: 150, cd: 4,
      look: { shape: 'wall', color: '#e8c070', color2: '#b88a3a', prop: 'shield', size: 1.25 },
      desc: 'とにかくかたい壁役。前線をささえて後ろのアタッカーを守る。' },
    { id: 'onooni', name: 'おのおに', frame: 'バトルネコ枠', arch: 'neutral', ai: 'dps',
      hp: 330, atk: 70, rate: 1.0, pre: 0.2, range: 150, area: false, speed: 75,
      cost: 220, cd: 4.5,
      look: { shape: 'oni', color: '#f08a5d', color2: '#b8442e', prop: 'axe', size: 1.1 },
      desc: 'おのをふり回す小鬼。攻撃が速く、敵を次々なぎたおす。' },
    { id: 'noppo', name: 'のっぽまめ', frame: 'キモネコ枠', arch: 'neutral', ai: 'ranged',
      hp: 380, atk: 140, rate: 2.4, pre: 0.6, range: 340, area: true, speed: 55,
      cost: 420, cd: 8,
      look: { shape: 'tall', color: '#efe3b0', color2: '#b9a65b', prop: 'none', size: 1.5 },
      desc: '足がとても長いまめ。長い射程から範囲攻撃でまとめてたたく。' },
    { id: 'yuniyuni', name: 'ユニユニコーンちゃん', frame: 'ウシネコ枠', arch: 'neutral', ai: 'rush',
      hp: 650, atk: 30, rate: 0.35, pre: 0.1, range: 140, area: false, speed: 190, kb: 4,
      cost: 480, cd: 8,
      look: { shape: 'unicorn', color: '#fcfcfc', color2: '#f8b8f8', prop: 'none', size: 1.2 },
      desc: 'ものすごい速さでかけるユニコーン。ツノの連続つきで前線に一番乗り。' },

    // ---------------- アタック ----------------
    { id: 'sankyoudai', name: 'だいずさんきょうだい', frame: 'アタック', arch: 'beat', ai: 'swarm',
      hp: 85, atk: 17, rate: 0.9, pre: 0.15, range: 120, area: false, speed: 130,
      cost: 135, cd: 3, bounty: 12, tags: ['small'],
      abilities: [{ type: 'swarm', n: 3 }],
      look: { shape: 'bean', color: '#f6b26b', color2: '#c87533', prop: 'band', size: 0.75 },
      desc: '3びき同時に出てくる小さなだいず。数の暴力で押しこむ。' },
    { id: 'ouendan', name: 'おうえんだん', frame: 'アタック', arch: 'beat', ai: 'support',
      hp: 260, atk: 0, rate: 1, pre: 0.2, range: 360, area: false, speed: 95,
      cost: 280, cd: 10,
      abilities: [{ type: 'aura', radius: 320, atk: 0.5, spd: 0.2 }],
      look: { shape: 'bean', color: '#ffd966', color2: '#d4a017', prop: 'flag', face: 'sunglasses', size: 1 },
      desc: 'サングラスで旗をふって応援。まわりの味方の攻撃力と速さをアップ（重ねがけ不可）。' },
    { id: 'ouenoni', name: 'おうえんおに', frame: 'アタック', arch: 'beat', ai: 'warcry',
      hp: 420, atk: 45, rate: 1.1, pre: 0.25, range: 150, area: false, speed: 100,
      cost: 350, cd: 15,
      abilities: [{ type: 'warcry', atk: 0.4, spd: 0.4, dur: 10 }],
      look: { shape: 'oni', color: '#e06666', color2: '#990000', prop: 'drum', size: 1.1 },
      desc: '出撃した瞬間に大だいこで おうえん！ 場の味方全員が10秒間パワーアップ。' },
    { id: 'onisoisama', name: 'おにそいさま', frame: 'アタック', arch: 'beat', ai: 'siege',
      hp: 240, atk: 40, rate: 1.5, pre: 0.3, range: 120, area: false, speed: 85,
      cost: 400, cd: 15,
      abilities: [{ type: 'ghost' }, { type: 'baseDmg', mult: 3 }],
      look: { shape: 'ghost', color: '#f2d27a', color2: '#c99a3a', horns: true, prop: 'hammer', size: 1.05 },
      desc: '敵キャラをすりぬけて本拠地へ一直線。城へのダメージ3倍。すりぬけた相手には ふりむいて こうげき される。（見た目は仮）' },
    { id: 'goutou', name: 'ごうとう', frame: 'アタック', arch: 'beat', ai: 'rush',
      hp: 180, atk: 25, rate: 0.8, pre: 0.15, range: 130, area: false, speed: 140,
      cost: 200, cd: 5, tags: ['small'],
      abilities: [{ type: 'steal', amt: 30 }],
      look: { shape: 'human', color: '#f0d0b0', color2: '#303030', face: 'sunglasses', cap: true, prop: 'bag', size: 0.95 },
      desc: '黒いキャップとサングラスの ジン。本拠地をたたくたびに相手の大豆を30ぬすむ。' },
    { id: 'interimegane', name: 'インテリメガネ', frame: 'アタック', arch: 'beat', ai: 'support',
      hp: 220, atk: 20, rate: 1.2, pre: 0.25, range: 300, area: false, speed: 35,
      cost: 240, cd: 10,
      abilities: [{ type: 'cdBoost', pct: 0.4 }],
      look: { shape: 'monkeyS', color: '#ac7c00', color2: '#503000', face: 'megane', size: 1 },
      desc: 'コテコテのメガネの小ザル。場にいる間、味方の再生産が40%速くなる。後ろでじっとしている。' },
    { id: 'broccoli', name: 'ブロコリー', frame: 'アタック', arch: 'beat', ai: 'swarm',
      hp: 140, atk: 19, rate: 1.1, pre: 0.25, range: 130, area: false, speed: 70,
      cost: 65, cd: 2.5, tags: ['small', 'broco'],
      abilities: [{ type: 'pack', tag: 'broco', radius: 260, atk: 0.08, spd: 0.03, max: 8 }],
      look: { shape: 'broco', color: '#58d854', color2: '#00a800', size: 1 },
      desc: 'まわりにブロコリーのなかまが多いほど、攻撃力と速さが少しずつ上がる。' },
    { id: 'brocking', name: 'ブロコリー王', frame: 'アタック', arch: 'beat', ai: 'support',
      hp: 700, atk: 0, rate: 1, pre: 0.2, range: 320, area: false, speed: 45,
      cost: 420, cd: 18, tags: ['broco'],
      abilities: [{ type: 'spawner', unit: 'broccoli', every: 6, first: 1.5 }, { type: 'limit', n: 2 }],
      look: { shape: 'broco', color: '#58d854', color2: '#00a800', prop: 'crown', size: 1.4 },
      desc: '攻撃はしない。前線のうしろで待って、6秒ごとにブロコリーを1体よびだす。' },
    { id: 'broblo', name: 'ブロブロ君', frame: 'アタック', arch: 'beat', ai: 'control',
      hp: 520, atk: 0, rate: 1.6, pre: 0.3, range: 160, area: false, speed: 60,
      cost: 450, cd: 12, tags: ['broco'],
      abilities: [{ type: 'knock', chance: 1, sure: true, perTag: 'broco', per: 12, perMax: 130 }],
      look: { shape: 'broco', color: '#b8f818', color2: '#58d854', prop: 'glove', size: 1.15 },
      desc: 'ダメージはないが、当たった敵を かならず のけぞらせる。味方のブロコリーが多いほど遠くへふっとぶ。' },

    // ---------------- スタミナ ----------------
    { id: 'kanezuru', name: 'かねづる', frame: 'スタミナ', arch: 'ramp', ai: 'econ',
      hp: 300, atk: 0, rate: 1, pre: 0.2, range: 0, area: false, speed: 0,
      cost: 180, cd: 12,
      abilities: [{ type: 'income', perSec: 5 }, { type: 'limit', n: 3 }],
      look: { shape: 'bean', color: '#ffd54f', color2: '#bf9000', prop: 'basket', size: 1 },
      desc: '本拠地の前で大豆をかせぐ。場にいる間、大豆+5/秒（3体まで）。動かない。' },
    { id: 'chokkinbako', name: 'ちょっきんばこ', frame: 'スタミナ', arch: 'ramp', ai: 'econ',
      hp: 200, atk: 10, rate: 1.5, pre: 0.3, range: 120, area: false, speed: 40,
      cost: 300, cd: 20,
      abilities: [{ type: 'bank', cap: 600, income: 2 }],
      look: { shape: 'crabbox', color: '#f87858', color2: '#a81000', size: 1.05 },
      desc: 'カニみたいな ちょきんばこ。出した瞬間、さいふの上限+600・収入+2/秒（ずっと続く）。本体はよわい。' },
    { id: 'kinnodaizu', name: 'きんのだいず', frame: 'スタミナ', arch: 'ramp', ai: 'econ',
      hp: 550, atk: 20, rate: 1.2, pre: 0.25, range: 140, area: false, speed: 40,
      cost: 320, cd: 15,
      abilities: [{ type: 'bountyUp', mult: 2 }],
      look: { shape: 'bean', color: '#ffe599', color2: '#bf9000', prop: 'crown', size: 1.05 },
      desc: '場にいる間、敵を倒して得る大豆が2倍（重ねがけ不可）。' },
    { id: 'shacho', name: 'シャチョー', frame: 'スタミナ', arch: 'ramp', ai: 'econ',
      hp: 350, atk: 0, rate: 1, pre: 0.2, range: 0, area: false, speed: 110,
      cost: 300, cd: 15,
      abilities: [{ type: 'commute', amt: 80 }, { type: 'limit', n: 3 }],
      look: { shape: 'human', color: '#f0d0b0', color2: '#2038ec', face: 'mustache', prop: 'brief', size: 1 },
      desc: '前線と本拠地をいったりきたり。攻撃はしないが、本拠地にもどるたびに大豆+80。' },
    { id: 'kanisoi', name: 'かにそい', frame: 'スタミナ', arch: 'ramp', ai: 'bigwall',
      hp: 3000, atk: 90, rate: 1.6, pre: 0.35, range: 150, area: false, speed: 35, kb: 3,
      cost: 950, cd: 20, tags: ['big'],
      abilities: [{ type: 'crit', chance: 0.25 }, { type: 'immune', list: ['knock'] }],
      look: { shape: 'crab', color: '#e06666', color2: '#f2d27a', prop: 'none', size: 1.6 },
      desc: 'だいず×カニのモンスター。分厚い体で前線を支える。ちょっきん！は25%で会心。' },
    { id: 'awanizaru', name: 'アワニザル', frame: 'スタミナ', arch: 'ramp', ai: 'bomb',
      hp: 7000, atk: 450, rate: 3.0, pre: 0.9, range: 280, area: true, speed: 30, kb: 2,
      cost: 2200, cd: 40, bounty: 900, tags: ['big'],
      abilities: [{ type: 'immune', list: ['slow', 'stop', 'weaken', 'knock'] }],
      look: { shape: 'monkey', color: '#ac7c00', color2: '#503000', prop: 'none', size: 2.6 },
      desc: '山のように大きなサル。鈍足・停止・弱体・ふっとばしが効かない。' },
    { id: 'rainbowraji', name: 'レインボーラジ', frame: 'スタミナ', arch: 'ramp', ai: 'bomb',
      hp: 1500, atk: 80, rate: 2.8, pre: 0.5, range: 460, area: true, speed: 45, kb: 1,
      cost: 2000, cd: 40, bounty: 650, tags: ['big'],
      abilities: [{ type: 'ld', min: 250 }, { type: 'multiHit', n: 3 }, { type: 'immune', list: ['slow', 'stop', 'weaken', 'knock'] }],
      look: { shape: 'bird', color: '#ff99cc', color2: '#66ccff', prop: 'rainbow', fly: true, size: 1.5 },
      desc: '3枚羽の虹色の鳥。遠くの敵へ「きらめくはね」3かいヒット。近すぎる敵には当たらない。' },
    { id: 'bakapan', name: 'バカパン', frame: 'スタミナ', arch: 'ramp', ai: 'bomb',
      hp: 9000, atk: 1200, rate: 7, pre: 1.5, range: 2700, area: false, speed: 0, kb: 0,
      cost: 3000, cd: 60, bounty: 1000, tags: ['big'],
      abilities: [{ type: 'baseSnipe', guard: 350 }, { type: 'immune', list: ['slow', 'stop', 'weaken', 'knock'] }, { type: 'limit', n: 1 }],
      look: { shape: 'bread', color: '#e0a050', color2: '#a05a20', size: 2.6 },
      desc: 'ばかでかい パン。動かずに相手の本拠地をねらう超こうげき。本拠地の近くに敵がいると、その敵に当たる。' },

    // ---------------- ディフェンス ----------------
    { id: 'ishigaki', name: 'いしがきまめ', frame: 'ディフェンス', arch: 'ctrl', ai: 'wall',
      hp: 1600, atk: 8, rate: 2, pre: 0.3, range: 110, area: false, speed: 40, kb: 4,
      cost: 380, cd: 10,
      look: { shape: 'wall', color: '#b7b7b7', color2: '#666666', prop: 'stone', size: 1.35 },
      desc: '石垣のようにかたい超壁役。とにかく時間をかせぐ。' },
    { id: 'sakuranbima', name: 'サクランビマー', frame: 'ディフェンス', arch: 'ctrl', ai: 'control',
      hp: 320, atk: 40, rate: 1.6, pre: 0.4, range: 300, area: true, speed: 50,
      cost: 360, cd: 9,
      abilities: [{ type: 'slow', chance: 1, dur: 3, mult: 0.35 }],
      look: { shape: 'cherry', color: '#f83800', color2: '#a81000', size: 1 },
      desc: 'サクランボの形のキノコ。範囲攻撃で当たった敵を3秒間「鈍足」にする。' },
    { id: 'aoraji', name: 'アオラジ', frame: 'ディフェンス', arch: 'ctrl', ai: 'control',
      hp: 270, atk: 30, rate: 1.8, pre: 0.4, range: 240, area: true, speed: 65,
      cost: 330, cd: 9,
      abilities: [{ type: 'knock', chance: 0.4 }],
      look: { shape: 'bird', color: '#6fa8dc', color2: '#0b5394', prop: 'none', fly: true, size: 1 },
      desc: '3枚羽の青い鳥。「ホフホフ」の風で当たった敵を40%でふっとばす。' },
    { id: 'kooorioni', name: 'こおりおに', frame: 'ディフェンス', arch: 'ctrl', ai: 'control',
      hp: 280, atk: 30, rate: 2.0, pre: 0.5, range: 420, area: false, speed: 50,
      cost: 380, cd: 10,
      abilities: [{ type: 'stop', chance: 0.6, dur: 2 }],
      look: { shape: 'oni', color: '#cfe2f3', color2: '#3d85c6', prop: 'ice', size: 1.05 },
      desc: '長い射程から氷のつぶて。60%で敵を2秒「停止」させる。' },
    { id: 'maa', name: 'マー', frame: 'ディフェンス', arch: 'ctrl', ai: 'control',
      hp: 300, atk: 30, rate: 1.6, pre: 0.4, range: 260, area: true, speed: 55,
      cost: 300, cd: 8,
      abilities: [{ type: 'weaken', chance: 1, dur: 4, mult: 0.4 }],
      look: { shape: 'mush', color: '#c27ba0', color2: '#741b47', prop: 'none', size: 1 },
      desc: '範囲攻撃で、当たった敵の攻撃力を4秒間40%にする。' },
    { id: 'iyashi', name: 'いやしまめ', frame: 'ディフェンス', arch: 'ctrl', ai: 'support',
      hp: 260, atk: 0, rate: 1, pre: 0.2, range: 330, area: false, speed: 55,
      cost: 300, cd: 12,
      abilities: [{ type: 'healAura', radius: 280, amt: 60, every: 2 }],
      look: { shape: 'bean', color: '#d9ead3', color2: '#93c47d', prop: 'cross', size: 1 },
      desc: '十字架をかかげて、2秒ごとにまわりの味方の体力を60回復。' },
    { id: 'gshark', name: '強盗のシャーク', frame: 'ディフェンス', arch: 'ctrl', ai: 'control',
      hp: 420, atk: 35, rate: 1.3, pre: 0.3, range: 160, area: false, speed: 60,
      cost: 320, cd: 9, tags: ['shark'],
      abilities: [{ type: 'burn', amt: 12 }],
      look: { shape: 'sharkman', color: '#3cbcfc', color2: '#0058f8', size: 1.1 },
      desc: '青い肌とモヒカンのシャーク。攻撃を当てるたびに相手の大豆を12へらす。' },
    { id: 'fshark', name: '炎のシャーク', frame: 'ディフェンス', arch: 'ctrl', ai: 'bigwall',
      hp: 2200, atk: 180, rate: 3.2, pre: 0.8, range: 200, area: true, speed: 40, kb: 3,
      cost: 800, cd: 18, tags: ['shark'],
      abilities: [{ type: 'pack', tag: 'shark', radius: 9999, atk: 0.15, max: 5 }],
      look: { shape: 'shark', color: '#f87858', color2: '#a81000', prop: 'flame', size: 1.5 },
      desc: '前に出て、ゆっくりだが強力な炎の範囲攻撃。場のシャークの数だけ強くなる。' },

    // ---------------- きほん（対策・特殊） ----------------
    { id: 'shark', name: 'シャーク', frame: 'きほん', arch: 'neutral', ai: 'antibig',
      hp: 400, atk: 80, rate: 1.3, pre: 0.3, range: 170, area: false, speed: 70,
      cost: 400, cd: 10, tags: ['shark'],
      abilities: [{ type: 'strong', tag: 'big', mult: 3 }],
      look: { shape: 'shark', color: '#9c9cbc', color2: '#fcfcfc', size: 1.05 },
      desc: '大型キャラに3倍ダメージ。スタミナ対策のきりふだ。' },
    { id: 'fukuramufukurou', name: 'ふくらむふくろう', frame: 'きほん', arch: 'neutral', ai: 'rush',
      hp: 120, atk: 500, rate: 1, pre: 0.3, range: 140, area: true, speed: 130,
      cost: 300, cd: 10, tags: ['small'],
      abilities: [{ type: 'kamikaze' }],
      look: { shape: 'owl', color: '#ac7c00', color2: '#fce0a8', fly: true, size: 1 },
      desc: '敵に近づくと ぷくーっと ふくらんで大爆発（範囲500ダメージ）。1回で消える。' },
    { id: 'dancerraji', name: 'ダンサーラジ', frame: 'きほん', arch: 'neutral', ai: 'dps',
      hp: 500, atk: 50, rate: 1.4, pre: 0.3, range: 150, area: false, speed: 60,
      cost: 320, cd: 9,
      abilities: [{ type: 'survive' }, { type: 'grow', atk: 0.2, max: 2 }],
      look: { shape: 'bird', color: '#f878f8', color2: '#6844fc', prop: 'ribbon', fly: true, size: 1.05 },
      desc: 'おどるラジ。1度だけ体力1で耐える。敵を倒すたびに攻撃力+20%（最大2倍）。（見た目・性能は仮）' },

    // ---------------- メタ（ふだんは割高。とくていの相手に強い） ----------------
    { id: 'tshark', name: '盾のシャーク', frame: 'メタ', arch: 'neutral', ai: 'wall',
      hp: 1200, atk: 10, rate: 2, pre: 0.3, range: 110, area: false, speed: 40, kb: 3,
      cost: 360, cd: 20, tags: ['shark'],
      abilities: [{ type: 'autoDeploy', chance: 0.1, cd: 12 }],
      look: { shape: 'shark', color: '#3cbcfc', color2: '#fcfcfc', prop: 'shield', size: 1.15 },
      desc: '編成に入れておくと、自分の城がダメージを受けたとき10%で タダで自動出撃（12秒に1回まで）。速攻対策。' },
    { id: 'kinkoban', name: 'きんこばん', frame: 'メタ', arch: 'neutral', ai: 'meta',
      hp: 400, atk: 15, rate: 1.5, pre: 0.3, range: 130, area: false, speed: 40,
      cost: 250, cd: 20,
      abilities: [{ type: 'guardMoney' }],
      look: { shape: 'safe', color: '#9c9c9c', color2: '#5c5c5c', size: 1 },
      desc: '場にいる間、相手の攻撃で自分の大豆がへらない（ぬすみ・もやすを無効）。' },
  ];

  // 編成画面のタブ（コストの重さ）
  NV.COST_TABS = [
    { k: 'all', label: 'ぜんぶ' },
    { k: 'light', label: 'かるい', sub: '〜249', min: 0, max: 249 },
    { k: 'mid', label: 'ふつう', sub: '250〜399', min: 250, max: 399 },
    { k: 'heavy', label: 'おもい', sub: '400〜999', min: 400, max: 999 },
    { k: 'super', label: 'ちょうおもい', sub: '1000〜', min: 1000, max: 1e9 },
  ];

  // おまかせ編成（CPUもこれを使う）
  NV.PRESETS = [
    { id: 'beat',  arch: 'beat', name: 'ラッシュ',      units: ['sankyoudai', 'ouendan', 'ouenoni', 'onisoisama', 'onooni'],
      desc: 'だいずさんきょうだいの数と、おうえんで強くした攻撃でいっきに押す。' },
    { id: 'beat2', arch: 'beat', name: 'ごうとう速攻',  units: ['daizuhei', 'goutou', 'interimegane', 'yuniyuni', 'fukuramufukurou'],
      desc: 'すばやいキャラで城にとりつき、大豆をぬすんで相手の貯金をじゃまする。' },
    { id: 'broco', arch: 'beat', name: 'ブロコリー速攻', units: ['broccoli', 'brocking', 'broblo', 'ouendan', 'ouenoni'],
      desc: 'ブロコリーを増やして なかま強化。ブロブロ君のふっとばしで前線を押しこむ。' },
    { id: 'ramp',  arch: 'ramp', name: '大巨人',        units: ['kabemame', 'kanezuru', 'chokkinbako', 'kanisoi', 'awanizaru'],
      desc: '壁で守りながら はたけを育て、アワニザルで押しつぶす。' },
    { id: 'ramp2', arch: 'ramp', name: '虹の鳥',        units: ['kabemame', 'kanezuru', 'chokkinbako', 'noppo', 'rainbowraji'],
      desc: 'はたけとちょっきんばこで貯めて、のっぽまめとレインボーラジで遠くから焼きはらう。' },
    { id: 'shacho', arch: 'ramp', name: 'シャチョー',   units: ['kabemame', 'kanezuru', 'shacho', 'chokkinbako', 'bakapan'],
      desc: 'シャチョーとかねづるで大豆をためこみ、バカパンで本拠地をうちぬく。' },
    { id: 'ctrl',  arch: 'ctrl', name: '鉄壁',          units: ['ishigaki', 'sakuranbima', 'aoraji', 'noppo', 'iyashi'],
      desc: '超かたい壁と回復で時間をかせぎ、鈍足とふっとばしで寄せつけない。' },
    { id: 'ctrl2', arch: 'ctrl', name: '氷と毒',        units: ['kabemame', 'kooorioni', 'maa', 'noppo', 'shark'],
      desc: '停止と弱体で止めて、大型には シャーク。スタミナにも戦える型。' },
    { id: 'shark', arch: 'ctrl', name: 'シャーク軍団',  units: ['tshark', 'gshark', 'fshark', 'shark', 'iyashi'],
      desc: 'シャークを並べて炎のシャークを強化。強盗のシャークで相手の大豆もへらす。' },
  ];


  // 名前を変えたキャラの古いID（保存済みの編成を引きつぐ）
  NV.ID_ALIAS = { kakeushi: 'yuniyuni', tokinokoe: 'ouenoni', chokinbako: 'chokkinbako', daidara: 'awanizaru', yowarase: 'maa',
    shirokuzushi: 'onisoisama', mamedorobou: 'goutou', tebayamame: 'interimegane', shuukaku: 'kanezuru',
    noroimame: 'sakuranbima', onitaiji: 'shark', bakudanmame: 'fukuramufukurou', tsuyomame: 'dancerraji' };
  NV.fixId = id => NV.ID_ALIAS[id] || id;

  // ---- 補助 ----
  NV.UNIT_INDEX = {};
  NV.UNITS.forEach((u, i) => {
    u.idx = i;
    u.tags = u.tags || [];
    u.abilities = u.abilities || [];
    if (u.bounty == null) u.bounty = Math.round(u.cost * NV.CONFIG.BOUNTY_RATE);
    // 攻撃力0でも、ふっとばし・もやす などの効果だけの攻撃をするキャラ
    u.attacks = u.atk > 0 || u.abilities.some(a => a.type === 'knock' || a.type === 'burn' || a.type === 'steal');
    NV.UNIT_INDEX[u.id] = u;
  });
  NV.ab = (def, type) => def.abilities.find(a => a.type === type) || null;

  const pct = v => Math.round(v * 100) + '%';
  // 一覧用の短い能力名
  NV.abilityShort = function (def) {
    const out = [];
    for (const a of def.abilities) {
      const c = a.chance != null && a.chance < 1 ? pct(a.chance) : '';
      switch (a.type) {
        case 'slow': out.push('鈍足' + c); break;
        case 'stop': out.push('停止' + c); break;
        case 'weaken': out.push('弱体' + c); break;
        case 'knock': out.push(a.sure ? 'かくていのけぞり' : 'ふっとばし' + c); break;
        case 'pack': out.push('なかま強化'); break;
        case 'spawner': out.push('しょうかん'); break;
        case 'burn': out.push('大豆をへらす'); break;
        case 'guardMoney': out.push('大豆まもる'); break;
        case 'autoDeploy': out.push('自動出撃'); break;
        case 'commute': out.push('大豆はこび'); break;
        case 'baseSnipe': out.push('城ねらい'); break;
        case 'crit': out.push('かいしん' + c); break;
        case 'strong': out.push('大型に' + a.mult + '倍'); break;
        case 'baseDmg': out.push('城に' + a.mult + '倍'); break;
        case 'steal': out.push('大豆ぬすみ'); break;
        case 'multiHit': out.push(a.n + 'かいヒット'); break;
        case 'ld': out.push('遠方'); break;
        case 'kamikaze': out.push('じばく'); break;
        case 'aura': out.push('まわり強化'); break;
        case 'healAura': out.push('回復'); break;
        case 'income': out.push('大豆+' + a.perSec + '/秒'); break;
        case 'discount': out.push('コスト減'); break;
        case 'cdBoost': out.push('再生産UP'); break;
        case 'bountyUp': out.push('撃破大豆×' + a.mult); break;
        case 'warcry': out.push('全体強化'); break;
        case 'bank': out.push('さいふUP'); break;
        case 'swarm': out.push(a.n + '体出撃'); break;
        case 'explode': out.push('倒れて爆発'); break;
        case 'refund': out.push('大豆返却'); break;
        case 'ghost': out.push('すりぬけ'); break;
        case 'survive': out.push('1回たえる'); break;
        case 'grow': out.push('成長'); break;
        case 'immune': out.push(a.list.length >= 4 ? '状態異常無効' : a.list.map(x => ({ slow: '鈍足', stop: '停止', weaken: '弱体', knock: 'ふっとび' })[x]).join('/') + '無効'); break;
      }
    }
    if (def.area && def.atk) out.unshift('はんい');
    return out.length ? out.join('・') : 'なし';
  };
  // 攻撃力×攻撃頻度
  NV.attackText = function (def) {
    if (!def.atk) return def.attacks ? `ダメージなし × ${def.rate}秒ごと` : 'こうげきしない';
    const mh = NV.ab(def, 'multiHit');
    return `${def.atk}${mh ? '×' + mh.n : ''} × ${def.rate}秒ごと`;
  };
  NV.dps = def => def.atk ? Math.round(def.atk * ((NV.ab(def, 'multiHit') || {}).n || 1) / def.rate) : 0;
  NV.abilityText = function (a) {
    switch (a.type) {
      case 'slow': return `${a.chance < 1 ? pct(a.chance) + 'で' : ''}鈍足 ${a.dur}秒（速さ${pct(a.mult)}）`;
      case 'stop': return `${a.chance < 1 ? pct(a.chance) + 'で' : ''}停止 ${a.dur}秒`;
      case 'weaken': return `${a.chance < 1 ? pct(a.chance) + 'で' : ''}攻撃力ダウン ${a.dur}秒（${pct(a.mult)}に）`;
      case 'knock': return a.sure ? `当たった敵を かならず のけぞらせる${a.perTag ? '（なかまの数で遠くへ）' : ''}` : `${a.chance < 1 ? pct(a.chance) + 'で' : ''}ふっとばす`;
      case 'pack': return `${a.radius >= 9999 ? '場' : 'まわり'}の${a.tag === 'broco' ? 'ブロコリー' : a.tag === 'shark' ? 'シャーク' : a.tag}1体ごとに 攻撃+${pct(a.atk)}${a.spd ? '・速さ+' + pct(a.spd) : ''}（${a.max}体まで）`;
      case 'spawner': return `${a.every}秒ごとに ${(NV.UNIT_INDEX[a.unit] || {}).name || a.unit} をよびだす`;
      case 'burn': return `攻撃を当てるたびに 相手の大豆を${a.amt}へらす`;
      case 'guardMoney': return '場にいる間 自分の大豆が 相手の攻撃でへらない';
      case 'autoDeploy': return `城がダメージを受けると ${pct(a.chance)}で タダで自動出撃（${a.cd}秒に1回まで）`;
      case 'commute': return `前線と本拠地をいったりきたり。もどるたびに 大豆+${a.amt}`;
      case 'baseSnipe': return `相手の本拠地をねらう（本拠地から${a.guard}以内に敵がいれば その敵に当たる）`;
      case 'crit': return `${pct(a.chance)}でクリティカル（2倍）`;
      case 'strong': return `${a.tag === 'big' ? '大型' : a.tag}に${a.mult}倍ダメージ`;
      case 'baseDmg': return `本拠地へのダメージ${a.mult}倍`;
      case 'steal': return `本拠地をたたくたびに相手の大豆を${a.amt}ぬすむ`;
      case 'multiHit': return `${a.n}かいヒット`;
      case 'ld': return `遠方攻撃（${a.min}〜射程）`;
      case 'kamikaze': return '1回攻撃すると消える';
      case 'aura': return `周囲${a.radius}の味方 攻撃+${pct(a.atk)}${a.spd ? '・速さ+' + pct(a.spd) : ''}`;
      case 'healAura': return `${a.every}秒ごとに周囲${a.radius}の味方を${a.amt}回復`;
      case 'income': return `場にいる間 大豆+${a.perSec}/秒`;
      case 'discount': return `場にいる間 召喚コスト-${pct(a.pct)}`;
      case 'cdBoost': return `場にいる間 再生産${pct(a.pct)}速く`;
      case 'bountyUp': return `場にいる間 撃破大豆×${a.mult}`;
      case 'warcry': return `召喚時 味方全員 攻撃+${pct(a.atk)}・速さ+${pct(a.spd)}（${a.dur}秒）`;
      case 'bank': return `召喚時 さいふ上限+${a.cap}・収入+${a.income}/秒（永続）`;
      case 'swarm': return `${a.n}体同時に出撃`;
      case 'explode': return `倒れると爆発（${a.dmg}ダメージ）`;
      case 'refund': return `倒れると大豆${a.amt}が戻る`;
      case 'ghost': return '敵キャラをすりぬけて本拠地だけをねらう';
      case 'survive': return '1度だけ体力1で耐える';
      case 'grow': return `撃破ごとに攻撃+${pct(a.atk)}（最大${a.max}倍）`;
      case 'immune': return a.list.map(s => ({ slow: '鈍足', stop: '停止', weaken: '弱体', knock: 'ふっとばし' })[s]).join('・') + '無効';
      case 'limit': return `場に${a.n}体まで`;
      default: return a.type;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
