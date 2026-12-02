// 設定の一覧と、設定から MuJoCo のモデル (MJCF) を組み立てる部分。
// 単位: 画面では cm・g・度、物理の中では m・kg・rad。座標は x=右、y=奥、z=上。

// live: true は動かした瞬間に効く。false は台や箱の形が変わるので配置を最初に戻す。
// options があるものは選択式。showIf があるものは、条件に合うときだけ出す。
export const PARAMS = [
  { group: '台の種類', id: 'stage', label: '遊び方', unit: '', options: [0, 1], optionLabels: ['橋渡し (アーム)', 'リングフック'], def: 0, live: false, hint: 'リングフックは、アームの代わりにチェーンとリングを吊り、土台のフックに掛けて釣り上げる' },
  { group: '機械', mode: 'bridge', id: 'powerL', label: '左アームの力', unit: 'g', min: 0, max: 300, step: 5, def: 100, live: true, hint: '爪先が閉じる向きに押す力' },
  { group: '機械', mode: 'bridge', id: 'powerR', label: '右アームの力', unit: 'g', min: 0, max: 300, step: 5, def: 100, live: true, hint: '爪先が閉じる向きに押す力' },
  { group: '機械', mode: 'bridge', id: 'liftMult', label: '上昇中の力の倍率', unit: '倍', min: 1, max: 3, step: 0.1, def: 1, live: true, hint: '上がる間だけ強く掴む' },
  { group: '機械', id: 'moveSpeed', label: '移動の速さ', unit: 'cm/秒', min: 5, max: 30, step: 1, def: 14, live: true },
  { group: '機械', mode: 'bridge', id: 'pushForce', label: '押し込みの力', unit: 'g', min: 50, max: 3000, step: 50, def: 1200, live: true, hint: 'この力で押し返されるまで下りる。止まった後も掛かり続ける' },
  { group: '機械', mode: 'bridge', id: 'descentLimit', label: '下降制限 (爪先の高さ)', unit: 'cm', min: 0, max: 40, step: 1, def: 16, live: true, hint: '床からの高さ。0 で制限なし' },
  { group: '機械', id: 'bodyLoose', label: '本体のぐらつき', unit: '%', min: 0, max: 100, step: 5, def: 50, live: true, hint: '大きいほど、押されて傾く・ねじれる (あそびを越えた先の固さ)' },
  { group: '機械', id: 'descentTwist', label: '下降中のねじれ', unit: '度', min: -30, max: 30, step: 1, def: 10, live: true, hint: '一番下まで下りたときの角度。下りるほどねじれ、上がると戻る' },
  { group: '機械', mode: 'bridge', id: 'armLoose', label: 'アームのゆるさ', unit: '%', min: 0, max: 100, step: 5, def: 50, live: true, hint: '大きいほど、押されて余計に開く (遊び 1〜15 度)・前後にしなる' },
  { group: '機械', mode: 'bridge', id: 'armSize', label: 'アームのサイズ', unit: '', options: [1, 3, 5, 0], optionLabels: ['1 号', '3 号', '5 号', '自由'], def: 3, live: false, hint: '開き幅は 1 号 21.5cm / 3 号 33cm / 5 号 37cm (プラアームの規格)' },
  { group: '機械', mode: 'bridge', id: 'armUpper', label: 'ひじまでの長さ', unit: 'cm', min: 4, max: 18, step: 0.5, def: 12.5, live: false, showIf: (p) => p.armSize === 0, hint: '付け根からひじまで。短くするとひじが上がる' },
  { group: '機械', mode: 'bridge', id: 'armLower', label: 'ひじから先の長さ', unit: 'cm', min: 8, max: 26, step: 0.5, def: 22, live: false, showIf: (p) => p.armSize === 0 },
  { group: '機械', mode: 'bridge', id: 'elbowAngle', label: 'ひじの角度', unit: '度', min: 70, max: 150, step: 1, def: 90, live: false, hint: '上の辺と下の辺のなす角。小さいほど、先が内側へ入る' },
  { group: '機械', mode: 'bridge', id: 'openAuto', label: 'アームの開き方', unit: '', options: [1, 0], optionLabels: ['規格の幅まで', '自分で決める'], def: 1, live: true, hint: '1・3・5 号は規格の開き幅まで。自由サイズは、先がひじの真下に来るまで', note: (p) => `いまの開き幅は ${(openWidthM(p) * 100).toFixed(1)} cm (アームの先から先まで)` },
  { group: '機械', mode: 'bridge', id: 'openWidth', label: 'アームの開き幅', unit: 'cm', min: 12, max: 40, step: 0.5, def: 33, live: true, showIf: (p) => p.openAuto === 0 },
  { group: '機械', mode: 'bridge', id: 'clawAngle', label: '爪の角度', unit: '度', min: 90, max: 180, step: 5, def: 155, live: false, hint: 'アームの先と爪のなす角。90 で直角、大きいほど寝る' },
  { group: '機械', mode: 'bridge', id: 'clawMu', label: '爪先の滑り止め', unit: '', min: 0.05, max: 1.5, step: 0.05, def: 0.25, live: true, hint: '0.25 素の爪 / 0.7 ゴム付き / 1.2 強いゴム' },

  // 機械のしくみから出る動き。数字は実機を測った値ではなく、目分量。0 にすると、その仕組みは無いのと同じになる。
  { group: '移動と軸のしくみ', id: 'accelTime', label: '動き出しの時間', unit: '秒', min: 0, max: 0.5, step: 0.01, def: 0.08, live: true, hint: 'ボタンを押してから、決めた速さになるまで。0 でいきなり動く' },
  { group: '移動と軸のしくみ', id: 'stopTime', label: '止まるまでの時間', unit: '秒', min: 0, max: 0.5, step: 0.01, def: 0.08, live: true, hint: '惰性。0 でその場に止まる', note: (p) => `ボタンを離してから 約 ${(p.moveSpeed * p.stopTime / 2 * 10).toFixed(1)} mm 進んで止まる` },
  { group: '移動と軸のしくみ', id: 'beltLoose', label: 'ベルトのゆるさ', unit: '%', min: 0, max: 100, step: 5, def: 30, live: true, hint: 'ゆるいほど、動き出しと停止で台車が前後に揺り返す' },
  { group: '移動と軸のしくみ', id: 'driveSlack', label: '駆動のあそび', unit: 'mm', min: 0, max: 6, step: 0.5, def: 1, live: true, hint: 'ギアとベルトのガタ。この幅は、台車がモーターと関係なく動ける' },
  { group: '移動と軸のしくみ', id: 'shaftPlay', label: '軸の付け根のあそび', unit: '度', min: 0, max: 4, step: 0.1, def: 1, live: true, hint: '力が掛からずに傾く角度。この中は重さで振り子のように揺れ、越えると「本体のぐらつき」の固さで押し返す', note: (p) => `深く下りたとき (軸 50cm) の先の振れは 片側 約 ${(500 * Math.tan(p.shaftPlay * Math.PI / 180)).toFixed(0)} mm` },
  { group: '移動と軸のしくみ', id: 'shaftFlex', label: '軸のしなり', unit: '%', min: 0, max: 100, step: 5, def: 50, live: true, hint: '大きいほど、軸が弓なりに曲がり、本体が斜めになりやすい。長く伸びた軸ほど曲がる。0 で曲がらない棒' },
  { group: '移動と軸のしくみ', id: 'headPlay', label: '本体の首のあそび', unit: '度', min: 0, max: 6, step: 0.2, def: 1.2, live: true, hint: '軸の先で、本体だけがカクッと傾く角度' },
  { group: '移動と軸のしくみ', id: 'yawPlay', label: 'ねじれのあそび', unit: '度', min: 0, max: 10, step: 0.5, def: 1.5, live: true, hint: '力が掛からずに回る角度' },
  { group: '移動と軸のしくみ', id: 'shaftGrip', label: 'あそびの渋さ', unit: '%', min: 0, max: 100, step: 5, def: 40, live: true, hint: '小さいほど、止まった後いつまでもカタカタ揺れる' },
  { group: '移動と軸のしくみ', mode: 'bridge', id: 'armPlay', label: 'アームの付け根のあそび', unit: '度', min: 0, max: 8, step: 0.5, def: 2, live: true, hint: '前後にカタつく角度。越えると「アームのゆるさ」の固さでしなる' },

  { group: 'リングとチェーン', mode: 'hook', id: 'chainLen', label: 'チェーンの長さ', unit: 'cm', min: 8, max: 40, step: 1, def: 22, live: false, hint: '長いほど、ゆっくり大きく揺れる' },
  { group: 'リングとチェーン', mode: 'hook', id: 'chainMass', label: 'チェーンの重さ', unit: 'g', min: 2, max: 60, step: 1, def: 12, live: false, hint: '紐なら 2〜5g、金属のチェーンなら 10g 以上' },
  { group: 'リングとチェーン', mode: 'hook', id: 'ringDia', label: 'リングの直径', unit: 'cm', min: 4, max: 16, step: 0.5, def: 10, live: false, hint: '外側の直径' },
  { group: 'リングとチェーン', mode: 'hook', id: 'ringWire', label: 'リングの太さ', unit: 'mm', min: 2, max: 8, step: 0.5, def: 3, live: false, note: (p) => `いまのリングの重さは 約 ${(hookDims(p).ringMass * 1000).toFixed(0)} g (鉄として計算)`, hint: '画面では見やすいように、リングとフックを約 2 倍の太さで描いています (当たり方はこの太さのまま)' },
  { group: 'リングとチェーン', mode: 'hook', id: 'ringYaw', label: 'リングの向き', unit: '度', min: 0, max: 90, step: 5, def: 0, live: false, hint: '0 で正面から丸く見える。90 で横から丸く見える' },
  { group: 'リングとチェーン', mode: 'hook', id: 'ringMu', label: 'リングの滑りにくさ', unit: '', min: 0.05, max: 1, step: 0.05, def: 0.25, live: true, hint: '土台やフックの上での滑り。小さいほどよく滑る' },
  { group: 'リングとチェーン', mode: 'hook', id: 'swingDamp', label: '揺れの収まりやすさ', unit: '%', min: 0, max: 100, step: 5, def: 30, live: true, hint: '小さいほど、いつまでも揺れる' },
  { group: 'リングとチェーン', mode: 'hook', id: 'ringDrop', label: 'いちばん下でのリングの高さ', unit: 'cm', min: -15, max: 15, step: 0.5, def: -2, live: true, hint: '土台の上面から、リングの下の端まで。マイナスは着地して、そのぶんチェーンがたるむ' },

  { group: '台', mode: 'bridge', id: 'barCount', label: 'バーの本数', unit: '本', options: [2, 4], def: 2, live: false, hint: '4 本は平行に並べる (隙間が 3 つ)' },
  { group: '台', id: 'barMu', label: 'バーの滑り止め', unit: '', min: 0.05, max: 1.5, step: 0.05, def: 0.6, live: true, hint: '0.2 つるつる / 0.6 ふつう / 1.2 強いゴム' },
  { group: '台', mode: 'bridge', id: 'barGap', label: 'バーの隙間', unit: 'cm', min: 4, max: 24, step: 0.5, def: 15, live: false, hint: '4 本のときは内側 2 本の隙間' },
  { group: '台', mode: 'bridge', id: 'outerGap', label: '外側バーとの隙間', unit: 'cm', min: 2, max: 14, step: 0.5, def: 6, live: false, showIf: (p) => p.barCount === 4, hint: '内側のバーと外側のバーの間' },
  { group: '台', mode: 'bridge', id: 'outerRise', label: '外側バーの高さ', unit: 'cm', min: -6, max: 6, step: 0.5, def: 0, live: false, showIf: (p) => p.barCount === 4, hint: '内側と比べた高さ。マイナスで 2 段になる' },
  { group: '台', mode: 'hook', id: 'hbarGap', label: 'バーの隙間', unit: 'cm', min: 3, max: 20, step: 0.5, def: 6, live: false, hint: '土台を渡してある 2 本のバーの隙間' },
  { group: '台', id: 'barSplay', label: '末広がりの角度', unit: '度', min: 0, max: 12, step: 0.5, def: 0, live: false, hint: '右へ行くほど隙間が広がる' },
  { group: '台', id: 'barDrop', label: '手前バーの下がり', unit: 'cm', min: -4, max: 4, step: 0.5, def: 0, live: false, hint: 'マイナスで手前が高くなる' },

  { group: '土台とフック', mode: 'hook', id: 'baseW', label: '土台の幅 (左右)', unit: 'cm', min: 10, max: 40, step: 0.5, def: 28, live: false },
  { group: '土台とフック', mode: 'hook', id: 'baseD', label: '土台の奥行', unit: 'cm', min: 5, max: 20, step: 0.5, def: 10, live: false },
  { group: '土台とフック', mode: 'hook', id: 'baseH', label: '土台の厚み', unit: 'cm', min: 1, max: 6, step: 0.5, def: 3.5, live: false },
  { group: '土台とフック', mode: 'hook', id: 'baseMass', label: '土台の重さ', unit: 'g', min: 50, max: 1500, step: 10, def: 250, live: false, hint: '重いほど、浅く掛かったときに外れやすい' },
  { group: '土台とフック', mode: 'hook', id: 'hookX', label: 'フックの位置 (左右)', unit: '%', min: -45, max: 45, step: 5, def: 0, live: false, hint: '土台の真ん中からのずれ。端にあると、釣ったとき土台が傾く' },
  { group: '土台とフック', mode: 'hook', id: 'hookYaw', label: 'フックの口の向き', unit: '度', min: -180, max: 180, step: 15, def: 180, live: false, hint: '0 右 / 90 奥 / 180 左 / -90 手前。リングはこの向きから入る' },
  { group: '土台とフック', mode: 'hook', id: 'hookSize', label: 'フックの大きさ', unit: 'cm', min: 1.5, max: 5, step: 0.1, def: 2.5, live: false, hint: '輪の内側の直径' },
  { group: '土台とフック', mode: 'hook', id: 'hookGap', label: 'フックの開き', unit: 'mm', min: 4, max: 30, step: 1, def: 14, live: false, hint: '先と根元の間の隙間。狭いほどリングが入りにくい' },

  { group: '景品', mode: 'bridge', id: 'boxW', label: '箱の幅 (左右)', unit: 'cm', min: 8, max: 26, step: 0.5, def: 17, live: false },
  { group: '景品', mode: 'bridge', id: 'boxD', label: '箱の奥行', unit: 'cm', min: 12, max: 34, step: 0.5, def: 25, live: false },
  { group: '景品', mode: 'bridge', id: 'boxH', label: '箱の厚み', unit: 'cm', min: 5, max: 20, step: 0.5, def: 9, live: false },
  { group: '景品', mode: 'bridge', id: 'boxMass', label: '箱の重さ', unit: 'g', min: 100, max: 1000, step: 10, def: 350, live: false, hint: '箱と中身を合わせた重さ' },
  { group: '景品', mode: 'bridge', id: 'contentRatio', label: '中身の重さの割合', unit: '%', min: 30, max: 90, step: 5, def: 70, live: false, hint: '全体の重さのうち、中のフィギュアと台紙のぶん。残りは箱の紙で、外側に広がっている', note: (p) => `中身 ${(p.boxMass * p.contentRatio / 100).toFixed(0)} g / 箱の紙 ${(p.boxMass * (100 - p.contentRatio) / 100).toFixed(0)} g` },
  { group: '景品', mode: 'bridge', id: 'contentPlay', label: '中身のあそび', unit: 'mm', min: 0, max: 30, step: 1, def: 3, live: false, hint: '箱の中で中身が動ける幅 (片側)。大きいと、傾けたときに中身が低い側へずれて重心が動く。0 で動かない' },
  { group: '景品', mode: 'bridge', id: 'lids', label: '両端のフタ', unit: '', options: [1, 0], optionLabels: ['動く', '固める'], def: 1, live: false, hint: 'フタは箱の長い辺の両端。爪で押すと奥へへこみ、内側から引くと開く' },
  { group: '景品', mode: 'bridge', id: 'lidForce', label: 'フタの固さ', unit: 'g', min: 10, max: 500, step: 10, def: 80, live: false, showIf: (p) => p.lids === 1, hint: 'フタの縁をこの力で押すと動き始める (差し込みのきつさ)' },
  { group: '景品', mode: 'bridge', id: 'tape', label: 'テープ', unit: '', options: [0, 1, 2], optionLabels: ['なし', '片方のフタ', '両方のフタ'], def: 0, live: false, showIf: (p) => p.lids === 1, hint: 'テープで留めたフタは動かない。テープの上は滑りやすい。片方は、奥 (横長の箱なら右) のフタ' },
  { group: '景品', mode: 'bridge', id: 'comX', label: '重心の偏り (左右)', unit: '%', min: -40, max: 40, step: 5, def: 0, live: false, hint: 'プラスで右寄り' },
  { group: '景品', mode: 'bridge', id: 'comY', label: '重心の偏り (前後)', unit: '%', min: -40, max: 40, step: 5, def: 0, live: false, hint: 'プラスで奥寄り' },
  { group: '景品', mode: 'bridge', id: 'boxYaw', label: '最初の向き', unit: '度', min: -90, max: 90, step: 1, def: 0, live: false, hint: '90 で横向き (フタが左右を向く)' },
  { group: '景品', mode: 'bridge', id: 'boxMu', label: '箱の表面の摩擦', unit: '倍', min: 0.5, max: 1.5, step: 0.05, def: 1, live: true, hint: '小さいほど滑る (フィルム包装など)' },

  { group: '現実にない設定', id: 'gravity', label: '重力', unit: '倍', min: 0.2, max: 2, step: 0.1, def: 1, live: true },
  { group: '現実にない設定', id: 'timeScale', label: '時間の速さ', unit: '倍', min: 0.1, max: 1, step: 0.1, def: 1, live: true, hint: '小さくするとスロー' },
];

// よくある箱の形 (寸法と重さは目安)。バーの隙間は、箱が落ちずに乗る幅を一緒に入れる。
export const BOX_PRESETS = [
  { id: 'std', label: '標準の箱', set: { boxW: 17, boxD: 25, boxH: 9, boxMass: 350, barGap: 15 } },
  { id: 'small', label: '小さい箱', set: { boxW: 10, boxD: 14, boxH: 10, boxMass: 180, barGap: 9 } },
  { id: 'big', label: '大箱', set: { boxW: 20, boxD: 30, boxH: 15, boxMass: 600, barGap: 19 } },
  { id: 'flat', label: '平たい箱', set: { boxW: 25, boxD: 18, boxH: 8, boxMass: 350, barGap: 12 } },
];

export function defaultParams() {
  const p = {};
  for (const d of PARAMS) p[d.id] = d.def;
  return p;
}

// 機械の寸法 (m)。実機を測った値ではなく、写真の比率と見た目から置いた値。
export const GEO = {
  halfX: 0.46, halfY: 0.31, height: 1.15,   // 横幅 92cm。5 号のアーム (開き幅 37cm) が端でも壁に当たらない広さ
  barZ: 0.22, barR: 0.008, barLen: 0.76,
  railZ: 1.11, hubZ: 0.98,   // 5 号の長いアームでも、待機中の爪先が立った箱より上に来る高さ
  // 本体 (アームが付く部分): 横長の丸い形。幅 24cm、高さと奥行 12cm。実機の写真の比率 (幅 : 高さ = 2 : 1) から置いた値
  hubR: 0.06, hubHalf: 0.06,
  // アームの付け根は、本体の下の角の内側 (中心から 7.8cm、本体の中心から 4.5cm 下)。
  // 実機の写真で、アームが本体の下の角から出ている位置と向きから測った (1 号の上の辺 6.75cm と合う)
  pivotX: 0.078, pivotZ: -0.045,
  // プラアームのサイズ。開き幅は資料の値、下の辺の長さは資料の絵の比率から。上の辺は置いた値 (1 号は写真と合う)
  armSizes: { 1: { upper: 6.75, lower: 14 }, 3: { upper: 12.5, lower: 22 }, 5: { upper: 14.5, lower: 24 } },
  armOpen: { 1: 21.5, 3: 33, 5: 37 },   // 規格の開き幅 (cm, 先から先まで)
  clawLen: 0.04,
  // 横の動ける幅は、5 号を開いたときのひじ (中心から 22cm) が端で壁に当たらない所まで
  xRange: [-0.235, 0.235], yRange: [-0.21, 0.23],
  homeX: -0.225, homeY: -0.19,
  armMax: 1.1,
  zKp: 600,   // 昇降のばね (N/m)。接触センサーのばねに当たる。押し込み 1200g で約 2cm たわむ
};

// 吊っている部分の作り (kg, m)。軸 (伸び縮みする棒) の先に「首」があり、その下に本体がぶら下がる。
// 軸の継ぎ目は 3 か所: 付け根 (がたつく)、軸の真ん中 (しなる)、首 (本体だけがカクッと傾く)。首は本体のカバーの中にある。
export const MECH = { pipeM: 0.1, headM: 0.5, neck: 0.025 };
export const SHAFT_TOP = 0.03;   // 軸の付け根は、台車の中心からこれだけ下
export const shaftLen0 = () => (GEO.railZ - SHAFT_TOP) - (GEO.hubZ + MECH.neck);   // いちばん上まで縮めたときの軸の長さ

const rad = (deg) => deg * Math.PI / 180;
const rot =([x, z], a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];

// アームの形 (右アーム。x は外向き、z は上)。関節の角度 0 は「アームの先が付け根の真下」の姿勢。
// くの字の形: 付け根から外へ下りる上の辺、ひじ、内側へ戻りながら下りる下の辺。
// 上の辺を短く・ひじを 85 度前後にすると、ひじが上にある「7 の字」の形になる。
export function armShape(p) {
  const size = GEO.armSizes[p.armSize] || { upper: p.armUpper, lower: p.armLower };
  const u = size.upper / 100, l = size.lower / 100, phi = rad(p.elbowAngle);
  const tipRef = [u - l * Math.cos(phi), -l * Math.sin(phi)];   // 上の辺を水平に置いたときの先端
  const r = Math.hypot(tipRef[0], tipRef[1]);                   // 付け根から先端までの距離
  const delta = Math.atan2(tipRef[0], -tipRef[1]);
  const elbow = rot([u, 0], -delta);
  const tip = [0, -r];
  const legLen = Math.hypot(tip[0] - elbow[0], tip[1] - elbow[1]);
  const leg = [(tip[0] - elbow[0]) / legLen, (tip[1] - elbow[1]) / legLen];
  const claw = rot(leg, -(Math.PI - rad(p.clawAngle)));         // 爪の向き (内側へ)
  const clawTip = [tip[0] + claw[0] * GEO.clawLen, tip[1] + claw[1] * GEO.clawLen];
  const legTilt = Math.atan2(-leg[0], -leg[1]);   // 角度 0 のとき、下の辺が真下からどれだけ内側へ傾いているか
  return { r, elbow, tip, claw, clawTip, legTilt, lowest: Math.min(tip[1], clawTip[1]) };
}

// 閉じきったときの角度 (rad)。左右の爪先 (または腕の先) が中心で出会う手前まで閉じる。
export function closedAngle(p) {
  const A = armShape(p);
  const innerX = (q) => GEO.pivotX + Math.min(rot(A.tip, q)[0], rot(A.clawTip, q)[0]);   // 一番内側の点
  let lo = -1.2, hi = 0.6;   // lo では中心を越え、hi では越えない
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (innerX(mid) < 0.004) lo = mid; else hi = mid; }
  return hi;
}

// いま使う開き幅 (m)。自分で決めないときは、1・3・5 号なら規格の幅。
// 自由サイズは、下の辺が真下を向くところまで開く (先端がひじの真下に来る)。
export function openWidthM(p) {
  if (!p.openAuto) return p.openWidth / 100;
  if (GEO.armOpen[p.armSize]) return GEO.armOpen[p.armSize] / 100;
  const A = armShape(p);
  return 2 * (GEO.pivotX + A.r * Math.sin(A.legTilt));
}

// 開き幅 (アームの先から先まで, m) からアームの角度 (rad) を出す。
export function openAngle(widthM, p) {
  const s = (widthM / 2 - GEO.pivotX) / armShape(p).r;
  return Math.min(GEO.armMax, Math.max(closedAngle(p), Math.asin(Math.min(0.97, Math.max(-0.97, s)))));
}

// 爪先の力 (g) を、アームの付け根のトルク (N·m) に直す。
export function gramsToTorque(g, p) {
  return (g / 1000) * 9.81 * armShape(p).r;
}

// 下降制限 (床からの爪先の高さ, cm) を、昇降の関節の下限 (m, マイナス) に直す。
export function descentMin(limitCm, p) {
  const tipAtTop = GEO.hubZ + GEO.pivotZ + armShape(p).lowest;
  return -(tipAtTop - limitCm / 100);
}

const f = (v) => Number(v).toFixed(5);

// バーの並び。2 本なら手前と奥、4 本ならその外側にもう 1 本ずつ。
// 末広がりは、右へ行くほど手前のバーは手前へ、奥のバーは奥へ逃げる。
export function barLayout(p) {
  const hook = p.stage === 1;
  const half = ((hook ? p.hbarGap : p.barGap) / 100) / 2 + GEO.barR;
  const a = rad(p.barSplay) / 2;
  const dx = Math.cos(a) * GEO.barLen / 2, dy = Math.sin(a) * GEO.barLen / 2;
  const zFront = GEO.barZ - p.barDrop / 100;
  const zRear = GEO.barZ;
  const line = (name, side, y, z) => ({
    name, y: side * y, z,
    from: [-dx, side * (y - dy), z], to: [dx, side * (y + dy), z],
  });
  const bars = [line('bar_front', -1, half, zFront), line('bar_rear', 1, half, zRear)];
  if (!hook && p.barCount === 4) {
    const outer = half + 2 * GEO.barR + p.outerGap / 100;
    const rise = p.outerRise / 100;
    bars.push(line('bar_front2', -1, outer, zFront + rise), line('bar_rear2', 1, outer, zRear + rise));
  }
  return { bars, minZ: Math.min(...bars.map((b) => b.z)) };
}


// リングフックの寸法 (m, kg)。チェーンは本体の下から吊り、その先にリングが付く。
export const HOOK = { links: 8, chainR: 0.002, ringSegs: 20, wireR: 0.0015, neck: 0.008, hubBottom: GEO.hubR };
export function hookDims(p) {
  const lay = barLayout(p);
  const boardTop = (lay.bars[0].z + lay.bars[1].z) / 2 + GEO.barR + p.baseH / 100 + 0.002;   // 土台の上面の高さ
  const rw = p.ringWire / 2000;                    // リングの線の半径
  const Rc = p.ringDia / 200 - rw;                 // リングの線の中心が通る円の半径
  const ringMass = 7850 * (2 * Math.PI * Rc) * (Math.PI * rw * rw);
  const anchorZ = GEO.hubZ - HOOK.hubBottom;       // チェーンの付け根 (本体がいちばん上のとき)
  const ringBottomTop = anchorZ - p.chainLen / 100 - 2 * Rc - rw;   // まっすぐ吊ったときのリングの下の端
  const zLow = -(anchorZ - boardTop - 0.03);       // 本体は土台の 3cm 上まで
  // いちばん下でのリングの高さ (土台の上面から, cm) を、昇降の関節の位置に直す
  const zMin = (dropCm) => Math.min(0, Math.max(zLow, -(ringBottomTop - (boardTop + dropCm / 100))));
  return { boardTop, rw, Rc, ringMass, anchorZ, ringBottomTop, zLow, zMin };
}

// 箱 (橋渡しの景品) の作り (m, kg)。中は空洞で、紙の壁 4 枚・両端のフタ・中身 (フィギュアと台紙) に分ける。
// フタは長い辺の両端にあり、下の辺を軸にして動く。奥の空洞のぶんだけ内側へへこみ、外側へは大きく開く。
export const BOX = { wall: 0.003, lid: 0.002, clear: 0.0008, lidOpen: 2.0, tapeMu: 0.15, contentMu: 0.3 };
// 箱の中の関節 (中身のすべり・フタ) の摩擦と止まりの固さ。既定のままだと柔らかく、止まっているはずの物がじわじわ滑り、止まる所を行き過ぎる
const BOX_HARD = 'solreffriction="0.004 1" solimpfriction="0.995 0.9999 0.001" solreflimit="0.004 1" solimplimit="0.98 0.999 0.0005"';
export function boxParts(p) {
  const a = p.boxW / 100, b = p.boxD / 100, c = p.boxH / 100, m = p.boxMass / 1000;
  const alongX = a > b;                       // フタは長い辺の両端 (横長の箱なら左右、ふつうは手前と奥)
  const L = alongX ? a : b, W = alongX ? b : a;
  const t = BOX.wall, tl = BOX.lid, clr = BOX.clear;
  const cavity = Math.min(0.025, L * 0.12);   // フタの奥の空洞の深さ
  const hc = c - 2 * t - 2 * clr;             // フタの高さ
  const lidIn = Math.asin(Math.min(0.9, (cavity - tl) / hc));   // 内側へへこめる角度
  // 重さ: 中身と紙に分け、紙は面積に比例して壁とフタに配る
  const mc = m * p.contentRatio / 100, paper = m - mc;
  const areaSide = 2 * (W * L + c * L), area = areaSide + 2 * W * c;
  const mLid = Math.max(0.002, paper * W * c / area), ms = Math.max(0.005, paper - 2 * mLid);
  const m1 = ms * (W * L) / areaSide, m2 = ms * (c * L) / areaSide;   // 上下の壁 1 枚、左右の壁 1 枚
  const Iw = 2 * m1 * (L * L / 12 + c * c / 4) + 2 * m2 * (L * L + c * c) / 12;
  const Il = 2 * m1 * (W * W / 12 + c * c / 4) + 2 * m2 * (c * c / 12 + W * W / 4);
  const Iz = 2 * m1 * (W * W + L * L) / 12 + 2 * m2 * (L * L / 12 + W * W / 4);
  // 中身: 箱の半分ほどの大きさのかたまり。箱全体の重心が「重心の偏り」の位置に来るように置く
  const play = p.contentPlay / 1000;
  const ox = (p.comX / 100) * (a / 2) * m / mc, oy = (p.comY / 100) * (b / 2) * m / mc;
  const sx = 0.7 * a, sy = 0.75 * b, sz = 0.7 * c;   // 台紙ごと、箱の 7 割ほどを占めると見る
  const Ic = [mc / 12 * (sy * sy + sz * sz), mc / 12 * (sx * sx + sz * sz), mc / 12 * (sx * sx + sy * sy)];
  return { a, b, c, m, alongX, L, W, cavity, hc, lidIn, mc, mLid, ms, shellI: alongX ? [Il, Iw, Iz] : [Iw, Il, Iz], play, ox, oy, Ic,
    lidTorque: (p.lidForce / 1000) * 9.81 * hc,
    taped: (s) => p.lids !== 1 || (s > 0 ? p.tape >= 1 : p.tape >= 2) };
}

export function buildXML(p) {
  const G = GEO;
  const hook = p.stage === 1;
  const lay = barLayout(p);
  // 景品 (橋渡しでは箱、リングフックではフック付きの土台)
  const w = (hook ? p.baseW : p.boxW) / 100, d = (hook ? p.baseD : p.boxD) / 100, h = (hook ? p.baseH : p.boxH) / 100;
  const m = (hook ? p.baseMass : p.boxMass) / 1000;
  const cx = hook ? 0 : (p.comX / 100) * (w / 2), cy = hook ? 0 : (p.comY / 100) * (d / 2);
  const ix = m / 12 * (d * d + h * h), iy = m / 12 * (w * w + h * h), iz = m / 12 * (w * w + d * d);

  // 箱は、支える 2 本のバーの傾きに合わせて最初から寝かせて置く。
  // 外側のバーが内側より高く、箱の下に入るときは、外側の 2 本に乗せる。
  let sf = lay.bars[0], sr = lay.bars[1];
  if (!hook && p.barCount === 4 && p.outerRise > 0 && Math.abs(lay.bars[2].y) < d / 2) { sf = lay.bars[2]; sr = lay.bars[3]; }
  const tilt = Math.atan2(sr.z - sf.z, sr.y - sf.y);
  const lift = G.barR + h / 2 + 0.002;
  const boxY = (sf.y + sr.y) / 2 - Math.sin(tilt) * lift;
  const boxZ = (sf.z + sr.z) / 2 + Math.cos(tilt) * lift;
  const yaw = hook ? 0 : rad(p.boxYaw);
  const ct = Math.cos(tilt / 2), st = Math.sin(tilt / 2), cw = Math.cos(yaw / 2), sw = Math.sin(yaw / 2);
  const quat = `${f(ct * cw)} ${f(st * cw)} ${f(-st * sw)} ${f(ct * sw)}`;

  const barGeoms = lay.bars.map((b) => `
    <geom name="${b.name}" class="bar" fromto="${b.from.map(f).join(' ')} ${b.to.map(f).join(' ')}"/>`).join('');

  let prizeGeoms, hang, zLow, armActs = '';
  let prizeInertial = `<inertial pos="${f(cx)} ${f(cy)} 0" mass="${f(m)}" diaginertia="${ix.toExponential(4)} ${iy.toExponential(4)} ${iz.toExponential(4)}"/>`;
  if (hook) {
    // 「?」の形のフック。軸が土台から立ち、その上で輪になって、先が根元の近くまで戻る。
    // 先と根元の間の隙間 (口) は、横と下を向く。リングの線はここから入り、持ち上げると輪の上に掛かる。
    const H = HOOK, rho = p.hookSize / 200 + H.wireR;
    const gamma = 2 * Math.asin(Math.min(0.95, (p.hookGap / 1000 + 2 * H.wireR) / (2 * rho)));
    const psi = rad(p.hookYaw), hx = (p.hookX / 100) * (w / 2);
    const at = ([u, z]) => `${f(hx + u * Math.cos(psi))} ${f(u * Math.sin(psi))} ${f(h / 2 + z)}`;
    const pts = [[0, -0.002], [0, H.neck]];
    const n = 12, end = 2 * Math.PI - gamma;
    for (let i = 1; i <= n; i++) { const t = end * i / n; pts.push([-rho * Math.sin(t), H.neck + rho - rho * Math.cos(t)]); }
    const hookGeoms = pts.slice(1).map((pt, i) => `
      <geom name="hook_${i}" class="hook" fromto="${at(pts[i])} ${at(pt)}"/>`).join('');
    prizeGeoms = `<geom name="prize" type="box" size="${f(w / 2)} ${f(d / 2)} ${f(h / 2)}" priority="1" rgba="0.98 0.72 0.80 1"/>${hookGeoms}`;

    // チェーン (短い棒を球の関節でつないだ物) と、その先のリング (短い棒を輪に並べた物)。
    const D = hookDims(p), seg = p.chainLen / 100 / H.links, lm = p.chainMass / 1000 / H.links;
    const K = H.ringSegs, ringPt = (k) => { const a = 2 * Math.PI * k / K; return `${f(D.Rc * Math.sin(a))} 0 ${f(-D.Rc + D.Rc * Math.cos(a))}`; };
    let ringGeoms = '';
    for (let k = 0; k < K; k++) ringGeoms += `
        <geom name="ring_${k}" class="ring" size="${f(D.rw)}" mass="${(D.ringMass / K).toExponential(4)}" fromto="${ringPt(k)} ${ringPt(k + 1)}"/>`;
    const ry = rad(p.ringYaw);
    hang = `
      <body name="ring" pos="0 0 ${f(-seg)}" quat="${f(Math.cos(ry / 2))} 0 0 ${f(Math.sin(ry / 2))}">
        <joint name="jring" type="ball" damping="0.0002" stiffness="0.0001" armature="0.0000003"/>${ringGeoms}
      </body>`;
    for (let i = H.links - 1; i >= 0; i--) hang = `
      <body name="chain_${i}" pos="0 0 ${f(i === 0 ? -H.hubBottom : -seg)}">
        <joint name="jc${i}" type="ball" damping="0.0002" stiffness="0.0001" armature="0.0000003"/>
        <geom name="chain_${i}" class="chain" size="${H.chainR}" mass="${lm.toExponential(4)}" fromto="0 0 0 0 0 ${f(-seg)}"/>${hang}
      </body>`;
    zLow = D.zLow;
  } else {
    // 箱: 紙の壁 4 枚 (長い辺に沿う)、奥の芯 (フタがへこめる深さだけ両端が空いている)、両端のフタ、中身。
    // 箱の中の向きは (幅, 長い辺, 厚み)。横長の箱では長い辺が左右なので、幅と長い辺を入れ替えて書く。
    const B = boxParts(p), t = BOX.wall, tl = BOX.lid, clr = BOX.clear;
    const V = (ww, ll, zz) => (B.alongX ? `${f(ll)} ${f(ww)} ${f(zz)}` : `${f(ww)} ${f(ll)} ${f(zz)}`);
    const paper = 'priority="1" rgba="0.98 0.96 0.90 1"';
    let lids = '', tapes = '';
    for (const s of [1, -1]) {
      const name = s > 0 ? 'lid_a' : 'lid_b';
      // 内側へ倒れる向きは、フタの側と箱の向きで符号が変わる
      const inPlus = B.alongX ? s < 0 : s > 0;
      const range = inPlus ? `${f(-BOX.lidOpen)} ${f(B.lidIn)}` : `${f(-B.lidIn)} ${f(BOX.lidOpen)}`;
      const joint = B.taped(s) ? '' : `
        <joint name="j${name}" type="hinge" axis="${B.alongX ? '0 1 0' : '1 0 0'}" range="${range}" stiffness="0.01" damping="0.003" armature="0.00005" frictionloss="${B.lidTorque.toExponential(3)}" ${BOX_HARD}/>`;
      lids += `
      <body name="${name}" pos="${V(0, s * B.L / 2, -B.c / 2 + t + clr)}">${joint}
        <geom name="${name}" type="box" mass="${B.mLid.toExponential(3)}" size="${V(B.W / 2 - t - clr, tl / 2, B.hc / 2)}" pos="${V(0, -s * tl / 2, B.hc / 2)}" priority="1" rgba="0.90 0.88 0.80 1"/>
      </body>`;
      if (p.lids === 1 && B.taped(s)) tapes += `
      <geom name="tape_${name}_top" type="box" size="${V(0.024, 0.02, 0.0003)}" pos="${V(0, s * (B.L / 2 - 0.02), B.c / 2 + 0.0003)}" priority="3" friction="${BOX.tapeMu} 0.005 0.0001" rgba="0.95 0.88 0.55 0.6"/>
      <geom name="tape_${name}_end" type="box" size="${V(0.024, 0.0003, Math.min(0.02, B.c / 4))}" pos="${V(0, s * (B.L / 2 + 0.0003), B.c / 2 - Math.min(0.02, B.c / 4))}" priority="3" friction="${BOX.tapeMu} 0.005 0.0001" rgba="0.95 0.88 0.55 0.6"/>`;
    }
    const slide = (name, axis, loss, ref) => (B.play > 0 ? `
        <joint name="${name}" type="slide" axis="${axis}" range="${f(-B.play)} ${f(B.play)}" ref="${ref}" damping="1" frictionloss="${loss.toExponential(3)}" ${BOX_HARD}/>` : '');
    const grip = BOX.contentMu * B.mc * 9.81;
    prizeInertial = `<inertial pos="0 0 0" mass="${f(B.ms)}" diaginertia="${B.shellI.map((v) => v.toExponential(4)).join(' ')}"/>`;
    prizeGeoms = `<geom name="prize" type="box" size="${V(B.W / 2 - t - 0.0005, B.L / 2 - B.cavity, B.c / 2 - t - 0.0005)}" priority="1" rgba="0.72 0.76 0.82 1"/>
      <geom name="prize_top" type="box" size="${V(B.W / 2, B.L / 2, t / 2)}" pos="0 0 ${f(B.c / 2 - t / 2)}" ${paper}/>
      <geom name="prize_bot" type="box" size="${V(B.W / 2, B.L / 2, t / 2)}" pos="0 0 ${f(-B.c / 2 + t / 2)}" ${paper}/>
      <geom name="prize_s1" type="box" size="${V(t / 2, B.L / 2, B.c / 2 - t)}" pos="${V(B.W / 2 - t / 2, 0, 0)}" ${paper}/>
      <geom name="prize_s2" type="box" size="${V(t / 2, B.L / 2, B.c / 2 - t)}" pos="${V(-(B.W / 2 - t / 2), 0, 0)}" ${paper}/>
      <geom name="prize_band" class="vis" type="box" size="${f(w / 2 + 0.0006)} ${f(d * 0.12)} ${f(h / 2 + 0.0006)}" pos="0 ${f(-d * 0.3)} 0" rgba="0.25 0.55 0.95 1"/>${tapes}${lids}
      <!-- 中身 (フィギュアと台紙)。あそびのぶんだけ箱の中を動く。赤い印は中身の真上で、中身と一緒に動く -->
      <body name="content" pos="${f(B.ox)} ${f(B.oy)} 0">${slide('cpx', '1 0 0', grip, 0)}${slide('cpy', '0 1 0', grip, 0)}${slide('cpz', '0 0 1', grip * 0.1, 0)}
        <inertial pos="0 0 0" mass="${f(B.mc)}" diaginertia="${B.Ic.map((v) => v.toExponential(4)).join(' ')}"/>
        <geom name="prize_com" class="vis" type="cylinder" size="0.008 ${f(B.play + 0.0015)}" pos="0 0 ${f(h / 2)}" rgba="0.9 0.1 0.1 1"/>
      </body>`;
    const A = armShape(p);
    const arm = (name, s) => {
      const beta = Math.atan2(-A.claw[1], s * A.claw[0]);
      const cc = [s * (A.tip[0] + A.claw[0] * G.clawLen / 2), A.tip[1] + A.claw[1] * G.clawLen / 2];
      return `
          <body name="${name}" pos="${f(s * G.pivotX)} 0 ${f(G.pivotZ)}" gravcomp="1">
            <joint name="j${name}" type="hinge" axis="0 ${-s} 0" range="${f(closedAngle(p))} ${G.armMax}" damping="0.02" armature="0.002"/>
            <joint name="f${name}" type="hinge" axis="1 0 0" stiffness="8" damping="0.06" armature="0.001" frictionloss="0.00005" range="-0.35 0.35"/>
            <inertial pos="${f(s * A.elbow[0] * 0.6)} 0 ${f(-A.r * 0.5)}" mass="0.04" diaginertia="0.0002 0.0002 0.00002"/>
            <geom name="${name}_a" class="arm" type="capsule" size="0.006" fromto="0 0 0 ${f(s * A.elbow[0])} 0 ${f(A.elbow[1])}"/>
            <geom name="${name}_b" class="arm" type="capsule" size="0.006" fromto="${f(s * A.elbow[0])} 0 ${f(A.elbow[1])} ${f(s * A.tip[0])} 0 ${f(A.tip[1])}"/>
            <geom name="${name}_claw" class="claw" type="box" size="${f(G.clawLen / 2)} 0.01 0.002" pos="${f(cc[0])} 0 ${f(cc[1])}" quat="${f(Math.cos(beta / 2))} 0 ${f(Math.sin(beta / 2))} 0"/>
          </body>`;
    };
    hang = `${arm('armL', -1)}${arm('armR', 1)}`;
    zLow = descentMin(0, p) + 0.004;
    armActs = `
    <position name="aL" joint="jarmL" kp="8" kv="0.2" forcerange="-1 1"/>
    <position name="aR" joint="jarmR" kp="8" kv="0.2" forcerange="-1 1"/>`;
  }

  // 当たり判定の組: ふつうの物は「1」、チェーンとリングは「2」。チェーンとリングどうしは当たらない (絡まない)。
  return `<mujoco model="crane">
  <compiler angle="radian" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast" cone="elliptic" impratio="10" noslip_iterations="4" gravity="0 0 -9.81"/>
  <default>
    <geom solref="0.004 1" solimp="0.95 0.99 0.001" condim="3" friction="0.4 0.005 0.0001" conaffinity="3"/>
    <default class="vis"><geom contype="0" conaffinity="0"/></default>
    <default class="bar"><geom type="capsule" size="${G.barR}" priority="2" rgba="0.95 0.55 0.15 1"/></default>
    <default class="arm"><geom priority="2" friction="0.3 0.005 0.0001" rgba="0.92 0.92 0.95 1"/></default>
    <default class="claw"><geom priority="2" rgba="0.2 0.2 0.22 1"/></default>
    <default class="hook"><geom type="capsule" size="${HOOK.wireR}" priority="1" rgba="0.80 0.82 0.86 1"/></default>
    <default class="chain"><geom type="capsule" contype="2" conaffinity="0" priority="2" friction="0.25 0.005 0.0001" rgba="0.78 0.80 0.84 1"/></default>
    <default class="ring"><geom type="capsule" contype="2" conaffinity="0" priority="2" friction="0.25 0.005 0.0001" rgba="0.88 0.90 0.94 1"/></default>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="${G.halfX} ${G.halfY} 0.1" rgba="0.32 0.36 0.48 1"/>
    <geom name="wall_back" type="box" size="${G.halfX} 0.005 ${G.height / 2}" pos="0 ${G.halfY} ${G.height / 2}" rgba="0.80 0.84 0.92 1"/>
    <geom name="wall_front" type="box" size="${G.halfX} 0.005 ${G.height / 2}" pos="0 ${-G.halfY} ${G.height / 2}" rgba="0.7 0.85 1 0.06"/>
    <geom name="wall_left" type="box" size="0.005 ${G.halfY} ${G.height / 2}" pos="${-G.halfX} 0 ${G.height / 2}" rgba="0.7 0.85 1 0.10"/>
    <geom name="wall_right" type="box" size="0.005 ${G.halfY} ${G.height / 2}" pos="${G.halfX} 0 ${G.height / 2}" rgba="0.7 0.85 1 0.10"/>
    <geom name="roof" class="vis" type="box" size="${G.halfX} ${G.halfY} 0.02" pos="0 0 ${G.height + 0.02}" rgba="0.9 0.25 0.35 1"/>${barGeoms}

    <body name="prize" pos="0 ${f(boxY)} ${f(boxZ)}" quat="${quat}">
      <freejoint name="jprize"/>
      ${prizeInertial}
      ${prizeGeoms}
    </body>

    <body name="carx" pos="0 0 ${G.railZ}" gravcomp="1">
      <joint name="jx" type="slide" axis="1 0 0" range="${G.xRange[0]} ${G.xRange[1]}" damping="2" frictionloss="0.5"/>
      <inertial pos="0 0 0" mass="1" diaginertia="0.01 0.01 0.01"/>
      <geom class="vis" type="box" size="0.015 ${G.halfY - 0.01} 0.012" pos="0 0 0.02" rgba="0.55 0.57 0.62 1"/>
      <body name="cary" gravcomp="1">
        <joint name="jy" type="slide" axis="0 1 0" range="${G.yRange[0]} ${G.yRange[1]}" damping="2" frictionloss="0.4"/>
        <inertial pos="0 0 0" mass="1" diaginertia="0.01 0.01 0.01"/>
        <geom name="trolley" class="vis" type="box" size="0.045 0.045 0.02" rgba="0.35 0.37 0.42 1"/>
        <body name="sway" pos="0 0 ${-SHAFT_TOP}" gravcomp="1">
          <!-- 軸の付け根。ばねの固さ・あそび・渋さは sim.js が設定から書き込む -->
          <joint name="swx" type="hinge" axis="1 0 0" stiffness="35" damping="0.75" frictionloss="0.001" range="-0.25 0.25"/>
          <joint name="swy" type="hinge" axis="0 1 0" stiffness="35" damping="0.75" frictionloss="0.001" range="-0.25 0.25"/>
          <joint name="swz" type="hinge" axis="0 0 1" stiffness="2.7" damping="0.05" armature="0.001" frictionloss="0.0003" range="-0.6 0.6"/>
          <inertial pos="0 0 -0.05" mass="0.1" diaginertia="0.0002 0.0002 0.0002"/>
          <!-- 軸 (伸び縮みする棒)。ここから下は重さがそのまま掛かり、昇降のワイヤーが支える -->
          <body name="lift" pos="0 0 ${f(G.hubZ - G.railZ + SHAFT_TOP)}">
            <joint name="jz" type="slide" axis="0 0 1" range="${f(zLow)} 0.002" damping="2"/>
            <inertial pos="0 0 0.06" mass="${MECH.pipeM / 2}" diaginertia="0.00015 0.00015 0.00002"/>
            <!-- 軸のしなり: 軸の真ん中で折れる継ぎ目。場所 (軸の長さの半分) と固さは、sim.js が軸の伸びに合わせて毎回書き込む -->
            <body name="bend">
              <joint name="fbx" type="hinge" axis="1 0 0" pos="0 0 ${f(MECH.neck + shaftLen0() / 2)}" stiffness="400" damping="0.5" frictionloss="0.0003" range="-0.5 0.5"/>
              <joint name="fby" type="hinge" axis="0 1 0" pos="0 0 ${f(MECH.neck + shaftLen0() / 2)}" stiffness="400" damping="0.5" frictionloss="0.0003" range="-0.5 0.5"/>
              <inertial pos="0 0 0.04" mass="${MECH.pipeM / 2}" diaginertia="0.00015 0.00015 0.00002"/>
              <geom name="neck" class="vis" type="sphere" size="0.014" pos="0 0 ${MECH.neck}" rgba="0.62 0.64 0.70 1"/>
              <!-- 本体。首 (軸の先。カバーの中) で少し傾ける。横長の丸い形なので、斜めの箱の上では滑って傾く -->
              <body name="head">
                <joint name="hdx" type="hinge" axis="1 0 0" pos="0 0 ${MECH.neck}" stiffness="100" damping="0.3" frictionloss="0.0003" range="-0.3 0.3"/>
                <joint name="hdy" type="hinge" axis="0 1 0" pos="0 0 ${MECH.neck}" stiffness="100" damping="0.3" frictionloss="0.0003" range="-0.3 0.3"/>
                <inertial pos="0 0 0" mass="${MECH.headM}" diaginertia="0.002 0.002 0.002"/>
                <geom name="hub" class="arm" type="capsule" size="${G.hubR}" fromto="${-G.hubHalf} 0 0 ${G.hubHalf} 0 0" rgba="0.95 0.8 0.2 1"/>
${hang}
              </body>
            </body>
          </body>
        </body>
      </body>
    </body>
  </worldbody>
  <actuator>
    <!-- 横と奥は、モーターとベルトの力を sim.js が計算して入れる -->
    <motor name="ax" joint="jx" ctrlrange="-80 80"/>
    <motor name="ay" joint="jy" ctrlrange="-80 80"/>
    <position name="az" joint="jz" kp="${G.zKp}" kv="29" forcerange="-4 60"/>${armActs}
  </actuator>
</mujoco>`;
}
