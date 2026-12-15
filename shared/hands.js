// 共用：手部追蹤
// 把頭盔給的 25 個手部關節整理成好用的資料：手掌位置、指尖、有沒有捏、揮多快……
// 作品二、三都用這個檔案。
import * as THREE from 'three';

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
// 頭盔對關節的命名（拇指的名字跟其他四指不太一樣）
const TIP_JOINT = {
  thumb: 'thumb-tip',
  index: 'index-finger-tip',
  middle: 'middle-finger-tip',
  ring: 'ring-finger-tip',
  pinky: 'pinky-finger-tip',
};

const PINCH_ON = 0.022; //  拇指和食指距離小於這個（公尺）＝捏住
const PINCH_OFF = 0.04; //  要張開超過這個才算放開（兩個數字不同，才不會在邊緣一直抖）
const TOUCH_ON = 0.024; //  拇指碰到其他指尖的距離

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// 一隻手的資料（不管是頭盔追到的真手、手把、還是桌面預覽的滑鼠，格式都一樣）
export function createHandState() {
  return {
    active: false, //          現在有沒有被看到
    handedness: null, //       'left' 或 'right'
    source: null, //           'hand' 徒手、'controller' 手把、'mouse' 滑鼠
    palm: new THREE.Vector3(), //        手掌中心
    palmNormal: new THREE.Vector3(0, -1, 0), // 掌心朝的方向（朝下是 0,-1,0）
    wrist: new THREE.Vector3(),
    tips: Object.fromEntries(FINGERS.map((f) => [f, new THREE.Vector3()])), // 五個指尖
    hasJoints: false, //       有沒有完整的手指關節（手把和滑鼠沒有）
    velocity: new THREE.Vector3(),
    speed: 0, //               手掌移動速度（公尺/秒）
    pinch: false, //           拇指＋食指捏住
    pinchStarted: false, //    這一格剛捏下去
    pinchEnded: false, //      這一格剛放開
    pinchPoint: new THREE.Vector3(), // 捏的位置
    touch: { index: false, middle: false, ring: false, pinky: false }, //         拇指正碰著哪根手指
    touchStarted: { index: false, middle: false, ring: false, pinky: false }, //  這一格剛碰到
    _last: new THREE.Vector3(),
    _hasLast: false,
  };
}

// 每一格收尾：算速度、算「剛捏下去／剛放開」
function finishHand(state, dt, pinchNow, touchNow) {
  if (state._hasLast && dt > 0) {
    _a.subVectors(state.palm, state._last).divideScalar(dt);
    state.velocity.lerp(_a, Math.min(1, 12 * dt)); // 稍微平滑，避免抖動
    state.speed = state.velocity.length();
  } else {
    state.velocity.set(0, 0, 0);
    state.speed = 0;
  }
  state._last.copy(state.palm);
  state._hasLast = true;
  state.pinchStarted = pinchNow && !state.pinch;
  state.pinchEnded = !pinchNow && state.pinch;
  state.pinch = pinchNow;
  for (const finger of ['index', 'middle', 'ring', 'pinky']) {
    const now = !!touchNow?.[finger];
    state.touchStarted[finger] = now && !state.touch[finger];
    state.touch[finger] = now;
  }
}

function deactivate(state) {
  const wasPinching = state.pinch;
  state.active = false;
  state._hasLast = false;
  state.speed = 0;
  state.pinchStarted = false;
  state.pinchEnded = wasPinching;
  state.pinch = false;
  for (const finger of ['index', 'middle', 'ring', 'pinky']) state.touch[finger] = state.touchStarted[finger] = false;
}

// ───────── 頭盔裡的手（徒手或手把） ─────────
export class HandTracker {
  constructor(renderer, scene) {
    this.hands = [createHandState(), createHandState()];
    this.sources = [0, 1].map((i) => {
      const hand = renderer.xr.getHand(i);
      const grip = renderer.xr.getControllerGrip(i);
      const controller = renderer.xr.getController(i);
      const record = { hand, grip, controller, trigger: false };
      // 頭盔告訴我們這是左手還是右手
      hand.addEventListener('connected', (event) => (this.hands[i].handedness = event.data.handedness));
      grip.addEventListener('connected', (event) => (this.hands[i].handedness = event.data.handedness));
      // 手把的板機＝捏
      controller.addEventListener('selectstart', () => (record.trigger = true));
      controller.addEventListener('selectend', () => (record.trigger = false));
      scene.add(hand, grip, controller);
      return record;
    });
  }

  update(dt) {
    this.sources.forEach((source, i) => this.updateOne(this.hands[i], source, dt));
  }

  updateOne(state, { hand, grip, trigger }, dt) {
    const joints = hand.joints;
    const wrist = joints['wrist'];
    const middleBase = joints['middle-finger-metacarpal'];

    // 徒手：有完整的手指關節
    if (hand.visible && wrist?.visible && middleBase?.visible && joints['thumb-tip']?.visible) {
      state.active = true;
      state.source = 'hand';
      state.hasJoints = true;
      wrist.getWorldPosition(state.wrist);
      for (const finger of FINGERS) joints[TIP_JOINT[finger]].getWorldPosition(state.tips[finger]);

      // 手掌中心：手腕和中指根部的中間再往前一點
      joints['middle-finger-phalanx-proximal'].getWorldPosition(_a);
      state.palm.copy(state.wrist).lerp(_a, 0.6);

      // 掌心方向：用「手腕→食指根」和「手腕→小指根」兩條線做外積。左右手方向相反，要翻面
      joints['index-finger-metacarpal'].getWorldPosition(_a).sub(state.wrist);
      joints['pinky-finger-metacarpal'].getWorldPosition(_b).sub(state.wrist);
      state.palmNormal.crossVectors(_a, _b).normalize();
      if (state.handedness === 'left') state.palmNormal.negate();

      const pinchDistance = state.tips.thumb.distanceTo(state.tips.index);
      const pinchNow = state.pinch ? pinchDistance < PINCH_OFF : pinchDistance < PINCH_ON;
      state.pinchPoint.copy(state.tips.thumb).lerp(state.tips.index, 0.5);
      const touchNow = {};
      for (const finger of ['index', 'middle', 'ring', 'pinky']) {
        const d = state.tips.thumb.distanceTo(state.tips[finger]);
        touchNow[finger] = state.touch[finger] ? d < TOUCH_ON * 1.7 : d < TOUCH_ON;
      }
      finishHand(state, dt, pinchNow, touchNow);
      return;
    }

    // 手把：只有一個位置，板機當作捏
    if (grip.visible) {
      state.active = true;
      state.source = 'controller';
      state.hasJoints = false;
      grip.getWorldPosition(state.palm);
      state.wrist.copy(state.palm);
      for (const finger of FINGERS) state.tips[finger].copy(state.palm);
      state.palmNormal.set(0, -1, 0);
      state.pinchPoint.copy(state.palm);
      finishHand(state, dt, trigger, null);
      return;
    }

    deactivate(state);
  }
}

// ───────── 桌面預覽：用滑鼠假裝一隻手 ─────────
// 滑鼠指到哪，手就在那裡；按住左鍵＝捏。
// getPoint(raycaster, out) 由各作品自己決定滑鼠射線要落在哪（地板、桌面……），回傳 null 表示沒指到。
export class MouseHand {
  constructor(camera, getPoint) {
    this.camera = camera;
    this.getPoint = getPoint;
    this.state = createHandState();
    this.state.handedness = 'right';
    this.state.source = 'mouse';
    this.pointer = new THREE.Vector2();
    this.inside = false;
    this.down = false;
    this.raycaster = new THREE.Raycaster();
    const move = (event) => {
      this.pointer.set((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
      this.inside = true;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', (event) => {
      if (event.target.closest?.('button')) return; // 按到按鈕不算
      move(event);
      this.down = true;
    });
    window.addEventListener('pointerup', () => (this.down = false));
    window.addEventListener('pointercancel', () => (this.down = false));
    document.addEventListener('pointerleave', () => (this.inside = false));
  }

  update(dt) {
    const state = this.state;
    let point = null;
    if (this.inside) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      point = this.getPoint(this.raycaster, _a);
    }
    if (!point) return deactivate(state);
    state.active = true;
    state.palm.copy(point);
    state.wrist.copy(point);
    for (const finger of FINGERS) state.tips[finger].copy(point);
    state.pinchPoint.copy(point);
    finishHand(state, dt, this.down, null);
  }
}
