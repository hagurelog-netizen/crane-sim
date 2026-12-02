// 画面: 3D 表示、操作ボタン、設定スライダー。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import loadMujoco from '@mujoco/mujoco';
import { CraneSim, PHASE_LABEL, PHASE_LABEL_HOOK } from './sim.js';
import { PARAMS, GEO, BOX_PRESETS, defaultParams } from './model.js';

const $ = (id) => document.getElementById(id);
const overlay = $('overlay');
const STORE_KEY = 'crane-sim.params.v2';   // v2: アームの形を変えたので、前の保存値は引き継がない

const SAVE_REV = 4;

// ---------- 設定の保存と復元
function loadParams() {
  const p = defaultParams();
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    // 押し込みの力は意味が変わった (止まった後も掛かり続ける) ので、前の保存値は使わず新しい既定値にする
    const rev = Number(saved._rev) || 0;
    if (rev < 3) delete saved.pushForce;
    // rev 4: アームをくの字型に作り直した。形に関わる前の保存値は意味が変わるので使わない
    if (rev < 4) for (const id of ['elbowAngle', 'clawAngle', 'openWidth', 'powerL', 'powerR']) delete saved[id];
    for (const d of PARAMS) {
      const v = Number(saved[d.id]);
      if (!Number.isFinite(v)) continue;
      if (d.options) { if (d.options.includes(v)) p[d.id] = v; }
      else p[d.id] = Math.min(d.max, Math.max(d.min, v));
    }
  } catch { /* 壊れた保存は捨てて既定値で始める */ }
  return p;
}
function saveParams() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...params, _rev: SAVE_REV })); } catch { /* 保存できなくても動かす */ }
}
let params = loadParams();

// ---------- 3D の準備。MuJoCo は z が上なので、root を寝かせて three の y 上に合わせる。
const canvas = $('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161b);
const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 30);
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.minDistance = 0.03;
orbit.maxDistance = 10;
orbit.screenSpacePanning = true;
orbit.zoomToCursor = true;

// カメラの移動: W A S D で前後左右、Q E で下と上。押している間だけ動く。向きは変えない。
const camKeys = new Set();
const CAM_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
function moveCamera(dt) {
  if (!camKeys.size) return;
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  const v = new THREE.Vector3();
  if (camKeys.has('KeyW')) v.add(fwd);
  if (camKeys.has('KeyS')) v.sub(fwd);
  if (camKeys.has('KeyD')) v.add(right);
  if (camKeys.has('KeyA')) v.sub(right);
  if (camKeys.has('KeyE')) v.y += 1;
  if (camKeys.has('KeyQ')) v.y -= 1;
  if (!v.lengthSq()) return;
  v.normalize().multiplyScalar((camKeys.has('Shift') ? 1.5 : 0.5) * Math.min(dt, 0.1));
  camera.position.add(v);
  orbit.target.add(v);
}
const root = new THREE.Group();
root.rotation.x = -Math.PI / 2;
scene.add(root);
const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3f52, 1.3);
scene.add(hemi);
// 天井の照明: 真上から当てて、影がアームやリングの真下に落ちるようにする (奥行きを影で読める)。
// 影はレールより下の物だけで作る。屋根・レール・台車の影で中が暗くならないようにするため。
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(0, GEO.railZ - 0.04, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -0.5, right: 0.5, top: 0.5, bottom: -0.5, near: 0.005, far: 1.2 });
sun.shadow.bias = -0.0005;
scene.add(sun);
// 手前からの弱い光 (影は作らない): 箱やアームの手前の面が暗くなりすぎないようにする
const fill = new THREE.DirectionalLight(0xffffff, 0.5);
fill.position.set(0.5, 2.2, 0.9);
scene.add(fill);

// 画角。ふだんは縦 42 度で、縦長の画面では台の横幅が切れないように広げる。
// プレイヤー目線は近くから見るので広くする (縦長で縦 73 度。スマホの標準カメラで撮ったくらい)。
const FOV = 42, FIT_ASPECT = 0.85, FOV_MAX = 75, FOV_NEAR = 73, FOV_NEAR_MIN = 55;
let nearView = false;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const deg = (t) => Math.atan(t) * 360 / Math.PI;
  if (nearView) camera.fov = Math.max(FOV_NEAR_MIN, Math.min(FOV_NEAR, deg(Math.tan(FOV_NEAR * Math.PI / 360) / camera.aspect)));
  else camera.fov = camera.aspect >= FIT_ASPECT ? FOV : Math.min(FOV_MAX, deg(Math.tan(FOV * Math.PI / 360) * FIT_ASPECT / camera.aspect));
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

// player: 手前のガラスから 60cm、床から 85cm の高さ (台の前に立った人の目の位置)
const CAMS = {
  front: [0, 0.78, 2.15], right: [2.3, 0.65, 0.05], left: [-2.3, 0.65, 0.05], top: [0, 2.0, 1.5],
  player: [0, 0.85, GEO.halfY + 0.6],
};
function setCam(name) {
  camera.position.set(...CAMS[name]);
  orbit.target.set(0, 0.46, 0);
  nearView = name === 'player';
  resize();
  orbit.update();
}
setCam('front');
for (const b of document.querySelectorAll('[data-cam]')) b.addEventListener('click', () => setCam(b.dataset.cam));

// 設定パネルの開け閉め (狭い画面でだけボタンが出る)
const btnPanel = $('btn-panel');
function setPanel(open) {
  document.body.classList.toggle('panel-open', open);
  btnPanel.setAttribute('aria-expanded', String(open));
}
btnPanel.addEventListener('click', () => setPanel(!document.body.classList.contains('panel-open')));
$('btn-panel-close').addEventListener('click', () => { setPanel(false); btnPanel.focus(); });

// 拡大の小窓 (狭い画面でだけ出る): リング (橋渡しではアームの先) の近くを、もう 1 台のカメラで同じキャンバスの隅に描く。
// 大きい画面が正面寄りなら横から、横寄りなら正面から写して、左右と前後の両方が一度に見えるようにする。
const insetEl = $('inset'), insetLabel = $('inset-label'), btnInset = $('btn-inset');
const INSET_KEY = 'crane-sim.inset';
const insetCam = new THREE.PerspectiveCamera(28, 1, 0.02, 30);
const insetAt = new THREE.Vector3();
let insetSide = true, insetReady = false;
function setInset(on) {
  insetEl.hidden = !on;
  btnInset.setAttribute('aria-pressed', String(on));
  try { localStorage.setItem(INSET_KEY, on ? '1' : '0'); } catch { /* 保存できなくても動かす */ }
}
{
  let saved = null;
  try { saved = localStorage.getItem(INSET_KEY); } catch { /* 読めなければ既定 (出す) */ }
  setInset(saved !== '0');
}
btnInset.addEventListener('click', () => setInset(insetEl.hidden));
function renderInset(sim, dt) {
  if (!insetEl.offsetParent) { insetReady = false; return; }
  // 見る場所: 横と奥は台車の真下 (リングの揺れが枠の中で見えるように)、高さはリングやアームの先に合わせる
  const pos = sim.data.geom_xpos, t = sim.g.trolley * 3;
  let z, field;
  if (sim.hook) {
    // リングのいちばん下の少し上を真ん中に置く (フックに掛かる所と、その下の土台が入るように)
    let low = Infinity;
    for (const id of sim.g.ring) low = Math.min(low, pos[id * 3 + 2]);
    z = low + 0.03; field = 0.2;
  }
  else { const a = sim.g.claws[0] * 3, b = sim.g.claws[1] * 3; z = (pos[a + 2] + pos[b + 2]) / 2 + 0.04; field = 0.36; }
  const k = insetReady ? 1 - Math.exp(-Math.min(dt, 0.1) * 12) : 1;
  insetAt.x = pos[t]; insetAt.z = -pos[t + 1];            // MuJoCo の (x, y, z) は three の (x, z, -y)
  insetAt.y += (z - insetAt.y) * k;
  insetReady = true;
  // 大きい画面の向きを見て、反対の向きから写す (境目でばたつかないように幅を持たせる)
  const dx = Math.abs(camera.position.x - orbit.target.x), dz = Math.abs(camera.position.z - orbit.target.z);
  if (insetSide ? dx > dz * 1.3 : dz > dx * 1.3) insetSide = !insetSide;
  const label = insetSide ? '横から' : '正面から';
  if (insetLabel.textContent !== label) insetLabel.textContent = label;
  const dist = field / (2 * Math.tan(insetCam.fov * Math.PI / 360));
  insetCam.position.copy(insetAt);
  if (insetSide) insetCam.position.x += dist; else insetCam.position.z += dist;
  insetCam.position.y += dist * 0.12;
  insetCam.near = Math.max(0.02, dist - field * 0.9);     // 手前の壁や柱は切って、見たい所だけ写す
  insetCam.updateProjectionMatrix();
  insetCam.lookAt(insetAt);
  const cr = canvas.getBoundingClientRect(), r = insetEl.getBoundingClientRect();
  const x = r.left - cr.left, y = cr.bottom - r.bottom;
  renderer.setViewport(x, y, r.width, r.height);
  renderer.setScissor(x, y, r.width, r.height);
  renderer.setScissorTest(true);
  renderer.shadowMap.autoUpdate = false;                  // 影は大きい画面で作った物を使い回す
  renderer.render(scene, insetCam);
  renderer.shadowMap.autoUpdate = true;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, cr.width, cr.height);
}

// ---------- 筐体のモデル (assets/cabinet.glb)
// 読めたら、物理の側が描いていた壁・床・屋根・レール・台車と入れ替える。読めなければ、今までの簡単な壁のまま動く。
// モデルの原点はプレイ床の真ん中、上が +Y、手前が +Z (three と同じ向き) なので、寝かせた root ではなく scene に直接置く。
let cabinet = null;        // { beam, trolley }: 物理の位置に合わせて動かす部品
let shellMeshes = [];      // 筐体のモデルがあるときに隠す、物理の側の絵
function applyCabinet() { for (const m of shellMeshes) m.visible = !cabinet; }
new GLTFLoader().load('assets/cabinet.glb', (gltf) => {
  const beam = gltf.scene.getObjectByName('gantry_beam'), trolley = gltf.scene.getObjectByName('trolley');
  if (!beam || !trolley) { console.warn('筐体のモデルに gantry_beam / trolley がありません。簡単な壁で表示します'); return; }
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.transparent) o.material.depthWrite = false;   // ガラス: 奥の物を隠さない
    else o.receiveShadow = true;                                 // 床や壁に、アームや景品の影を落とす
  });
  scene.add(gltf.scene);
  // 金属の柱や枠は、映り込む周りの明かりが無いと真っ黒になる。部屋の明かりの代わりを置き、その分だけ空の光を弱める
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  pmrem.dispose();
  hemi.intensity = 0.6;
  renderer.toneMapping = THREE.NeutralToneMapping;   // 白い筐体が白飛びしないように、明るい所だけをなだらかに抑える
  cabinet = { beam, trolley };
  applyCabinet();
}, undefined, (e) => console.warn('筐体のモデルを読めませんでした。簡単な壁で表示します', e));

// ---------- モデルの形を three のメッシュにする
let meshes = [];
// リングフックの細い線 (リング・チェーン・フック) は、本物の太さと金属の薄い色のままだと白い壁に溶けて見えない。
// 絵だけ、濃い色にして太く描く (当たり方は本物の太さのまま)。土台がピンクなので、赤は使わない。
const WIRE_LOOK = [
  { name: (k) => `ring_${k}`, color: 0x1458e6, thick: 2 },
  { name: (k) => `chain_${k}`, color: 0x3a3f4a, thick: 1.6 },
  { name: (k) => `hook_${k}`, color: 0x15181f, thick: 2 },
];
function rebuildMeshes(sim) {
  for (const m of meshes) { root.remove(m); m.geometry.dispose(); m.material.dispose(); }
  meshes = [];
  const model = sim.model;
  const type = model.geom_type, size = model.geom_size, rgba = model.geom_rgba;
  const O = sim.mj.mjtObj, id = (kind, n) => sim.mj.mj_name2id(model, kind.value, n);
  const look = new Map();
  for (const w of WIRE_LOOK) for (let k = 0, g; (g = id(O.mjOBJ_GEOM, w.name(k))) >= 0; k++) look.set(g, w);
  for (let i = 0; i < model.ngeom; i++) {
    const [a, b, c] = [size[i * 3], size[i * 3 + 1], size[i * 3 + 2]];
    const wire = look.get(i);
    let geo;
    switch (Number(type[i])) {
      case 0: geo = new THREE.PlaneGeometry(a * 2, b * 2); break;
      case 2: geo = new THREE.SphereGeometry(a, 24, 16); break;
      case 3: geo = new THREE.CapsuleGeometry(a * (wire ? wire.thick : 1), b * 2, 8, 20).rotateX(Math.PI / 2); break;
      case 5: geo = new THREE.CylinderGeometry(a, a, b * 2, 24).rotateX(Math.PI / 2); break;
      default: geo = new THREE.BoxGeometry(a * 2, b * 2, c * 2);
    }
    const alpha = rgba[i * 4 + 3];
    const mat = new THREE.MeshStandardMaterial({
      color: wire ? new THREE.Color(wire.color) : new THREE.Color(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]),
      roughness: 0.6, metalness: 0.05, transparent: alpha < 1, opacity: alpha, depthWrite: alpha >= 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = alpha >= 1 && Number(type[i]) !== 0;
    mesh.receiveShadow = alpha >= 1;
    root.add(mesh);
    meshes.push(mesh);
  }
  // 筐体のモデルと重なる物: 床・壁・屋根・台車と、台車を運ぶ梁 (carx に付いた絵)
  const carx = id(O.mjOBJ_BODY, 'carx');
  const shell = new Set(['floor', 'wall_back', 'wall_front', 'wall_left', 'wall_right', 'roof', 'trolley'].map((n) => id(O.mjOBJ_GEOM, n)));
  shellMeshes = meshes.filter((m, i) => shell.has(i) || model.geom_bodyid[i] === carx);
  applyCabinet();
}
// 本体を吊る軸。台車から首 (本体の中) までを、毎フレームつなぎ直して描く (伸び縮み・傾き・しなりが見える)。
// 軸の真ん中の継ぎ目を通るなだらかな曲線にして、短い筒をつないで描く。伸び縮みする 3 段の管なので、下の段ほど太い。
const SHAFT_N = 12;
const shaftMat = new THREE.MeshStandardMaterial({ color: 0xbfc4cc, roughness: 0.4, metalness: 0.3 });
const shaftSegs = Array.from({ length: SHAFT_N }, (_, i) => {
  const r = [0.008, 0.0095, 0.011][Math.floor(i * 3 / SHAFT_N)];
  const seg = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 14).rotateX(Math.PI / 2), shaftMat);
  seg.castShadow = true;
  root.add(seg);
  return seg;
});
const shaftP0 = new THREE.Vector3(), shaftP1 = new THREE.Vector3(), shaftP2 = new THREE.Vector3();
const shaftA = new THREE.Vector3(), shaftB = new THREE.Vector3(), shaftDir = new THREE.Vector3(), AXIS_Z = new THREE.Vector3(0, 0, 1);
const shaftAt = (t, out) => out.set(0, 0, 0).addScaledVector(shaftP0, (1 - t) * (1 - t)).addScaledVector(shaftP1, 2 * t * (1 - t)).addScaledVector(shaftP2, t * t);
function syncMeshes(sim) {
  const pos = sim.data.geom_xpos, mat = sim.data.geom_xmat;
  shaftP0.fromArray(pos, sim.g.trolley * 3);
  shaftP2.fromArray(pos, sim.g.neck * 3);   // 軸の先 (首)。本体はここで少し傾く
  // 曲線が真ん中で継ぎ目を通るように、曲線の引っ張り先を決める
  shaftP1.fromArray(sim.data.xanchor, sim.loose.bend[0].id * 3).multiplyScalar(2).addScaledVector(shaftP0, -0.5).addScaledVector(shaftP2, -0.5);
  shaftAt(0, shaftA);
  for (let i = 0; i < SHAFT_N; i++) {
    shaftAt((i + 1) / SHAFT_N, shaftB);
    shaftDir.subVectors(shaftB, shaftA);
    const len = shaftDir.length();
    shaftSegs[i].position.addVectors(shaftA, shaftB).multiplyScalar(0.5);
    shaftSegs[i].quaternion.setFromUnitVectors(AXIS_Z, shaftDir.normalize());
    shaftSegs[i].scale.set(1, 1, len * 1.04);   // 曲がった所で隙間が出ないように、少しだけ重ねる
    shaftA.copy(shaftB);
  }
  if (cabinet) {
    // 横梁は前後に、台車は横梁の上を左右に動く。MuJoCo の (x, y) は three の (x, -z)
    const t = sim.g.trolley * 3;
    cabinet.beam.position.z = cabinet.trolley.position.z = -pos[t + 1];
    cabinet.trolley.position.x = pos[t];
  }
  for (let i = 0; i < meshes.length; i++) {
    const p = i * 3, m = i * 9;
    meshes[i].matrix.set(
      mat[m], mat[m + 1], mat[m + 2], pos[p],
      mat[m + 3], mat[m + 4], mat[m + 5], pos[p + 1],
      mat[m + 6], mat[m + 7], mat[m + 8], pos[p + 2],
      0, 0, 0, 1,
    );
  }
}

// ---------- 設定パネル
const decimals = (step) => (String(step).split('.')[1] || '').length;
const fmt = (d, v) => `${Number(v).toFixed(decimals(d.step))}${d.unit ? ' ' + d.unit : ''}`;
const inputs = {};
const presetBtns = [];
// よくある箱の形のボタン。押すと、箱の寸法・重さ・バーの隙間をまとめて入れ替える。
function buildPresets(onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'presets';
  const title = document.createElement('div');
  title.className = 'presets-title';
  title.id = 'presets-title';
  title.textContent = 'よくある形';
  const set = document.createElement('div');
  set.className = 'presets-set';
  set.setAttribute('role', 'group');
  set.setAttribute('aria-labelledby', 'presets-title');
  for (const preset of BOX_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    const s = preset.set;
    b.innerHTML = '<span class="preset-name"></span><span class="preset-size"></span>';
    b.firstChild.textContent = preset.label;
    b.lastChild.textContent = `${s.boxW}×${s.boxD}×${s.boxH}cm ${s.boxMass}g`;
    b.addEventListener('click', () => {
      Object.assign(params, s);
      saveParams();
      refreshPanel();
      onChange({ live: false });
    });
    presetBtns.push({ b, s });
    set.append(b);
  }
  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.textContent = '押すと、箱の幅・奥行・厚み・重さとバーの隙間が入れ替わり、配置が最初に戻ります (数字は目安。下のスライダーで直せます)';
  wrap.append(title, set, hint);
  return wrap;
}
function buildPanel(onChange) {
  const host = $('params');
  let group = null, box = null;
  for (const d of PARAMS) {
    if (d.group !== group) {
      group = d.group;
      box = document.createElement('section');
      box.className = 'group';
      const h = document.createElement('h2');
      h.textContent = group;
      box.append(h);
      if (group === '景品') box.append(buildPresets(onChange));
      host.append(box);
    }
    const row = document.createElement('div');
    row.className = 'row';
    const top = document.createElement('div');
    top.className = 'row-top';
    const label = document.createElement('label');
    label.htmlFor = `p-${d.id}`;
    label.textContent = d.label;
    if (!d.live) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = '形';
      tag.title = '変えると配置が最初に戻ります';
      label.append(tag);
    }
    if (d.options) {
      // 選択式: ラジオボタンを横に並べる
      const set = document.createElement('div');
      set.className = 'choice';
      set.setAttribute('role', 'radiogroup');
      set.setAttribute('aria-label', d.label);
      label.removeAttribute('for');
      const radios = d.options.map((opt, oi) => {
        const item = document.createElement('label');
        const radio = document.createElement('input');
        Object.assign(radio, { type: 'radio', name: `p-${d.id}`, value: opt, checked: params[d.id] === opt });
        radio.addEventListener('change', () => {
          if (!radio.checked) return;
          params[d.id] = opt;
          saveParams();
          updateVisibility();
          onChange(d);
        });
        item.append(radio, ` ${d.optionLabels ? d.optionLabels[oi] : `${opt} ${d.unit}`}`);
        set.append(item);
        return radio;
      });
      top.append(label);
      row.append(top, set);
      inputs[d.id] = { radios, d, row };
    } else {
      const val = document.createElement('output');
      val.className = 'val';
      val.htmlFor = `p-${d.id}`;
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', id: `p-${d.id}`, min: d.min, max: d.max, step: d.step, value: params[d.id] });
      val.textContent = fmt(d, params[d.id]);
      input.addEventListener('input', () => {
        params[d.id] = Number(input.value);
        val.textContent = fmt(d, params[d.id]);
        input.setAttribute('aria-valuetext', val.textContent);
        saveParams();
        updateVisibility();
        onChange(d);
      });
      top.append(label, val);
      row.append(top, input);
      inputs[d.id] = { input, val, d, row };
    }
    if (d.note) {
      // 設定から計算した値を見せる 1 行 (ほかの設定を変えても追いかける)
      const note = document.createElement('div');
      note.className = 'hint note-live';
      row.append(note);
      inputs[d.id].note = note;
    }
    if (d.hint) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = d.hint;
      row.append(hint);
    }
    box.append(row);
  }
  updateVisibility();
}
// 条件つきの項目 (4 本バーのときだけ要る設定など) を出し入れする
function updateVisibility() {
  const mode = params.stage === 1 ? 'hook' : 'bridge';
  for (const { d, row, note } of Object.values(inputs)) {
    row.hidden = (d.mode && d.mode !== mode) || (d.showIf ? !d.showIf(params) : false);
    if (note && !row.hidden) note.textContent = d.note(params);
  }
  for (const box of document.querySelectorAll('#params .group')) {
    box.hidden = ![...box.querySelectorAll('.row')].some((r) => !r.hidden);
  }
  // いまの数字と同じ形のボタンに印を付ける
  for (const { b, s } of presetBtns) b.setAttribute('aria-pressed', String(Object.keys(s).every((k) => params[k] === s[k])));
}
function refreshPanel() {
  for (const { input, val, radios, d } of Object.values(inputs)) {
    if (radios) { for (const r of radios) r.checked = Number(r.value) === params[d.id]; continue; }
    input.value = params[d.id];
    val.textContent = fmt(d, params[d.id]);
  }
  updateVisibility();
}

// ---------- 起動
async function start() {
  let mujoco;
  try {
    mujoco = await loadMujoco();
  } catch (e) {
    console.error(e);
    overlay.textContent = '物理エンジン (MuJoCo) を読み込めませんでした。\nサーバー (node server.mjs) が動いているかを確かめて、ページを読み込み直してください。';
    return;
  }
  const sim = new CraneSim(mujoco);
  const rebuild = () => { sim.build(params); rebuildMeshes(sim); };
  try {
    rebuild();
  } catch (e) {
    // 保存してあった設定でモデルが作れないときは、既定値でやり直す。
    console.error(e);
    params = defaultParams();
    saveParams();
    rebuild();
  }
  buildPanel((d) => { if (d.live) sim.applyLive(params); else rebuild(); });
  overlay.hidden = true;
  resize();

  const btn1 = $('btn1'), btn2 = $('btn2'), btnStop = $('btn-stop'), btnReset = $('btn-reset');
  btnReset.disabled = false;
  const press = (n) => { sim.press(n); };
  const release = (n) => { sim.release(n); };

  // 画面のボタン: 押している間だけ動く。キーボード (スペース・Enter) でも同じ。
  for (const [btn, n] of [[btn1, 1], [btn2, 2]]) {
    btn.addEventListener('pointerdown', (e) => { if (btn.disabled) return; btn.setPointerCapture(e.pointerId); press(n); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, () => release(n));
    btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); press(n); } });
    btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release(n); } });
    btn.addEventListener('blur', () => release(n));
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  btnStop.addEventListener('click', () => sim.stopDescent());
  const btnUndo = $('btn-undo');
  btnUndo.addEventListener('click', () => sim.undo());
  btnReset.addEventListener('click', rebuild);
  $('btn-defaults').addEventListener('click', () => {
    params = defaultParams();
    saveParams();
    refreshPanel();
    rebuild();
  });

  // キーボード: スライダーやボタンを触っている間は、ゲームのキーを奪わない。
  const inField = (e) => e.target instanceof HTMLElement && e.target.closest('input, button, select, textarea');
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Shift') camKeys.add('Shift');
    if (inField(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (CAM_CODES.includes(e.code)) { camKeys.add(e.code); e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); press(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); press(2); }
    else if (e.key === ' ') { e.preventDefault(); sim.stopDescent(); }
    else if (e.key === 'r' || e.key === 'R') rebuild();
    else if (e.code === 'KeyZ') sim.undo();
  });
  window.addEventListener('keyup', (e) => {
    camKeys.delete(e.code);
    if (e.key === 'Shift') camKeys.delete('Shift');
    if (e.key === 'ArrowRight') release(1);
    else if (e.key === 'ArrowUp') release(2);
  });
  window.addEventListener('blur', () => { release(1); release(2); camKeys.clear(); });

  const hudPhase = $('hud-phase'), hudPlays = $('hud-plays'), hudWin = $('hud-win');
  let shown = {};
  function updateHud() {
    const s = { phase: sim.phase, plays: sim.plays, won: sim.won, undo: sim.canUndo(), hook: sim.hook };
    if (s.undo !== shown.undo) btnUndo.disabled = !s.undo;
    if (s.phase !== shown.phase || s.hook !== shown.hook) {
      hudPhase.textContent = s.phase === 'idle' ? '待機中 (① を押すと始まる)' : s.phase === 'waitY' ? '② を押すのを待っている' : (s.hook ? PHASE_LABEL_HOOK : PHASE_LABEL)[s.phase];
      btn1.disabled = !sim.canPress(1) && s.phase !== 'moveX';
      btn2.disabled = !sim.canPress(2) && s.phase !== 'moveY';
      btnStop.disabled = s.phase !== 'descend';
      btn1.classList.toggle('held', s.phase === 'moveX');
      btn2.classList.toggle('held', s.phase === 'moveY');
    }
    if (s.plays !== shown.plays) hudPlays.textContent = `${s.plays} 回`;
    if (s.won !== shown.won || (s.won && s.plays !== shown.plays && !shown.won)) {
      hudWin.hidden = !s.won;
      if (s.won) hudWin.textContent = s.hook ? `土台を釣り上げました (${s.plays} 回目)` : `箱がバーから落ちました (${s.plays} 回目)`;
    }
    shown = s;
  }

  let last = performance.now();
  function frame(now) {
    const dt = (now - last) / 1000;
    last = now;
    try {
      sim.advance(dt);
      syncMeshes(sim);
    } catch (e) {
      console.error(e);
      overlay.hidden = false;
      overlay.textContent = '物理の計算が止まりました。\nページを読み込み直してください。同じ設定でまた起きるときは、「全部を既定値に戻す」を試してください。';
      return;
    }
    updateHud();
    moveCamera(dt);
    orbit.update();
    renderer.render(scene, camera);
    renderInset(sim, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.__crane = { sim, camera, orbit, scene, params: () => params };  // 動作確認用
}

start();
