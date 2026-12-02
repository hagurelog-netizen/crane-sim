// 物理の本体と、クレーンを動かす手順。画面には依存しない (Node でも動く)。
import { buildXML, barLayout, GEO, HOOK, MECH, hookDims, openAngle, openWidthM, gramsToTorque, descentMin, shaftLen0 } from './model.js';

const VERT_SPEED = 0.16;   // 昇降の速さ (m/秒)
const OPEN_TORQUE = 1.0;   // 開くときの力 (N·m)
const IDLE_TORQUE = 0.3;   // 待機中に閉じておく力 (N·m)
const DRIVE_MAX = 80;      // 横・奥のモーターが出せる力 (N)
const ARM_HANG = 0.02;     // アームが自分の重さでまっすぐ下がろうとする強さ (N·m/rad)。あそびの中ではこれだけが効く

export const PHASE_LABEL = {
  idle: '待機中',
  moveX: '横へ移動中',
  waitY: '奥ボタン待ち',
  moveY: '奥へ移動中',
  open: 'アームを開く',
  descend: '下降中',
  settle: '下降が止まった',
  close: '掴む',
  ascend: '上昇中',
  top: '上昇が終わった',
  return: '戻る',
  release: 'アームを開いて放す',
};
// リングフックでは、アームが無いので呼び方だけ変える (機械の待ち時間は同じ)
export const PHASE_LABEL_HOOK = {
  ...PHASE_LABEL,
  open: '下降の前',
  settle: 'いちばん下で止まった',
  close: 'いちばん下で待つ',
  release: '待機位置に着いた',
};

export class CraneSim {
  constructor(mujoco) {
    this.mj = mujoco;
    this.model = null;
    this.data = null;
    this.params = null;
    this.acc = 0;
  }

  // 台や箱を作り直して、配置を最初に戻す。
  build(params) {
    this.params = { ...params };
    const model = this.mj.MjModel.from_xml_string(buildXML(this.params));
    const data = new this.mj.MjData(model);
    if (this.data) this.data.delete();
    if (this.model) this.model.delete();
    this.model = model;
    this.data = data;

    const hook = this.hook = this.params.stage === 1;   // リングフック (アームの代わりにチェーンとリング)
    const jadr = (n) => { const a = model.jnt(n); const r = { id: a.id, q: Number(a.qposadr), v: Number(a.dofadr) }; a.delete(); return r; };
    this.loose = {
      sway: [jadr('swx'), jadr('swy')], yaw: jadr('swz'), head: [jadr('hdx'), jadr('hdy')], bend: [jadr('fbx'), jadr('fby')],
      flex: hook ? [] : [jadr('farmL'), jadr('farmR')],
    };
    const aid = (n) => { const a = model.actuator(n); const r = a.id; a.delete(); return r; };
    const GEOM = this.mj.mjtObj.mjOBJ_GEOM.value;
    const gid = (n) => this.mj.mj_name2id(model, GEOM, n);   // 無い名前は -1
    const JOINT = this.mj.mjtObj.mjOBJ_JOINT.value;
    const hasJoint = (n) => this.mj.mj_name2id(model, JOINT, n) >= 0;
    const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
    this.j = { x: jadr('jx'), y: jadr('jy'), z: jadr('jz'), prize: jadr('jprize') };
    // 箱の動く部品: 中身 (左右・前後・上下に動く) と、テープで留めていないフタ
    this.box = {
      content: ['cpx', 'cpy', 'cpz'].filter(hasJoint).map(jadr),
      lids: ['jlid_a', 'jlid_b'].map((n) => (hasJoint(n) ? jadr(n) : null)),
    };
    this.a = { x: aid('ax'), y: aid('ay'), z: aid('az') };
    if (!hook) {
      Object.assign(this.j, { L: jadr('jarmL'), R: jadr('jarmR') });
      Object.assign(this.a, { L: aid('aL'), R: aid('aR') });
    }
    this.g = {
      bars: ['bar_front', 'bar_rear', 'bar_front2', 'bar_rear2'].map(gid).filter((id) => id >= 0),
      claws: hook ? [] : [gid('armL_claw'), gid('armR_claw')],
      arms: hook ? [gid('hub')] : [gid('armL_a'), gid('armL_b'), gid('armR_a'), gid('armR_b'), gid('hub')],
      prize: gid('prize'), hub: gid('hub'), trolley: gid('trolley'), neck: gid('neck'),
      // 箱の紙の面 (壁とフタ)。橋渡しのときだけある
      shell: ['prize_top', 'prize_bot', 'prize_s1', 'prize_s2', 'lid_a', 'lid_b'].map(gid).filter((id) => id >= 0),
      ring: hook ? seq(HOOK.ringSegs, (i) => gid(`ring_${i}`)) : [],
    };
    // チェーンの関節 (上から順) と、その先のリングの関節
    this.chain = hook ? [...seq(HOOK.links, (i) => jadr(`jc${i}`)), jadr('jring')] : [];
    // 獲得の判定: 橋渡しは箱がバーより下へ落ちたら。リングフックは土台が 5cm 釣り上がったら。
    this.winZ = hook ? data.qpos[jadr('jprize').q + 2] + 0.05 : barLayout(this.params).minZ - 0.02;

    this.dt = model.opt.timestep;
    this.phase = 'idle';
    this.phaseT = 0;
    this.stallT = 0;
    this.plays = 0;
    this.history = [];
    this.won = false;
    this.hold = { b1: false, b2: false };
    this.stopRequest = false;
    // target.x / y は、モーターが台車を連れて行こうとしている位置。台車そのものは、ベルト越しに付いてくる。
    this.target = { x: GEO.homeX, y: GEO.homeY, z: 0 };
    this.motor = { vx: 0, vy: 0 };
    this.force = { x: 0, y: 0 };
    // 昇降のワイヤーが吊っている重さ (軸・本体・チェーンとリング)。アームは重さを消してあるので入れない。
    this.hangMass = MECH.pipeM + MECH.headM + (hook ? this.params.chainMass / 1000 + hookDims(this.params).ringMass : 0);

    const q = data.qpos;
    q[this.j.x.q] = GEO.homeX;
    q[this.j.y.q] = GEO.homeY;
    // 中身は、最初から箱の底に載せておく (上下のあそびのいちばん下)
    if (this.box.content.length === 3) q[this.box.content[2].q] = -this.params.contentPlay / 1000;
    this.armMode('idle');
    this.applyLive(this.params);
    this.applySlop();
    this.writeCtrl();
    this.mj.mj_forward(model, data);
    this.acc = 0;
  }

  // 動かした瞬間に効く設定を、いまのモデルに書き込む。
  applyLive(params) {
    Object.assign(this.params, params);
    const p = this.params, m = this.model;
    const fr = m.geom_friction;
    const k = this.hook ? 1 : p.boxMu;
    for (const id of this.g.ring) fr[id * 3] = p.ringMu;
    for (const id of this.g.bars) fr[id * 3] = p.barMu * k;
    for (const id of this.g.claws) fr[id * 3] = p.clawMu * k;
    for (const id of this.g.arms) fr[id * 3] = 0.3 * k;
    fr[this.g.prize * 3] = 0.4 * k;
    for (const id of this.g.shell) fr[id * 3] = 0.4 * k;
    m.opt.gravity[2] = -9.81 * p.gravity;
    // 昇降: ワイヤーは吊っている重さを支える。押し込みは、その重さのうち設定の力ぶんだけを景品に預ける。
    const W = this.hangMass * 9.81 * p.gravity;
    this.zBias = W / GEO.zKp;   // 重さでばねが伸びるぶん、目標を上へずらしておく
    m.actuator_forcerange[this.a.z * 2] = W - (p.pushForce / 1000) * 9.81;
    m.actuator_forcerange[this.a.z * 2 + 1] = W + 60;

    // ゆるさ (0〜100%) を、ばねの固さに直す。0% は固い側、100% はゆるい側 (間は等比でつなぐ)。
    const mix = (hard, soft, pct) => hard * Math.pow(soft / hard, pct / 100);
    const stiff = m.jnt_stiffness, damp = m.dof_damping, fric = m.dof_frictionloss;
    // 横・奥の駆動: ベルトの固さ (N/m) と、ギアやベルトのあそび (片側, m)。揺り返しが 2〜3 回で収まる程度の抵抗を付ける。
    const kb = mix(60000, 1500, p.beltLoose);
    this.belt = { k: kb, half: p.driveSlack / 2000, cx: 0.7 * Math.sqrt(kb * 2.9), cy: 0.7 * Math.sqrt(kb * 1.9) };
    // あそびのある関節: play (rad) までは、ばねが効かない。その先は固さ k で押し返す。
    // grip はあそびの中の渋さ (乾いた摩擦, N·m)。小さいと、止まった後もカタカタ揺れ続ける。
    this.slop = [];
    const grip = mix(2e-4, 2e-2, p.shaftGrip);
    const slop = (j, k, inertia, zeta, playDeg, kFree, loss) => {
      stiff[j.id] = k; fric[j.v] = loss;
      const cEng = 2 * zeta * Math.sqrt(k * inertia);
      const s = { j, play: playDeg * Math.PI / 180, keep: 1 - kFree / k, cEng, cFree: 0.02 * cEng, center: 0 };
      this.slop.push(s);
      return s;
    };
    // 本体: 軸の付け根の傾き (前後・左右)、軸の先の首の傾き、軸まわりのねじれ
    for (const j of this.loose.sway) slop(j, mix(150, 8, p.bodyLoose), 0.1, 0.2, p.shaftPlay, 0, grip);
    for (const j of this.loose.head) slop(j, mix(400, 30, p.bodyLoose), 0.004, 0.3, p.headPlay, 0, grip * 0.3);
    this.yawSlop = slop(this.loose.yaw, mix(15, 0.5, p.bodyLoose), 0.004, 0.25, p.yawPlay, 0, grip * 0.3);
    // 軸のしなり: 軸を 1 本の曲がる棒と見たときの曲げにくさ (N·m²)。0% は曲がらない棒。
    // 継ぎ目の固さは 曲げにくさ ÷ 軸の長さ なので、長く伸びた軸ほどよく曲がる (applySlop が毎回入れる)。
    this.flexEI = p.shaftFlex > 0 ? mix(60, 0.8, p.shaftFlex) : Infinity;
    for (const j of this.loose.bend) fric[j.v] = grip * 0.3;
    if (this.hook) {
      // チェーンの関節の抵抗。0% は 10 往復しても揺れがほとんど減らない、100% は 1〜2 往復で止まる。
      const c = mix(5e-5, 8e-3, p.swingDamp);
      for (const j of this.chain) for (let i = 0; i < 3; i++) damp[j.v + i] = c;
      this.travel = -hookDims(p).zLow;
      return;
    }
    // アーム: 前後へのしなり (付け根のあそびつき) と、開いているときに押されて逃げる固さ
    for (const j of this.loose.flex) slop(j, mix(30, 2, p.armLoose), 0.0012, 0.3, p.armPlay, ARM_HANG, grip * 0.02);
    this.openKp = mix(12, 0.4, p.armLoose);
    // 開く側には突き当たりがある: 開き位置から「遊び」のぶんだけ余計に開いたら、それ以上は開かない。
    // ここで止まるので、爪で箱を押す力が箱に伝わる。遊びは 1 度 (0%) 〜 15 度 (100%)。
    const stop = openAngle(openWidthM(p), p) + (1 + 14 * p.armLoose / 100) * Math.PI / 180;
    for (const j of [this.j.L, this.j.R]) m.jnt_range[j.id * 2 + 1] = Math.min(GEO.armMax, stop);
    this.travel = -descentMin(0, p);
    this.armMode(this.armModeName);
  }

  // アームの状態: idle (軽く閉じる) / open (開く) / grip (設定の力で閉じる) / lift (上昇中の倍率つき)
  armMode(name) {
    this.armModeName = name;
    if (this.hook) return;   // リングフックにはアームが無い
    const p = this.params, m = this.model, fr = m.actuator_forcerange;
    let tL, tR, kp;
    if (name === 'open') {
      // 開いているときは、ばねで開き位置を保つ。押されればそのぶん逃げる。
      tL = tR = OPEN_TORQUE; kp = this.openKp ?? 8; this.armTarget = openAngle(openWidthM(p), p);
    } else {
      // 閉じるときは、目標を閉じきった先に置いて、いつも設定どおりの一定の力で閉じる。
      kp = 8; this.armTarget = -3;
      if (name === 'idle') tL = tR = IDLE_TORQUE;
      else {
        const k = name === 'lift' ? p.liftMult : 1;
        tL = gramsToTorque(p.powerL, p) * k; tR = gramsToTorque(p.powerR, p) * k;
      }
    }
    const NPRM = m.actuator_gainprm.length / m.nu;
    const kv = 2 * 0.6 * Math.sqrt(kp * 0.004);
    for (const [id, t] of [[this.a.L, tL], [this.a.R, tR]]) {
      fr[id * 2] = -t; fr[id * 2 + 1] = t;
      m.actuator_gainprm[id * NPRM] = kp;
      m.actuator_biasprm[id * NPRM + 1] = -kp;
      m.actuator_biasprm[id * NPRM + 2] = -kv;
    }
  }

  // あそびのある関節のばねを、いまの角度に合わせて作る。
  // MuJoCo のばねは「戻る先」からのずれに比例して押す。戻る先を毎ステップ動かして、
  // 「あそびの中は弱く (重さぶんだけ)、越えたら固い」という折れ線のばねにする。
  applySlop() {
    const q = this.data.qpos, ref = this.model.qpos_spring, damp = this.model.dof_damping;
    // 軸のしなり: 継ぎ目を、いまの軸の長さの真ん中に置く。固さは長さに反比例 (上限は、計算が暴れない 400)。
    const L = Math.max(0.05, shaftLen0() - q[this.j.z.q]);
    const kb = Math.min(400, this.flexEI / L);
    const cb = 2 * 0.35 * Math.sqrt(kb * (MECH.headM * (L / 2 + MECH.neck) ** 2 + 0.003));
    for (const j of this.loose.bend) {
      this.model.jnt_stiffness[j.id] = kb; damp[j.v] = cb;
      this.model.jnt_pos[j.id * 3 + 2] = MECH.neck + L / 2;
    }
    for (const s of this.slop) {
      const th = q[s.j.q] - s.center;
      const inPlay = Math.max(-s.play, Math.min(s.play, th));
      ref[s.j.q] = s.center + inPlay * s.keep;
      damp[s.j.v] = th === inPlay ? s.cFree : s.cEng;
    }
  }

  // ベルトが台車を引く力。モーターの位置と台車の位置のずれが、あそびを越えたぶんだけ引く。
  beltForce(j, xm, vm, c) {
    const b = this.belt, e = xm - this.data.qpos[j.q];
    if (Math.abs(e) <= b.half) return 0;
    const s = Math.sign(e);
    const f = b.k * (e - s * b.half) + c * (vm - this.data.qvel[j.v]);
    return s * Math.min(DRIVE_MAX, Math.max(0, s * f));   // 噛んでいる側へ引くだけ (逆向きには押さない)
  }

  writeCtrl() {
    const c = this.data.ctrl;
    c[this.a.x] = this.force.x; c[this.a.y] = this.force.y; c[this.a.z] = this.target.z + this.zBias;
    if (!this.hook) { c[this.a.L] = this.armTarget; c[this.a.R] = this.armTarget; }
  }

  setPhase(name) { this.phase = name; this.phaseT = 0; this.stallT = 0; }

  // ボタン 1 (横) と 2 (奥)。押している間だけ動く。
  press(btn) {
    if (btn === 1 && this.phase === 'idle') {
      // プレイを始める直前の状態を覚えておく (1 手戻る用)。古いものは 50 手ぶんまで。
      this.history.push({ qpos: Float64Array.from(this.data.qpos), qvel: Float64Array.from(this.data.qvel), plays: this.plays, won: this.won });
      if (this.history.length > 50) this.history.shift();
      this.hold.b1 = true; this.plays += 1; this.setPhase('moveX');
    }
    else if (btn === 2 && this.phase === 'waitY') { this.hold.b2 = true; this.setPhase('moveY'); }
  }
  release(btn) {
    if (btn === 1 && this.phase === 'moveX') { this.hold.b1 = false; this.setPhase('waitY'); }
    else if (btn === 2 && this.phase === 'moveY') { this.hold.b2 = false; this.armMode('open'); this.setPhase('open'); }
  }
  // 1 手戻る: 直前のプレイを始める前の状態 (箱の位置と向き、回数) に戻す。プレイの途中でも戻せる。
  canUndo() { return this.history.length > 0; }
  undo() {
    const snap = this.history.pop();
    if (!snap) return false;
    this.data.qpos.set(snap.qpos);
    this.data.qvel.set(snap.qvel);
    this.data.qacc_warmstart.fill(0);
    this.plays = snap.plays;
    this.won = snap.won;
    this.hold = { b1: false, b2: false };
    this.stopRequest = false;
    this.target = { x: GEO.homeX, y: GEO.homeY, z: 0 };
    this.motor = { vx: 0, vy: 0 };
    this.force = { x: 0, y: 0 };
    this.armMode('idle');
    this.setPhase('idle');
    this.applySlop();
    this.writeCtrl();
    this.mj.mj_forward(this.model, this.data);
    this.acc = 0;
    return true;
  }

  // 下降中にもう一度押すと、その高さで止める。
  stopDescent() { if (this.phase === 'descend') this.stopRequest = true; }

  canPress(btn) { return btn === 1 ? this.phase === 'idle' : this.phase === 'waitY'; }

  control() {
    const dt = this.dt, p = this.params, t = this.target;
    const q = this.data.qpos, v = this.data.qvel;
    const speed = p.moveSpeed / 100, mo = this.motor;
    // モーターの速さが変わる速さ (m/秒²)。動き出しと、止まるとき。
    const up = speed / Math.max(p.accelTime, dt), down = speed / Math.max(p.stopTime, dt);
    const xEnd = GEO.xRange[1] - 0.01, yEnd = GEO.yRange[1] - 0.01;
    let wantX = 0, wantY = 0, goHome = false;
    this.phaseT += dt;
    switch (this.phase) {
      case 'moveX':
        // 端の手前で、止まるまでの距離を残してブレーキを掛ける
        if (t.x + mo.vx * mo.vx / (2 * down) < xEnd) wantX = speed;
        break;
      case 'moveY':
        if (t.y + mo.vy * mo.vy / (2 * down) < yEnd) wantY = speed;
        break;
      case 'open':
        if (this.phaseT > 0.6) this.setPhase('descend');
        break;
      case 'descend': {
        // リングフックは、決まった深さまで下りるだけ (チェーンがたるむので、押し返されて止まることは無い)
        const zMin = this.hook ? hookDims(p).zMin(p.ringDrop) : Math.max(descentMin(p.descentLimit, p), descentMin(0, p) + 0.004);
        t.z = Math.max(zMin, t.z - VERT_SPEED * dt);
        const moving = v[this.j.z.v] < -0.25 * VERT_SPEED;
        this.stallT = (this.phaseT > 0.15 && !moving) ? this.stallT + dt : 0;
        if (this.stopRequest || this.stallT > 0.06) {
          // 押し返されて止まったときは、押し込みの力が掛かったままの位置で止める (ばねが縮んだまま)。
          // 相手が逃げれば、ばねが伸びるぶんだけ力は抜ける。ボタンで止めたときは、その場で止めるだけ。
          const preload = this.stopRequest ? 0 : (p.pushForce / 1000) * 9.81 / GEO.zKp;
          t.z = Math.max(zMin, q[this.j.z.q] - preload);
          this.stopRequest = false;
          this.setPhase('settle');
        }
        break;
      }
      case 'settle':
        if (this.phaseT > 0.3) { this.armMode('grip'); this.setPhase('close'); }
        break;
      case 'close':
        if (this.phaseT > 1.0) { this.armMode('lift'); this.setPhase('ascend'); }
        break;
      case 'ascend':
        t.z = Math.min(0, t.z + VERT_SPEED * dt);
        // 重い物を持つと昇降のばねがたわむので、「上がりきって止まった」で判定する
        if (t.z >= 0 && q[this.j.z.q] > -0.03 && Math.abs(v[this.j.z.v]) < 0.02) { this.armMode('grip'); this.setPhase('top'); }
        break;
      case 'top':
        if (this.phaseT > 0.3) this.setPhase('return');
        break;
      case 'return': {
        // 待機位置の手前で、止まるまでの距離に合わせて速さを落とす
        const dx = GEO.homeX - t.x, dy = GEO.homeY - t.y;
        goHome = true;
        wantX = Math.sign(dx) * Math.min(speed, Math.sqrt(2 * down * Math.abs(dx)));
        wantY = Math.sign(dy) * Math.min(speed, Math.sqrt(2 * down * Math.abs(dy)));
        if (dx === 0 && dy === 0 && this.phaseT > 0.2) { this.armMode('open'); this.setPhase('release'); }
        break;
      }
      case 'release':
        if (this.phaseT > 0.8) { this.armMode('idle'); this.setPhase('idle'); }
        break;
    }
    // モーター: 目標の速さへ、決めた時間で立ち上がる・止まる。ボタンを離した後も、止まるまでは進む (惰性)。
    const ramp = (v, want) => {
      const r = (Math.abs(want) > Math.abs(v) && want * v >= 0 ? up : down) * dt;
      return v + Math.max(-r, Math.min(r, want - v));
    };
    mo.vx = ramp(mo.vx, wantX); mo.vy = ramp(mo.vy, wantY);
    t.x += mo.vx * dt; t.y += mo.vy * dt;
    if (t.x > xEnd) { t.x = xEnd; mo.vx = 0; }
    if (t.y > yEnd) { t.y = yEnd; mo.vy = 0; }
    if (goHome) {
      // 待機位置に届いたら、そこで止める
      if (Math.abs(GEO.homeX - t.x) <= Math.abs(mo.vx) * dt + 1e-6) { t.x = GEO.homeX; mo.vx = 0; }
      if (Math.abs(GEO.homeY - t.y) <= Math.abs(mo.vy) * dt + 1e-6) { t.y = GEO.homeY; mo.vy = 0; }
    }
    this.force.x = this.beltForce(this.j.x, t.x, mo.vx, this.belt.cx);
    this.force.y = this.beltForce(this.j.y, t.y, mo.vy, this.belt.cy);
    // 下りるほど本体がねじれる: ねじれのばねの真ん中を、下りた深さに合わせてずらす。
    const depth = Math.min(1, Math.max(0, -q[this.j.z.q] / this.travel));
    this.yawSlop.center = (p.descentTwist * Math.PI / 180) * depth;
    this.applySlop();
    this.writeCtrl();
    const pz = q[this.j.prize.q + 2];
    if (!this.won && (this.hook ? pz > this.winZ : pz < this.winZ)) this.won = true;
  }

  // 実時間 seconds ぶん進める。時間の速さの設定もここで効く。
  advance(seconds) {
    // 画面の更新が遅いときも実時間に追いつく (1 回に 0.25 秒ぶんまで)。
    this.acc += Math.min(seconds, 0.25) * this.params.timeScale;
    let n = 0;
    while (this.acc >= this.dt && n < 200) {
      this.control();
      this.mj.mj_step(this.model, this.data);
      this.acc -= this.dt;
      n += 1;
    }
    if (n >= 200) this.acc = 0;
    return n;
  }

  prizePos() {
    const q = this.data.qpos, a = this.j.prize.q;
    return [q[a], q[a + 1], q[a + 2]];
  }

  // リングの位置 (リングの中心, m)。リングフックのときだけ。
  ringPos() {
    const x = this.data.geom_xpos, a = this.g.ring[0] * 3, b = this.g.ring[HOOK.ringSegs / 2] * 3;
    return [(x[a] + x[b]) / 2, (x[a + 1] + x[b + 1]) / 2, (x[a + 2] + x[b + 2]) / 2];
  }

  dispose() {
    if (this.data) this.data.delete();
    if (this.model) this.model.delete();
    this.data = this.model = null;
  }
}
