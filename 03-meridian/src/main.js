// 作品三：天人合壹
// 你站在十二時辰盤的中央。原地轉身，面向哪一格就是哪個時辰：
// 太陽、月亮跟著升起落下，天色從黑夜變白天；前方的「鏡中人」永遠站在你面前照著你動。
// 你站的地方是灕江江心的一座圓形石台，四周是山水。
// 你和鏡中人身上只會亮起「當值」的那條經絡，用食指遠遠指著鏡中人身上的穴道，會跳出穴名。
//
// 檔案分工：
//   data.js      時辰、經絡、五行的資料
//   acupoints.js 每條經絡上的穴道
//   body.js      從「頭和手」推算出整個身體
//   figure.js    把身體、經絡、穴道畫出來
//   lijiang.js   周圍的山水：灕江的山、江面倒影、霧、天空、日月、十二時辰的光線
//                （舊的單純天空還留在 sky.js，想換回去把下面的 Lijiang 改回 Sky 就好）
//   dial.js      地上的時辰盤、前方的文字牌、穴名牌
//   main.js      （這個檔）把大家接起來：面向怎麼變成時間、怎麼指穴道、頭盔和桌面預覽
import * as THREE from 'three';
import { HandTracker } from '../../shared/hands.js';
import { setupXR } from '../../shared/xr.js';
import { SHICHEN, ELEMENTS, dutyIndex, centerHour, hourAngle, angleToDirection } from './data.js';
import { BodySolver, JOINT_NAMES, fakeHandJoints } from './body.js';
import { Figure, getRingTexture } from './figure.js';
import { Lijiang } from './lijiang.js';
import { Ambience } from './ambience.js';
import { Dial, Label, PointLabel, loadFont, fontArrived } from './dial.js';
import { ACUPOINTS } from './acupoints.js';

// ───────── 設定：想改什麼先改這裡 ─────────
const CONFIG = {
  mirrorDistance: 1.2, //   鏡子離圓心多遠（公尺）。鏡中人會站在兩倍遠的地方
  dialRadius: 2.2, //       時辰盤半徑（公尺）
  turnSmooth: 3, //         轉身時，時間跟上你的速度（越大越跟手，越小越平穩）
  pointMinReach: 0.25, //   指尖要伸離頭多遠（水平，公尺）才算「在指東西」。手垂著不算
  pointAngle: 5, //         準星離穴道多近才算指到（度）。調大比較好指，但也比較容易指到隔壁
  pointHold: 0.6, //        指著同一個穴道停幾秒才算「點」下去、打開說明牌
  pointSteady: 10, //       準星跟手的速度（越小越穩、越不抖，但會慢半拍）
  pointSticky: 0.7, //      已經指到一個穴道後，要偏過去隔壁多少度才會換（防止在兩個之間跳來跳去）
  minStandEye: 1.45, //     身高校正的下限（眼睛高度，公尺）。坐著玩也會被當成正常身高的人
  desktopTurnSpeed: 1.2, // 桌面預覽：按著方向鍵時每秒轉多少（弧度）
  musicFile: './assets/music.mp3', // 背景音樂檔（放在 03-meridian/assets/ 裡）。沒有這個檔就安靜無聲
  musicVolume: 0.5, //      音樂音量（0–1）
  ambienceVolume: 0.6, //   環境音（水聲、風聲、鳥叫、雨聲）的音量（0–1）。0 ＝關掉。各種聲音的比例在 ambience.js 最上面
  // 煙雨：每位觀眾進來後，過 rainFirst 秒下第一場雨，每場下 rainLasts 秒，之後每隔 rainEvery 秒再下一場
  rainFirst: 75, //         第一場雨在第幾秒。設成 0 ＝永遠不下雨
  rainLasts: 50, //         一場雨下多久（秒）
  rainEvery: 200, //        兩場雨的開頭隔多久（秒）。要比 rainLasts 大，不然會變成一直下
  rainFade: 7, //           雨從沒有到下滿（或從下滿到停）要幾秒
};

await loadFont(); // 先把楷體載好，等一下畫時辰盤和文字牌才會用到它

// ───────── 場景、相機、畫面 ─────────
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.1, 20000); // 看得到 20 公里外的山

// 周圍的山水。頭盔的晶片是手機等級，所以在頭盔的瀏覽器裡自動用輕量版（網址加 ?lite 也可以在電腦上看輕量版）
const lite = /OculusBrowser/.test(navigator.userAgent) || new URLSearchParams(location.search).has('lite');
const sky = new Lijiang(scene, { lite });
const dial = new Dial(scene, CONFIG.dialRadius);
const label = new Label(scene); //           時辰文字牌（在鏡中人上方）
const pointLabel = new PointLabel(scene); // 穴道說明牌（點開穴道時才出現）
// 網路慢的時候，楷體可能比畫面晚到：到了之後把時辰盤和兩塊文字牌重畫一次
fontArrived.then(
  () => {
    dial.draw();
    label.index = -1; //     讓時辰牌以為內容變了，下一格就會重畫
    pointLabel.text = ''; // 穴道牌也是
  },
  () => {}, // 字型載不到：維持系統的字
);

// 天氣。rain：0 沒下雨 → 1 下雨；clock：這位觀眾進來幾秒了；forced：null ＝照時間表，0 或 1 ＝強制不下／下
// 網址加 ?rain ＝一直下雨，?rain=0 ＝永遠不下；桌面預覽按 R 可以切換
const weather = { rain: 0, clock: 0, forced: null };
const rainParam = new URLSearchParams(location.search).get('rain');
if (rainParam !== null) weather.forced = rainParam === '0' ? 0 : 1;
const ambience = new Ambience({ volume: CONFIG.ambienceVolume });

// ───────── 人 ─────────
const body = new BodySolver({ minStandEye: CONFIG.minStandEye });
const figure = new Figure({ mirror: true, pings: true }); // 鏡中人（身上還沒看過的穴道會冒漣漪）
scene.add(figure.group);
// 你自己：桌面預覽時畫出淡淡的整個人；戴上頭盔後只留經絡和手（身體是你真的身體，不用畫）
const selfFigure = new Figure({ brightness: 0.55, acupointScale: 0.55 });
scene.add(selfFigure.group);
const tracker = new HandTracker(renderer, scene);

// ───────── 世界的狀態 ─────────
const state = {
  yaw: 0, //         你面向哪裡（弧度，已經平滑過）：0 ＝正前方 -z，正的往右手邊轉
  hours: 12, //      世界時間（0–24），由面向決定：面向 -z 是正午
  duty: 6, //        當值的是第幾個時辰（0 ＝子）
  pointed: null, //  正指著的穴道 { name, where, side, meridian }，沒有就是 null
  opened: null, //   已經點開、說明牌正顯示著的穴道 { name, side }，沒有就是 null
};
const facing = { started: false, target: 0 }; // target ＝頭這一格實際朝向的角度（還沒平滑）
const hold = { name: null, side: 0, time: 0 }; // 正指著哪個穴道、已經停了幾秒
const visited = new Set(); //                    點開看過的穴名（引導用：看過的就不再冒漣漪）
const guide = { progress: 0, visited }; //       交給鏡中人畫引導效果用
const statusLabel = document.getElementById('status');

const wrap24 = (h) => ((h % 24) + 24) % 24;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t) => t * t * (3 - 2 * t);

// ───────── 面向 → 時間 ─────────
const _headForward = new THREE.Vector3();
function updateFacing(dt, head) {
  _headForward.set(0, 0, -1).applyQuaternion(head.quaternion);
  // 頭幾乎朝正上或正下看時，水平方向不可靠，就沿用上一格的
  if (Math.hypot(_headForward.x, _headForward.z) > 0.3) facing.target = Math.atan2(_headForward.x, -_headForward.z);
  if (!facing.started) {
    state.yaw = facing.target;
    facing.started = true;
  }
  // 慢慢追上頭的朝向（走比較近的那一邊），時間才不會隨著頭的小晃動抖來抖去
  state.yaw = wrapAngle(state.yaw + wrapAngle(facing.target - state.yaw) * Math.min(1, CONFIG.turnSmooth * dt));

  // 轉一圈＝一天 24 小時；面向正前方（-z）是正午 12 點
  state.hours = wrap24(12 + (state.yaw / (Math.PI * 2)) * 24);
  // 當值的時辰：要明確轉進下一格才換（超過格線一點點），站在格線上才不會兩邊跳
  const fromCenter = wrap24(state.hours - centerHour(state.duty) + 12) - 12;
  if (Math.abs(fromCenter) > 1.08) state.duty = dutyIndex(state.hours);
}

// ───────── 指穴道 ─────────
// 頭盔裡：從眼睛穿過食指指尖畫一條線，看它最靠近鏡中人身上的哪個穴道
// 桌面預覽：滑鼠游標就是那條線
const raycaster = new THREE.Raycaster();
const mouse = { ndc: new THREE.Vector2(), inside: false, dragging: false, lastX: 0 };
const _rayDirection = new THREE.Vector3();
const _toPoint = new THREE.Vector3();
const _origin = new THREE.Vector3();

// 準星：一個小圈，顯示「系統認為你現在指在鏡中人身上的哪裡」。看著它對準穴道就好
const aim = { active: false, direction: new THREE.Vector3(), hand: -1 };
const aimCursor = new THREE.Sprite(
  new THREE.SpriteMaterial({ map: getRingTexture(), color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }),
);
aimCursor.renderOrder = 6;
aimCursor.visible = false;
scene.add(aimCursor);

function detectPointing(dt, pose, useHands) {
  // 1. 這一格的瞄準線：從哪裡（origin）往哪個方向
  let found = false;
  let hand = -1; //     用來指的是 pose.hands 裡的第幾隻手
  let handSide = -1; // 那隻手是左手 (0) 還是右手 (1)
  if (useHands) {
    // 頭盔：眼睛 → 食指指尖。兩隻手都舉著時，用伸得比較遠的那隻
    const eye = pose.head.position;
    let farthest = CONFIG.pointMinReach; // 指尖伸離頭不夠遠（手垂著）就不算在指
    pose.hands.forEach((h, i) => {
      if (!h?.active || !h.indexTip) return;
      const reach = Math.hypot(h.indexTip.x - eye.x, h.indexTip.z - eye.z);
      if (reach < farthest) return;
      farthest = reach;
      hand = i;
      handSide = h.handedness === 'left' ? 0 : h.handedness === 'right' ? 1 : -1;
      _origin.copy(eye);
      _rayDirection.subVectors(h.indexTip, eye).normalize();
      found = true;
    });
  } else if (mouse.inside && !mouse.dragging) {
    // 桌面預覽：相機 → 滑鼠游標
    raycaster.setFromCamera(mouse.ndc, camera);
    _origin.copy(raycaster.ray.origin);
    _rayDirection.copy(raycaster.ray.direction);
    found = true;
  }

  // 2. 把方向平滑一下，準星才不會跟著手抖（剛舉起手或換手時直接對過去）
  if (found && aim.active && aim.hand === hand) {
    aim.direction.lerp(_rayDirection, 1 - Math.exp(-CONFIG.pointSteady * dt)).normalize();
  } else if (found) {
    aim.direction.copy(_rayDirection);
  }
  aim.active = found;
  aim.hand = hand;

  // 3. 準星畫在鏡中人站的那個平面上
  const [fx, fz] = angleToDirection(state.yaw);
  const hip = figure.world.hip;
  const toward = aim.direction.x * fx + aim.direction.z * fz; // 瞄準線有多朝向鏡中人
  aimCursor.visible = false;
  if (found && toward > 0.2) {
    const distance = ((hip.x - _origin.x) * fx + (hip.z - _origin.z) * fz) / toward;
    aimCursor.position.copy(_origin).addScaledVector(aim.direction, distance);
    // 指得離鏡中人太遠（超過 1.2 公尺）就不顯示，免得一個圈在天上飄
    aimCursor.visible = Math.hypot(aimCursor.position.x - hip.x, aimCursor.position.z - hip.z) < 1.2;
    aimCursor.scale.setScalar(distance * 0.022);
  }

  // 4. 準星最靠近哪個穴道（夾角要小於 pointAngle 才算）
  let best = -1;
  let bestAngle = THREE.MathUtils.degToRad(CONFIG.pointAngle);
  let currentAngle = Infinity; // 上一格指到的那個，這一格離準星多遠
  let current = -1;
  if (found) {
    // 你用來指的那隻手，在鏡中人身上也有一隻對應的手臂，而且它永遠擋在準星附近。
    // 那隻手臂上的穴道先不算（想看它們，換另一隻手來指就好）
    for (let i = 0; i < figure.acupointCount; i++) {
      const acupoint = figure.acupoints[i];
      if (!acupoint.visible) continue;
      if (acupoint.onArm && acupoint.side === handSide) continue;
      const angle = _toPoint.subVectors(acupoint.world, _origin).angleTo(aim.direction);
      if (angle < bestAngle) [best, bestAngle] = [i, angle];
      if (state.pointed && acupoint.name === state.pointed.name && acupoint.side === state.pointed.side) {
        [current, currentAngle] = [i, angle];
      }
    }
    // 黏住原本那個：除非明顯偏到隔壁去了，才換
    const sticky = THREE.MathUtils.degToRad(CONFIG.pointSticky);
    if (current >= 0 && currentAngle < THREE.MathUtils.degToRad(CONFIG.pointAngle) && currentAngle < bestAngle + sticky) best = current;
  }

  if (best >= 0) {
    const { name, where, side, meridian } = figure.acupoints[best];
    state.pointed = { name, where, side, meridian };
    // 5. 指著同一個穴道停夠久＝「點」下去：打開它的說明牌（牌子會一直留著，手放下來也能慢慢看）
    if (hold.name === name && hold.side === side) hold.time += dt;
    else Object.assign(hold, { name, side, time: 0 });
    if (hold.time >= CONFIG.pointHold) {
      state.opened = { name, side };
      visited.add(name);
    }
    const isOpened = state.opened?.name === name && state.opened.side === side;
    guide.progress = isOpened ? 1 : hold.time / CONFIG.pointHold;
  } else {
    state.pointed = null;
    hold.name = null;
    hold.time = 0;
  }
}

// 時辰牌最下面那行引導文字：這個時辰還有幾個穴道沒看
function guideText() {
  const names = ACUPOINTS[SHICHEN[state.duty].key].map((item) => item.name);
  const left = names.filter((name) => !visited.has(name)).length;
  if (left === names.length) return '伸出食指，指著發光的穴道停一下';
  if (left > 0) return `還有 ${left} 個穴道，再指指看`;
  return '這個時辰看完了，轉身去下一個時辰';
}

// 把說明牌擺在點開的那個穴道旁邊（鏡中人的外側，才不會擋住身體），正面朝著看的人
const _labelPosition = new THREE.Vector3();
function placePointLabel(viewer) {
  let target = null;
  for (let i = 0; i < figure.acupointCount && state.opened; i++) {
    const acupoint = figure.acupoints[i];
    if (acupoint.name === state.opened.name && acupoint.side === state.opened.side) target = acupoint;
  }
  if (!target) {
    state.opened = null; // 時辰換了，這個穴道已經不在畫面上
    pointLabel.hide();
    return;
  }
  const [fx, fz] = angleToDirection(state.yaw);
  // 你的右手邊是 (-fz, fx)。穴道在鏡中人身體的哪一側，牌子就往那一側擺
  const offset = (target.world.x - figure.world.hip.x) * -fz + (target.world.z - figure.world.hip.z) * fx;
  const sideways = offset >= 0 ? 0.72 : -0.72;
  // 牌子比較高，腳上的穴道要把牌子往上提，才不會插進地裡
  _labelPosition.set(target.world.x - fz * sideways, Math.max(0.5, target.world.y + 0.06), target.world.z + fx * sideways);
  pointLabel.show(target.info, ELEMENTS[SHICHEN[target.meridian].element].color);
  pointLabel.place(_labelPosition, viewer);
}

// ───────── 每一格：推進世界 ─────────
// pose ＝這一格「你」的姿勢：{ head: { position, quaternion }, hands: [...] }
// useHands ＝用手指來指穴道（頭盔、測試）；false ＝用滑鼠（桌面預覽）
function update(dt, pose, useHands) {
  updateFacing(dt, pose.head);

  // 地：時辰盤固定不動，指針指向你面對的方向；文字牌跟著移到你正前方
  dial.set(state.duty);
  dial.setHours(state.hours);
  label.set(state.duty, guideText());
  label.place(state.yaw, 2 * CONFIG.mirrorDistance + 0.3, 2.3);
  if (statusLabel && statusLabel.textContent !== label.text) statusLabel.textContent = label.text;

  // 人：鏡子永遠擺在你面向的那一邊，所以鏡中人永遠在你正前方
  const [fx, fz] = angleToDirection(state.yaw);
  figure.setMirror(fx, fz, CONFIG.mirrorDistance);
  body.update(dt, pose);
  figure.update(body, state.duty, worldTime, state.pointed, guide);
  selfFigure.update(body, state.duty, worldTime, state.pointed);

  // 指穴道（用剛算好的穴道位置）
  detectPointing(dt, pose, useHands);
  if (!renderer.xr.isPresenting) placeDesktopCamera();
  placePointLabel(renderer.xr.isPresenting ? pose.head.position : camera.position);

  // 天（含天氣：時間到了就下一場雨）
  weather.clock += dt;
  const sinceFirst = weather.clock - CONFIG.rainFirst;
  const raining = CONFIG.rainFirst > 0 && sinceFirst >= 0 && sinceFirst % CONFIG.rainEvery < CONFIG.rainLasts;
  const wanted = weather.forced ?? (raining ? 1 : 0);
  weather.rain = THREE.MathUtils.clamp(weather.rain + Math.sign(wanted - weather.rain) * (dt / CONFIG.rainFade), 0, 1);
  sky.update(state.hours, dt, weather.rain);
  ambience.update({ day: 1 - sky.night, rain: weather.rain, hours: state.hours }, dt);
  // 白天背景很亮：把鏡中人和你自己的身體墊上一層墨色，經絡的光才看得清楚
  figure.setDaylight(1 - sky.night);
  selfFigure.setDaylight(1 - sky.night);
  worldTime += dt;
}
let worldTime = 0;

// 桌面預覽的相機：跟在「你」的右後方，看得到自己、鏡中人和上方的太陽或月亮
function placeDesktopCamera() {
  const [fx, fz] = angleToDirection(state.yaw);
  camera.position.set(-fx * 2.7 - fz * 0.9, 1.55, -fz * 2.7 + fx * 0.9);
  camera.lookAt(fx * 4, 2.3, fz * 4);
}
placeDesktopCamera();

// ───────── 姿勢從哪來？① 頭盔 ─────────
const xrPose = {
  head: { position: new THREE.Vector3(0, 1.6, 0), quaternion: new THREE.Quaternion() },
  hands: [makePoseHand(), makePoseHand()],
};
function makePoseHand() {
  return {
    active: false,
    handedness: null,
    wrist: new THREE.Vector3(),
    palm: new THREE.Vector3(),
    indexTip: new THREE.Vector3(), // 食指指尖（用來指穴道；只有手把時就是手把的位置）
    joints: null,
    _joints: new Float32Array(75),
  };
}
const _jointPosition = new THREE.Vector3();

function readXRPose(frame) {
  // 頭：直接問頭盔這一格的位置（比讀相機準，相機要等畫完才更新）
  const viewer = frame?.getViewerPose(renderer.xr.getReferenceSpace());
  if (viewer) {
    const { position, orientation } = viewer.transform;
    xrPose.head.position.set(position.x, position.y, position.z);
    xrPose.head.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
  }
  // 手
  tracker.hands.forEach((hand, i) => {
    const target = xrPose.hands[i];
    target.active = hand.active;
    if (!hand.active) return;
    target.handedness = hand.handedness;
    target.wrist.copy(hand.wrist);
    target.palm.copy(hand.palm);
    target.indexTip.copy(hand.tips.index);
    target.joints = null;
    if (hand.hasJoints) {
      // 把 25 個關節的位置抄成一排數字
      const joints = tracker.sources[i].hand.joints;
      let complete = true;
      for (let j = 0; j < 25; j++) {
        const joint = joints[JOINT_NAMES[j]];
        if (!joint) {
          complete = false;
          break;
        }
        joint.getWorldPosition(_jointPosition);
        target._joints[j * 3] = _jointPosition.x;
        target._joints[j * 3 + 1] = _jointPosition.y;
        target._joints[j * 3 + 2] = _jointPosition.z;
      }
      if (complete) target.joints = target._joints;
    }
  });
  return xrPose;
}

// ───────── 姿勢從哪來？② 桌面預覽的「假的你」 ─────────
// 站在圓心附近，右手舉著揮、左手垂著、每隔一陣子蹲一下，讓鏡中人有東西可以學。
// 面向由你控制：鍵盤 ←／→（或 A／D），或按住滑鼠左右拖
const desk = { angle: 0, turn: 0 }; // angle ＝假的你面向哪裡（跟 state.yaw 同一種角度）；turn ＝鍵盤正在往哪邊轉（-1、0、1）
const fake = {
  head: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
  hands: [makePoseHand(), makePoseHand()],
};
fake.hands[0].handedness = 'left';
fake.hands[1].handedness = 'right';
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _right = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _fingerDir = new THREE.Vector3();
const _thumbDir = new THREE.Vector3();
let fakeTime = 0;

function fakePose(t) {
  const cycle = t % 14;
  const squat = smooth(THREE.MathUtils.clamp(Math.min(cycle - 9, 12.5 - cycle) / 0.8, 0, 1)); // 第 9–12.5 秒蹲下
  const [fx, fz] = angleToDirection(desk.angle);
  _forward.set(fx, 0, fz);
  _right.set(-fz, 0, fx);
  fake.head.position.set(0, 1.6 - 0.45 * squat, 0).addScaledVector(_right, Math.sin(t * 0.5) * 0.08);
  fake.head.quaternion.setFromEuler(_euler.set(-0.08, -desk.angle, 0)); // three.js 的 yaw 是往左為正，所以要加負號

  // 右手：舉在肩膀旁邊揮，掌心朝前、手指朝上
  const right = fake.hands[1];
  right.active = true;
  right.wrist
    .copy(fake.head.position)
    .addScaledVector(_right, 0.3 + Math.sin(t * 3) * 0.05)
    .addScaledVector(_forward, 0.2);
  right.wrist.y += -0.2 + Math.sin(t * 3) * 0.04;
  _fingerDir.copy(_right).multiplyScalar(Math.sin(t * 3) * 0.3).setY(1).normalize();
  _thumbDir.copy(_right).negate();
  right.joints = fakeHandJoints(right._joints, right.wrist, _fingerDir, _thumbDir);
  right.palm.copy(right.wrist).addScaledVector(_fingerDir, 0.06);

  // 左手：垂在身體旁邊，手指朝下
  const left = fake.hands[0];
  left.active = true;
  left.wrist.copy(fake.head.position).addScaledVector(_right, -0.25).addScaledVector(_forward, 0.06 + Math.sin(t * 1.0) * 0.04);
  left.wrist.y -= 0.76;
  _fingerDir.set(0, -1, 0);
  left.joints = fakeHandJoints(left._joints, left.wrist, _fingerDir, _forward);
  left.palm.copy(left.wrist).addScaledVector(_fingerDir, 0.06);
  return fake;
}

// ───────── 姿勢從哪來？③ 測試：直接指定 ─────────
// 寫法：{ head: { position: [x, y, z], yaw: 0, pitch: 0 },
//         hands: [{ handedness: 'right', position: [x, y, z], tip: [x, y, z] }] }
//   yaw   ＝頭往左轉多少（弧度，three.js 的慣例）。所以「面向右邊 90 度」要寫 yaw: -Math.PI / 2
//   tip   ＝食指指尖在哪（有給才會用這隻手去指穴道）
const manualPose = {
  head: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
  hands: [],
};
function makePose(spec) {
  manualPose.head.position.fromArray(spec.head.position);
  manualPose.head.quaternion.setFromEuler(_euler.set(spec.head.pitch ?? 0, spec.head.yaw ?? 0, 0));
  manualPose.hands = (spec.hands ?? []).map((h) => {
    const position = new THREE.Vector3().fromArray(h.position);
    const indexTip = h.tip ? new THREE.Vector3().fromArray(h.tip) : null;
    return { active: true, handedness: h.handedness, wrist: position, palm: position, indexTip, joints: null };
  });
  return manualPose;
}

// ───────── 主迴圈 ─────────
const timer = new THREE.Timer();
let manual = false; // 測試用 step() 推進時，主迴圈就只負責畫、不再自己推進

renderer.setAnimationLoop((timestamp, frame) => {
  timer.update(timestamp);
  const dt = Math.min(timer.getDelta(), 0.05);
  if (renderer.xr.isPresenting) {
    tracker.update(dt);
    update(dt, readXRPose(frame), true);
  } else if (!manual) {
    fakeTime += dt;
    desk.angle = wrapAngle(desk.angle + desk.turn * CONFIG.desktopTurnSpeed * dt);
    update(dt, fakePose(fakeTime), false);
  }
  sky.prepare(renderer, scene, camera); // 先畫好江面的倒影
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return; // 戴著頭盔時畫面大小由頭盔決定
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ───────── 桌面預覽的操作：鍵盤或拖滑鼠轉身，滑鼠游標指穴道 ─────────
const TURN_KEYS = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1 };
window.addEventListener('keydown', (event) => {
  if (event.key in TURN_KEYS) desk.turn = TURN_KEYS[event.key];
  if (event.key === 'r' || event.key === 'R') weather.forced = weather.rain > 0.5 ? 0 : 1; // R：下雨／放晴
});
window.addEventListener('keyup', (event) => {
  if (TURN_KEYS[event.key] === desk.turn) desk.turn = 0;
});
renderer.domElement.addEventListener('pointerdown', (event) => {
  mouse.dragging = true;
  mouse.lastX = event.clientX;
});
window.addEventListener('pointerup', () => {
  mouse.dragging = false;
});
renderer.domElement.addEventListener('pointermove', (event) => {
  mouse.inside = true;
  mouse.ndc.set((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
  if (mouse.dragging) {
    // 往右拖＝往右轉身
    desk.angle = wrapAngle(desk.angle + (event.clientX - mouse.lastX) * 0.006);
    mouse.lastX = event.clientX;
  }
});
renderer.domElement.addEventListener('pointerleave', () => {
  mouse.inside = false;
});

// ───────── 進入頭盔模式（全虛擬） ─────────
const xr = setupXR({
  renderer,
  prefer: 'immersive-vr',
  button: document.getElementById('enter'),
  hint: document.getElementById('hint'),
  readyText: '按下按鈕走進去。原地轉身換時辰、看日月升落；用食指指著鏡中人身上發光的穴道停一下，看它對你有什麼用',
});
renderer.xr.addEventListener('sessionstart', () => {
  // 戴上頭盔後你就是你：身體不用畫，只在你身上畫經絡；太靠近眼睛的光點不畫
  selfFigure.setBodyVisible(false);
  selfFigure.brightness = 1;
  selfFigure.nearCull = 0.3;
  body.reset(); //            重新量身高
  facing.started = false; // 重新對準面向
});
renderer.xr.addEventListener('sessionend', () => {
  selfFigure.setBodyVisible(true);
  selfFigure.brightness = 0.55;
  selfFigure.nearCull = 0;
  body.reset();
  facing.started = false;
});

// ───────── 拍宣傳照模式 ─────────
// 網址後面加 ?poster=7.3 ＝直接轉到早上 7.3 點的方位，並把網頁上的標題、按鈕、說明文字藏起來，方便截圖做展板和海報
const poster = new URLSearchParams(location.search).get('poster');
if (poster !== null) {
  desk.angle = hourAngle(Number(poster));
  document.body.classList.add('poster');
}

// ───────── 背景音樂 ─────────
// 把音樂檔放在 03-meridian/assets/music.mp3 就會自動循環播放；沒有這個檔就安靜無聲，不會壞。
// 瀏覽器規定「使用者按過一下」之後才能出聲，所以是在按下進入按鈕（或桌面預覽第一次點畫面、按鍵）時才開始播；
// 離開頭盔模式就暫停，下一位觀眾進來再接著播
const music = new Audio(CONFIG.musicFile);
music.loop = true;
music.volume = CONFIG.musicVolume;
// 音樂和環境音（水聲、風聲那些，見 ambience.js）一起開始、一起暫停
const startMusic = () => {
  music.play().catch(() => {}); // 沒有檔案、或還不能出聲，就算了
  if (CONFIG.ambienceVolume > 0) ambience.start();
};
window.addEventListener('pointerdown', startMusic, { once: true });
window.addEventListener('keydown', startMusic, { once: true });
renderer.xr.addEventListener('sessionstart', () => {
  startMusic();
  weather.clock = 0; // 每位觀眾進來都從頭算，第一場雨才會在同一個時間點來
  weather.rain = 0;
});
renderer.xr.addEventListener('sessionend', () => {
  music.pause();
  ambience.stop();
});

// ───────── 除錯與測試 ─────────
// 在瀏覽器 console 打 __app 可以看內部狀態。
// __app.step(dt, pose) ＝不等畫面更新，直接用指定的姿勢把世界推進 dt 秒（pose 省略就用「假的你」）
window.__app = {
  CONFIG,
  aimCursor,
  SHICHEN,
  state,
  desk,
  body,
  figure: figure.world, //  鏡中人各部位的世界座標：head、headCenter、hip、hands[左,右]、feet、knees
  self: selfFigure.world,
  figureObject: figure, //  完整的 Figure 物件（lit 亮著的經絡、acupoints 穴道清單）
  selfObject: selfFigure,
  weather, //               天氣：weather.rain（0–1）、weather.forced（null 照時間表／0 不下／1 下）
  ambience, //              環境音
  sky, //                   周圍的山水：sky.night（0 白天 → 1 深夜）、sky.sunElevation、sky.moonElevation、sky.lite
  label,
  pointLabel,
  visited, //               點開看過的穴名
  music, //                 背景音樂（music.paused、music.currentTime）
  renderer,
  scene,
  camera,
  xr,
  step(dt, poseSpec) {
    manual = true;
    if (poseSpec) update(dt, makePose(poseSpec), true);
    else update(dt, fakePose((fakeTime += dt)), false);
  },
  resume() {
    manual = false;
  },
  resetBody() {
    body.reset();
    facing.started = false;
  },
  render() {
    sky.prepare(renderer, scene, camera);
    renderer.render(scene, camera);
  },
};
