// 身體推算：頭盔只知道「頭」和「雙手」在哪，這個檔案負責把整個身體猜出來。
//   真的追蹤到的：頭的位置和朝向、手腕、手指關節
//   用算的：肩膀、手肘、骨盆、膝蓋、腳（所以原地抬一隻腳，它不會知道）
// 這裡只算座標，不畫東西。畫的部分在 figure.js。
import * as THREE from 'three';

// 手的 25 個關節（順序固定：手腕、拇指 4 個、其他四指各 5 個）
export const JOINT_NAMES = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
];
// 每根手指從手腕一路到指尖，是上面清單的第幾個
export const FINGER_CHAINS = {
  thumb: [0, 1, 2, 3, 4],
  index: [0, 5, 6, 7, 8, 9],
  middle: [0, 10, 11, 12, 13, 14],
  ring: [0, 15, 16, 17, 18, 19],
  pinky: [0, 20, 21, 22, 23, 24],
};
export const TIP_INDEX = { thumb: 4, index: 9, middle: 14, ring: 19, pinky: 24 };

// ───────── 身體比例（以眼睛高度 1.6 公尺的人為準，會依實際身高縮放） ─────────
const BODY = {
  eyeToHeadCenter: 0.085, // 眼睛到頭中心（往後）
  headToNeck: 0.165, //      頭中心到頸根（往下）
  shoulderHalf: 0.19, //     肩膀半寬
  shoulderDrop: 0.04, //     肩膀比頸根低多少
  hipHalf: 0.095, //         髖關節半寬
  upperArm: 0.28,
  forearm: 0.26,
  thigh: 0.45,
  shin: 0.44,
  ankleHeight: 0.04, //      腳踝離地
  footLength: 0.16,
};

const STAND_RISE = 0.25; //     身高校正往上追的速度（公尺/秒）
const STAND_SETTLE = 0.004; // 身高校正往下修的速度（公尺/秒，很慢）
const STAND_NEAR = 0.2; //     頭離站直高度這麼近＝你大概是站著的（公尺），用上面的速度往下修
const STAND_SETTLE_FAR = 0.0003; // 頭低很多（蹲著、坐著）時往下修的速度：慢十幾倍，人才不會越蹲越小
const ARM_STRETCH = 2; //      手伸得比模型手臂還遠時，手臂最多可以拉長幾倍（手才不會跟手臂分家）

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;
const smooth = (t) => t * t * (3 - 2 * t);

const _d = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// 兩段式 IK：知道「根部」和「末端想去的地方」，以及兩段骨頭的長度，算出中間關節（手肘或膝蓋）在哪。
// pole 是「關節要往哪邊凸」的方向（膝蓋往前、手肘往後下方）。
// 結果寫進 joint 和 end（如果目標太遠，end 會停在手腳伸直能到的最遠處）。
export function solveTwoBone(root, target, length1, length2, pole, joint, end) {
  _d.subVectors(target, root);
  const reach = length1 + length2;
  const distance = clamp(_d.length(), Math.abs(length1 - length2) + 1e-3, reach - 1e-3);
  if (_d.lengthSq() < 1e-8) _d.set(0, -1, 0);
  _d.normalize();
  end.copy(root).addScaledVector(_d, distance);
  // 餘弦定理：根部那個角有多大
  const cosA = clamp((length1 * length1 + distance * distance - length2 * length2) / (2 * length1 * distance), -1, 1);
  const along = length1 * cosA;
  const out = length1 * Math.sqrt(1 - cosA * cosA);
  // 把 pole 方向裡「沿著骨頭」的成分拿掉，只留垂直的部分
  _pole.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_pole.lengthSq() < 1e-6) _pole.set(_d.y, -_d.x, 0); // pole 剛好跟骨頭同方向時，隨便找一個垂直方向
  _pole.normalize();
  joint.copy(root).addScaledVector(_d, along).addScaledVector(_pole, out);
}

const pair = () => [new THREE.Vector3(), new THREE.Vector3()];

export class BodySolver {
  constructor({ minStandEye = 1.45 } = {}) {
    this.minStandEye = minStandEye;
    this.reset();
    // 所有部位的座標（「使用者自己的世界」座標；鏡射由 figure.js 處理）
    // 成對的部位：[0] 是左、[1] 是右
    this.p = {
      eye: new THREE.Vector3(),
      headC: new THREE.Vector3(),
      neck: new THREE.Vector3(),
      hipC: new THREE.Vector3(),
      shoulder: pair(),
      elbow: pair(),
      wrist: pair(),
      hipJ: pair(),
      knee: pair(),
      ankle: pair(),
      toe: pair(),
    };
    // 方向：right/forward 是軀幹的右邊和前面；headRight/headUp/headForward 跟著頭轉
    this.right = new THREE.Vector3(1, 0, 0);
    this.forward = new THREE.Vector3(0, 0, -1);
    this.headRight = new THREE.Vector3(1, 0, 0);
    this.headUp = new THREE.Vector3(0, 1, 0);
    this.headForward = new THREE.Vector3(0, 0, -1);
    this.headQuaternion = new THREE.Quaternion();
    this.handJoints = [null, null]; // 有追到手指時，這裡是 25 個關節的座標（Float32Array，長度 75）
    this.handTracked = [false, false];
    this.scale = 1;
    this.crouch = 0; // 0 站直 → 1 蹲到底
    this.velocity = new THREE.Vector3();
    this.feet = [0, 1].map(() => ({
      plant: new THREE.Vector3(), //  腳現在踩在哪
      yaw: 0, //                      腳尖朝哪
      stepping: false,
      t: 0,
      duration: 0.34,
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      yawFrom: 0,
      yawTo: 0,
    }));
    this._lastHip = new THREE.Vector3();
  }

  // 重新校正（剛戴上頭盔時呼叫）
  reset() {
    this.standEye = this.minStandEye; // 目前認定的「站直時眼睛高度」
    this.bodyYaw = 0;
    this.headYaw = 0;
    this.started = false;
  }

  // pose = { head: { position, quaternion }, hands: [ { active, handedness, wrist, palm, joints } ... ] }
  update(dt, pose) {
    const p = this.p;
    const B = BODY;

    // ── 頭 ──
    p.eye.copy(pose.head.position);
    this.headQuaternion.copy(pose.head.quaternion);
    this.headForward.set(0, 0, -1).applyQuaternion(this.headQuaternion);
    this.headUp.set(0, 1, 0).applyQuaternion(this.headQuaternion);
    this.headRight.set(1, 0, 0).applyQuaternion(this.headQuaternion);

    // 身高校正：頭到過的最高處就當作站直的高度。
    // 但不是一看到就全信：往上只能慢慢追（頭盔定位偶爾跳一下，不會把人瞬間拉高）。
    // 也會慢慢往下修：頭接近站直高度時修得快一點（量高了一點點，幾十秒就修回來）；
    // 頭低很多時修得非常慢（蹲著、坐著幾乎不會縮小；但萬一一開始就量得太高，十分鐘左右還是會修回來）。
    // 有下限，所以一直坐著的人不會被當成小矮人，而是「正常身高的人坐著」
    if (!this.started) this.standEye = p.eye.y; // 第一格直接採用
    else if (p.eye.y > this.standEye) this.standEye = Math.min(p.eye.y, this.standEye + STAND_RISE * dt);
    else this.standEye -= (this.standEye - p.eye.y < STAND_NEAR ? STAND_SETTLE : STAND_SETTLE_FAR) * dt;
    this.standEye = clamp(this.standEye, this.minStandEye, 2.0);
    const s = (this.scale = this.standEye / 1.6);

    // 軀幹朝向：跟著頭的水平朝向，但慢半拍（頭轉了，身體才慢慢跟上）
    if (Math.hypot(this.headForward.x, this.headForward.z) > 0.3) {
      this.headYaw = Math.atan2(-this.headForward.x, -this.headForward.z);
    }
    if (!this.started) this.bodyYaw = this.headYaw;
    this.bodyYaw += wrapAngle(this.headYaw - this.bodyYaw) * Math.min(1, 4 * dt);
    const sin = Math.sin(this.bodyYaw);
    const cos = Math.cos(this.bodyYaw);
    this.forward.set(-sin, 0, -cos);
    this.right.set(cos, 0, -sin);

    // ── 軀幹 ──
    p.headC.copy(p.eye).addScaledVector(this.headForward, -B.eyeToHeadCenter * s);
    p.neck.copy(p.headC);
    p.neck.y -= B.headToNeck * s;

    const thigh = B.thigh * s;
    const shin = B.shin * s;
    const standHip = thigh + shin + B.ankleHeight; //                     站直時骨盆的高度
    const torsoLength = this.standEye - B.headToNeck * s - standHip; //   頸根到骨盆
    const hipY = Math.max(0.2 * s, p.neck.y - torsoLength);
    this.crouch = clamp((standHip - hipY) / (0.45 * s), 0, 1);
    // 蹲下或坐下時屁股會往後
    p.hipC.set(p.neck.x, hipY, p.neck.z).addScaledVector(this.forward, -0.1 * this.crouch * s);

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      p.shoulder[i].copy(p.neck).addScaledVector(this.right, side * B.shoulderHalf * s);
      p.shoulder[i].y -= B.shoulderDrop * s;
      p.hipJ[i].copy(p.hipC).addScaledVector(this.right, side * B.hipHalf * s);
    }

    // ── 手臂 ──
    this.handJoints[0] = this.handJoints[1] = null;
    this.handTracked[0] = this.handTracked[1] = false;
    const wristTargets = [null, null];
    for (const hand of pose.hands ?? []) {
      if (!hand?.active) continue;
      let i = hand.handedness === 'left' ? 0 : hand.handedness === 'right' ? 1 : -1;
      if (i < 0) i = _v.subVectors(hand.wrist, p.eye).dot(this.right) < 0 ? 0 : 1; // 不知道左右手時，看它在身體哪一側
      wristTargets[i] = hand.wrist;
      this.handJoints[i] = hand.joints ?? null;
      this.handTracked[i] = true;
    }
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      let target = wristTargets[i];
      if (!target) {
        // 沒追到這隻手：手臂自然垂在身體旁邊
        target = _v.copy(p.shoulder[i]).addScaledVector(this.right, side * 0.05 * s).addScaledVector(this.forward, 0.04 * s);
        target.y -= 0.5 * s;
      }
      // 手肘往「下、後、外」凸
      _pole.set(0, -0.7, 0).addScaledVector(this.forward, -0.5).addScaledVector(this.right, side * 0.5);
      const pole = _poleCopy.copy(_pole);
      // 真人的手伸得比模型手臂遠時，把手臂拉長一點去接，手掌才會連在手臂上
      const armLength = (B.upperArm + B.forearm) * s;
      const stretch = clamp(p.shoulder[i].distanceTo(target) / (armLength * 0.98), 1, ARM_STRETCH);
      solveTwoBone(p.shoulder[i], target, B.upperArm * s * stretch, B.forearm * s * stretch, pole, p.elbow[i], p.wrist[i]);
    }

    // ── 腳：踩在地上，身體走遠了才跨步 ──
    if (this.started && dt > 0) {
      _v.subVectors(p.hipC, this._lastHip).divideScalar(dt);
      _v.y = 0;
      this.velocity.lerp(_v, Math.min(1, 8 * dt));
    } else {
      this.velocity.set(0, 0, 0);
    }
    this._lastHip.copy(p.hipC);
    const speed = this.velocity.length();

    const ideal = _ideals;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      // 腳「理想上」該在的位置：髖部正下方；蹲或坐的時候腳在前面一點（大腿才會往前伸）
      ideal[i].copy(p.hipC).addScaledVector(this.right, side * 0.1 * s).addScaledVector(this.forward, 0.28 * this.crouch * s);
      ideal[i].y = 0;
    }
    if (!this.started) {
      for (let i = 0; i < 2; i++) {
        this.feet[i].plant.copy(ideal[i]);
        this.feet[i].yaw = this.bodyYaw;
        this.feet[i].stepping = false;
      }
    }
    const far = [0, 1].map((i) => this.feet[i].plant.distanceTo(ideal[i]));
    for (let i = 0; i < 2; i++) {
      if (far[i] > 1.0) {
        // 瞬間移動太遠（例如重新置中）：直接把腳放過去
        this.feet[i].plant.copy(ideal[i]);
        this.feet[i].stepping = false;
      }
    }
    // 一次只有一隻腳可以離地；離理想位置比較遠的那隻先走
    if (!this.feet[0].stepping && !this.feet[1].stepping) {
      const i = far[0] >= far[1] ? 0 : 1;
      const foot = this.feet[i];
      const turned = Math.abs(wrapAngle(this.bodyYaw - foot.yaw)) > 0.6;
      if (far[i] > 0.28 * s || (turned && speed < 0.2)) {
        foot.stepping = true;
        foot.t = 0;
        foot.duration = 0.34;
        foot.from.copy(foot.plant);
        // 邊走邊跨：往移動方向多踩出去一點，腳才不會一落地就又落後
        foot.to.copy(ideal[i]);
        if (speed > 0.05) foot.to.addScaledVector(this.velocity, Math.min(0.4 * s, speed * 0.45 * s) / speed);
        foot.yawFrom = foot.yaw;
        foot.yawTo = this.bodyYaw;
      }
    }
    // 跨大步時骨盆會稍微下沉，後腳才踩得到地（最多沉 6 公分）
    let drop = 0;
    const legReach = thigh + shin - 0.004;
    for (let i = 0; i < 2; i++) {
      if (this.feet[i].stepping) continue;
      const away = Math.hypot(this.feet[i].plant.x - p.hipJ[i].x, this.feet[i].plant.z - p.hipJ[i].z);
      const needed = Math.sqrt(Math.max(0, legReach * legReach - away * away)) + B.ankleHeight;
      drop = Math.max(drop, p.hipC.y - needed);
    }
    drop = clamp(drop, 0, 0.06 * s);
    p.hipC.y -= drop;
    p.hipJ[0].y -= drop;
    p.hipJ[1].y -= drop;

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const foot = this.feet[i];
      let lift = 0;
      if (foot.stepping) {
        foot.t = Math.min(1, foot.t + dt / foot.duration);
        const k = smooth(foot.t);
        foot.plant.lerpVectors(foot.from, foot.to, k);
        foot.yaw = foot.yawFrom + wrapAngle(foot.yawTo - foot.yawFrom) * k;
        lift = Math.sin(Math.PI * foot.t) * 0.09 * s; // 跨步時腳抬起來
        if (foot.t >= 1) foot.stepping = false;
      }
      _v.copy(foot.plant);
      _v.y = B.ankleHeight + lift;
      // 膝蓋往前（稍微往外）凸
      const pole = _poleCopy.copy(this.forward).addScaledVector(this.right, side * 0.15);
      solveTwoBone(p.hipJ[i], _v, thigh, shin, pole, p.knee[i], p.ankle[i]);
      p.toe[i].set(
        p.ankle[i].x - Math.sin(foot.yaw) * B.footLength * s,
        Math.max(0.012, p.ankle[i].y - B.ankleHeight + 0.012),
        p.ankle[i].z - Math.cos(foot.yaw) * B.footLength * s,
      );
    }

    this.started = true;
  }
}

const _poleCopy = new THREE.Vector3();
const _ideals = [new THREE.Vector3(), new THREE.Vector3()];

// ───────── 假的手指關節 ─────────
// 桌面預覽沒有頭盔，所以用算的排出一隻張開的手，讓畫面上看得到手指上的經絡。
// wrist 手腕位置、fingerDir 手指伸出去的方向、thumbDir 拇指那一側的方向。結果寫進 out（長度 75）。
export function fakeHandJoints(out, wrist, fingerDir, thumbDir) {
  const put = (index, along, lateral, curl = 0) => {
    out[index * 3] = wrist.x + fingerDir.x * along + thumbDir.x * lateral;
    out[index * 3 + 1] = wrist.y + fingerDir.y * along + thumbDir.y * lateral - curl;
    out[index * 3 + 2] = wrist.z + fingerDir.z * along + thumbDir.z * lateral;
  };
  put(0, 0, 0);
  // 拇指：往旁邊岔出去
  put(1, 0.02, 0.022);
  put(2, 0.045, 0.048);
  put(3, 0.068, 0.066);
  put(4, 0.088, 0.078);
  // 其他四指：食指靠拇指側，小指在另一側
  const lateral = [0.028, 0.008, -0.012, -0.03];
  const length = [0.95, 1.05, 0.98, 0.8];
  for (let f = 0; f < 4; f++) {
    const base = 5 + f * 5;
    put(base, 0.03, lateral[f] * 0.5);
    put(base + 1, 0.09, lateral[f]);
    put(base + 2, 0.09 + 0.04 * length[f], lateral[f] * 1.05);
    put(base + 3, 0.09 + 0.065 * length[f], lateral[f] * 1.08);
    put(base + 4, 0.09 + 0.085 * length[f], lateral[f] * 1.1);
  }
  return out;
}
