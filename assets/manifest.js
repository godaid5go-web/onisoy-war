/* =========================================================================
 *  素材リスト（後入れ用）
 *  ファイルを assets/ フォルダに置いて、ここにパスを書くだけで差し替わります。
 *  空欄（''）や書いていないものは、仮のグラフィック・仮の音が使われます。
 *
 *  ■ キャラ画像（units）
 *    向きは「左向き」（自軍が進む方向）で描いてください。相手側は自動で反転します。
 *    walk   : 歩き・待機の画像
 *    attack : 攻撃中の画像（省略すると walk を使う）
 *    icon   : 召喚ボタン・編成画面のアイコン（正方形推奨。省略すると walk を使う）
 *    frames : 横に並べたコマ数（パラパラ漫画のスプライトシート。1なら1枚絵）
 *    fps    : コマ送りの速さ
 *    height : 画面上の高さ（ドット数）。省略すると画像の1ピクセル＝1ドットで表示
 *             ファミコン風なら16×16くらいで描くのがおすすめ（仮グラの だいずへい は 16×17ドット）
 *    footY  : 画像の下から足元までの余白（0〜1、画像の高さに対する割合）
 *
 *  ■ 効果音（se）・BGM（bgm）
 *    assets/se/tap.mp3 のように「下のなまえ.mp3」で置けば、ここを書かなくても自動で鳴ります。
 *    ogg / wav / m4a や別の名前のときだけ、ここにパスを書いてください。BGMはループ再生。
 * ========================================================================= */
window.NV_ASSETS = {
  units: {
    // 例:
    // daizuhei: { walk: 'assets/img/daizuhei_walk.png', attack: 'assets/img/daizuhei_attack.png',
    //             icon: 'assets/img/daizuhei_icon.png', frames: 4, fps: 8, footY: 0 },
  },

  // 本拠地: 自分の城（右側）と相手の城（左側）。左向き・右向きはそのまま表示します
  bases: {
    mine: '',      // 例: 'assets/img/base_mine.png'
    enemy: '',     // 例: 'assets/img/base_enemy.png'
    height: 0,     // 高さ（ドット数）。0なら画像そのままの大きさ（仮グラの城は 56×74ドット）
  },

  // 背景: 空（画面いっぱいに引きのばし）と地面（横にくりかえし）
  bg: {
    sky: '',       // 例: 'assets/img/sky.png'
    ground: '',    // 例: 'assets/img/ground.png'
  },

  // エフェクト（横並びスプライトシート可）: { src, frames, fps, size }
  fx: {
    hit: null,     // 例: { src: 'assets/img/fx_hit.png', frames: 5, fps: 20, size: 70 }
    area: null,
    death: null,
    boom: null,
    summon: null,
  },

  se: {
    tap: '',       // ボタン
    summon: '',    // 召喚
    hit: '',       // 単体攻撃ヒット
    hitArea: '',   // 範囲攻撃ヒット
    kb: '',        // のけぞり
    death: '',     // 撃破
    coin: '',      // 大豆ゲット
    baseHit: '',   // 本拠地にダメージ
    farm: '',      // はたけレベルアップ
    warcry: '',    // 全体強化
    boom: '',      // 爆発
    steal: '',     // 大豆をぬすまれた/ぬすんだ
    crit: '',      // クリティカル
    multi: '',     // Nかいヒット
    start: '',     // バトル開始
    win: '',       // 勝ち
    lose: '',      // 負け
    deny: '',      // 出せない時
  },

  bgm: {
    menu: '',      // 例: 'assets/bgm/menu.mp3'
    battle: '',
    result: '',
  },
};
