// 人形：把 body.js 算出來的身體畫出來——半透明的星光身體，加上身上「當值」的那條經絡和它的穴道。
//   Figure  ＝一個完整的人（鏡中人用它；「你自己」也用它：桌面預覽畫整個人，頭盔裡只畫經絡）
//   HandViz ＝一隻手的關節點和指骨線（鏡中人的手、你在頭盔裡看到的自己的手，都用它）
import * as THREE from 'three';
import { SHICHEN, ELEMENTS, PATHS, FINGER_MERIDIANS } from './data.js';
import { ACUPOINTS } from './acupoints.js';
import { FINGER_CHAINS, TIP_INDEX } from './body.js';

// ───────── 外觀：想改亮度、粗細改這裡 ─────────
const LOOK = {
  bodyColor: 0x7d8cff, //   身體的顏色
  bodyOpacity: 0.13, //     身體有多透明（越小越透）
  dimBrightness: 0.3, //    手指關節點平常有多暗（0–1）。當值經絡經過的那根手指會全亮
  pointSize: 0.022, //      經絡線上每個轉折點的大小（公尺）
  glowSize: 0.07, //        轉折點外面那圈光暈的大小
  trailSize: 0.03, //       轉折點之間補上的小光點大小（補了才像一條連續的線）
  trailSpacing: 0.035, //   每隔多遠補一顆小光點（公尺）
  acupointSize: 0.06, //    穴道（可以指的點）的大小
  pickedSize: 0.17, //      被指到的穴道外面那個圈有多大
  flowSpeed: 0.6, //        光沿著經絡流動的速度（每秒跑幾趟）
  inkColor: 0x10161d, //    白天的「墨色身體」的顏色（背景很亮時，底下多畫一層深色人形，經絡的光才看得清楚）
  inkOpacity: 0.8, //       墨色身體在大白天有多不透明（0–1）
};
const ACUPOINT_MAX = 2 * Math.max(...Object.values(ACUPOINTS).map((list) => list.length)); // 左右兩側都有
const TRAIL_MAX = 900;

const MERIDIAN_COLORS = SHICHEN.map((entry) => new THREE.Color(ELEMENTS[entry.element].color));
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _off = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _white = new THREE.Color(0xffffff);
// 沒追到手指時，五根指尖大概岔開多少（公尺）
const TIP_SPREAD = { thumb: 0.035, index: 0.018, middle: 0, ring: -0.016, pinky: -0.03 };
// 取出某個部位的座標（成對的部位要看是左邊還是右邊）
const landmark = (p, name, side) => (Array.isArray(p[name]) ? p[name][side] : p[name]);

// 一顆柔和的圓形光點貼圖（穴位點、星星都長這樣）
let dotTexture = null;
export function getDotTexture() {
  if (dotTexture) return dotTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  dotTexture = new THREE.CanvasTexture(canvas);
  return dotTexture;
}

// 穴道的貼圖：中間一顆亮點，外面套一個圈（看得出是「可以指的點」）
let ringTexture = null;
// 錨點是不是在手臂或手上（寫法見 data.js 的 PATHS）
const isArmAnchor = (spec) => spec[0] === 'T' || (spec[0] === 'L' && [spec[1], spec[2]].some((part) => part === 'elbow' || part === 'wrist'));

export function getRingTexture() {
  if (ringTexture) return ringTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 14);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(32, 32, 25, 0, Math.PI * 2);
  ctx.stroke();
  ringTexture = new THREE.CanvasTexture(canvas);
  return ringTexture;
}

const glowMaterial = (size, opacity = 1, map = getDotTexture()) =>
  new THREE.PointsMaterial({
    size,
    map,
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending, // 疊加發光：重疊的地方更亮
  });

// 每根手指當下有多亮：當值的經絡在這根手指上就全亮，其他手指暗暗的
const fingerBrightness = (finger, duty) => (FINGER_MERIDIANS[finger].includes(duty) ? 1 : LOOK.dimBrightness);

// ════════════ 一隻手 ════════════
export class HandViz {
  constructor(parent) {
    this.group = new THREE.Group();
    parent.add(this.group);

    // 25 個關節點
    this.pointPositions = new Float32Array(25 * 3);
    this.pointColors = new Float32Array(25 * 3);
    const pointGeometry = new THREE.BufferGeometry();
    pointGeometry.setAttribute('position', new THREE.BufferAttribute(this.pointPositions, 3));
    pointGeometry.setAttribute('color', new THREE.BufferAttribute(this.pointColors, 3));
    this.points = new THREE.Points(pointGeometry, glowMaterial(0.016));
    this.points.frustumCulled = false;

    // 指骨線：共用同一組座標和顏色，用 index 指定哪兩個點連起來
    const pairs = [];
    for (const chain of Object.values(FINGER_CHAINS)) {
      for (let i = 0; i < chain.length - 1; i++) pairs.push(chain[i], chain[i + 1]);
    }
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', pointGeometry.getAttribute('position'));
    lineGeometry.setAttribute('color', pointGeometry.getAttribute('color'));
    lineGeometry.setIndex(pairs);
    this.lines = new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.lines.frustumCulled = false;
    this.group.add(this.points, this.lines);
    this.group.visible = false;
  }

  // joints：25 個關節的座標（Float32Array 長度 75），沒有就傳 null（整隻手藏起來）
  update(joints, duty, time) {
    this.group.visible = !!joints;
    if (!joints) return;
    this.pointPositions.set(joints);
    for (const [finger, chain] of Object.entries(FINGER_CHAINS)) {
      const color = MERIDIAN_COLORS[FINGER_MERIDIANS[finger][0]];
      const brightness = fingerBrightness(finger, duty);
      const pulse = brightness > 0.9 ? 0.25 * Math.sin(time * 6) : 0; // 亮的手指會微微呼吸
      for (let i = 1; i < chain.length; i++) {
        const k = chain[i] * 3;
        this.pointColors[k] = color.r * (brightness + pulse);
        this.pointColors[k + 1] = color.g * (brightness + pulse);
        this.pointColors[k + 2] = color.b * (brightness + pulse);
      }
    }
    this.pointColors[0] = this.pointColors[1] = 0.25; // 手腕：淡淡的藍白
    this.pointColors[2] = 0.4;
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('color').needsUpdate = true;
  }
}

// ════════════ 一個人 ════════════
export class Figure {
  // mirror：true → 這個人是「鏡中人」，整個人對一面看不見的鏡子做鏡射（鏡子擺哪裡用 setMirror 決定）
  //         false → 不鏡射，畫在原本的位置（用來畫「你自己」）
  // acupointScale：穴道的圈要畫多大（1 ＝正常）。畫「你自己」時調小，因為離眼睛很近，太大會擋住手
  // pings：true → 還沒看過的穴道會冒出一圈一圈的漣漪，引導人去指它（只有鏡中人需要）
  constructor({ mirror = false, brightness = 1, acupointScale = 1, pings = false } = {}) {
    this.group = new THREE.Group();
    this.brightness = brightness;
    this.acupointScale = acupointScale;
    this.showPings = pings;
    this.nearCull = 0; // 離眼睛比這個距離近的經絡點不畫（公尺）。頭盔裡畫「你自己」時用，免得光點糊在眼前
    if (mirror) this.group.matrixAutoUpdate = false; // 鏡射矩陣由 setMirror 直接寫
    this.buildBody();
    this.buildMeridians();
    this.buildAcupoints();
    this.hands = [new HandViz(this.group), new HandViz(this.group)];
    this.lit = []; // 這一格有哪幾條經絡是亮的（測試和除錯用）
    // 測試和除錯用：各部位「畫出來之後」的世界座標
    this.world = {
      head: new THREE.Vector3(),
      headCenter: new THREE.Vector3(),
      hip: new THREE.Vector3(),
      hands: [new THREE.Vector3(), new THREE.Vector3()],
      feet: [new THREE.Vector3(), new THREE.Vector3()],
      knees: [new THREE.Vector3(), new THREE.Vector3()],
    };
  }

  // 擺鏡子：鏡面朝 (nx, nz) 這個水平方向（長度要是 1），離世界原點 distance 公尺。
  // 鏡射＝把每個點沿著鏡面的法線方向翻到鏡子另一邊：p' = p − 2(p·n)n + 2·distance·n
  setMirror(nx, nz, distance) {
    this.group.matrix.set(
      1 - 2 * nx * nx, 0, -2 * nx * nz, 2 * distance * nx,
      0, 1, 0, 0,
      -2 * nx * nz, 0, 1 - 2 * nz * nz, 2 * distance * nz,
      0, 0, 0, 1,
    );
    this.group.matrixWorldNeedsUpdate = true;
  }

  // 要不要畫半透明的身體（頭盔裡畫「你自己」時關掉，只留經絡）
  setBodyVisible(visible) {
    for (const mesh of [this.head, this.torso, this.limbs, this.joints]) mesh.visible = visible;
  }

  // ── 身體：頭、軀幹是球，四肢是圓柱，關節是小球 ──
  buildBody() {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(LOOK.bodyColor).multiplyScalar(this.brightness),
      transparent: true,
      opacity: LOOK.bodyOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sphere = new THREE.SphereGeometry(1, 20, 14);
    this.head = new THREE.Mesh(sphere, material);
    this.torso = new THREE.Mesh(sphere, material);
    this.head.matrixAutoUpdate = this.torso.matrixAutoUpdate = false;
    // 四肢 11 段：上臂×2、前臂×2、大腿×2、小腿×2、腳掌×2、脖子
    this.limbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), material, 11);
    // 關節 12 顆：肩、肘、腕、髖、膝、踝 各兩顆
    this.joints = new THREE.InstancedMesh(sphere, material, 12);
    for (const mesh of [this.head, this.torso, this.limbs, this.joints]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    // 墨色身體：跟上面的身體一模一樣的形狀，掛在它們底下一起動，只是深色、先畫。晚上完全透明
    this.inkMaterial = new THREE.MeshBasicMaterial({ color: LOOK.inkColor, transparent: true, opacity: 0, depthWrite: false });
    const inkLimbs = new THREE.InstancedMesh(this.limbs.geometry, this.inkMaterial, 11);
    inkLimbs.instanceMatrix = this.limbs.instanceMatrix; // 共用同一份位置資料
    const inkJoints = new THREE.InstancedMesh(sphere, this.inkMaterial, 12);
    inkJoints.instanceMatrix = this.joints.instanceMatrix;
    const pairs = [
      [this.head, new THREE.Mesh(sphere, this.inkMaterial)],
      [this.torso, new THREE.Mesh(sphere, this.inkMaterial)],
      [this.limbs, inkLimbs],
      [this.joints, inkJoints],
    ];
    for (const [parent, ink] of pairs) {
      ink.frustumCulled = false;
      ink.renderOrder = -1; // 比發光的身體和經絡先畫
      parent.add(ink);
    }
  }

  // day：現在有多亮（0 深夜 → 1 大白天）。越亮，墨色身體越明顯
  setDaylight(day) {
    this.inkMaterial.opacity = LOOK.inkOpacity * day;
    this.inkMaterial.visible = day > 0.01;
  }

  // ── 經絡：左右各 12 條，每條是一串發光的點加細線。只有當值（或剛被碰到）的那條會亮 ──
  buildMeridians() {
    this.anchors = []; // 每個錨點：{ spec 怎麼算位置, side 左或右, meridian 第幾條, order 在這條上排第幾, count 這條共幾點 }
    this.meridianStart = [[], []]; // meridianStart[左右][第幾條] ＝這條經絡的第一個錨點排在 anchors 的第幾個
    const linePairs = [];
    for (let side = 0; side < 2; side++) {
      SHICHEN.forEach((entry, meridian) => {
        const path = PATHS[entry.key];
        this.meridianStart[side][meridian] = this.anchors.length;
        path.forEach((spec, order) => {
          if (order > 0) linePairs.push(this.anchors.length - 1, this.anchors.length);
          this.anchors.push({ spec, side, meridian, order, count: path.length });
        });
      });
    }
    const count = this.anchors.length;
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.points = new THREE.Points(geometry, glowMaterial(LOOK.pointSize));

    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', geometry.getAttribute('position'));
    lineGeometry.setAttribute('color', geometry.getAttribute('color'));
    lineGeometry.setIndex(linePairs);
    this.lines = new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }),
    );

    // 光暈：亮著的經絡，每個轉折點再疊一顆比較大的光點，看起來特別亮
    this.glowMax = 96;
    this.glowPositions = new Float32Array(this.glowMax * 3);
    this.glowColors = new Float32Array(this.glowMax * 3);
    const glowGeometry = new THREE.BufferGeometry();
    glowGeometry.setAttribute('position', new THREE.BufferAttribute(this.glowPositions, 3));
    glowGeometry.setAttribute('color', new THREE.BufferAttribute(this.glowColors, 3));
    this.glow = new THREE.Points(glowGeometry, glowMaterial(LOOK.glowSize, 0.9));

    // 光點串：亮著的經絡，轉折點之間每隔一小段補一顆小光點，連成一條看得清楚的線
    this.trailPositions = new Float32Array(TRAIL_MAX * 3);
    this.trailColors = new Float32Array(TRAIL_MAX * 3);
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeometry.setAttribute('color', new THREE.BufferAttribute(this.trailColors, 3));
    this.trail = new THREE.Points(trailGeometry, glowMaterial(LOOK.trailSize));

    for (const object of [this.points, this.lines, this.glow, this.trail]) {
      object.frustumCulled = false;
      this.group.add(object);
    }
  }

  // ── 穴道：當值那條經絡上的重要穴道，畫成帶圈的點；被指到的那一個外面再套一個會呼吸的大圈 ──
  buildAcupoints() {
    this.acupointPositions = new Float32Array(ACUPOINT_MAX * 3);
    this.acupointColors = new Float32Array(ACUPOINT_MAX * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.acupointPositions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.acupointColors, 3));
    this.acupointPoints = new THREE.Points(geometry, glowMaterial(LOOK.acupointSize * this.acupointScale, 1, getRingTexture()));
    this.acupointPoints.frustumCulled = false;
    this.picked = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getRingTexture(), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }),
    );
    this.picked.visible = false;
    this.group.add(this.acupointPoints, this.picked);
    // 引導用的漣漪：每個穴道一個圈，會一直從小變大、變淡
    this.pings = [];
    for (let i = 0; this.showPings && i < ACUPOINT_MAX; i++) {
      const ping = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getRingTexture(), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }),
      );
      ping.visible = false;
      this.group.add(ping);
      this.pings.push(ping);
    }
    // 這一格畫出來的穴道清單（前 acupointCount 個有效）：
    // { name 穴名, where 位置說明, info 在 acupoints.js 裡的那整筆資料, side 左右, meridian 第幾條經絡,
    //   onArm 是不是在手臂或手上, visible 有沒有畫, local 這個人自己的座標, world 畫出來之後的世界座標 }
    this.acupoints = Array.from({ length: ACUPOINT_MAX }, () => ({
      name: '',
      where: '',
      info: null,
      side: 0,
      meridian: 0,
      onArm: false,
      visible: false,
      local: new THREE.Vector3(),
      world: new THREE.Vector3(),
    }));
    this.acupointCount = 0;
  }

  // 算出一個錨點的位置（寫進 out）
  anchorPosition(spec, side, body, out) {
    const p = body.p;
    const s = body.scale;
    const sign = side === 0 ? -1 : 1;
    const type = spec[0];

    if (type === 'T') {
      // 指尖：有追到手指就用真的；沒有就從手腕沿著前臂方向往外推
      const joints = body.handJoints[side];
      if (joints) {
        const k = TIP_INDEX[spec[1]] * 3;
        return out.set(joints[k], joints[k + 1], joints[k + 2]);
      }
      _dir.subVectors(p.wrist[side], p.elbow[side]).normalize();
      const spread = TIP_SPREAD[spec[1]];
      return out
        .copy(p.wrist[side])
        .addScaledVector(_dir, (spec[1] === 'thumb' ? 0.1 : 0.17) * s)
        .addScaledVector(body.forward, spread * s);
    }

    if (type === 'H') {
      // 頭上的點：跟著頭一起轉
      const [o, u, f] = spec[1];
      return out
        .copy(p.headC)
        .addScaledVector(body.headRight, sign * o * s)
        .addScaledVector(body.headUp, u * s)
        .addScaledVector(body.headForward, f * s);
    }

    const offset = type === 'L' ? spec[4] : spec[2];
    _off
      .set(0, offset[1] * s, 0)
      .addScaledVector(body.right, sign * offset[0] * s)
      .addScaledVector(body.forward, offset[2] * s);
    if (type === 'P') return out.copy(landmark(p, spec[1], side)).add(_off);

    // 'L'：兩個部位之間取一點。偏移要「垂直於骨頭」，手腳怎麼擺，點都貼在表面不會滑進骨頭裡
    const a = landmark(p, spec[1], side);
    const b = landmark(p, spec[2], side);
    _dir.subVectors(b, a);
    const length = _off.length();
    if (_dir.lengthSq() > 1e-8 && length > 1e-6) {
      _dir.normalize();
      _off.addScaledVector(_dir, -_off.dot(_dir));
      if (_off.lengthSq() > 1e-8) _off.setLength(length);
    }
    return out.lerpVectors(a, b, spec[3]).add(_off);
  }

  // 一段圓柱：從 a 到 b，半徑 radius
  setLimb(index, a, b, radius) {
    _dir.subVectors(b, a);
    const length = Math.max(_dir.length(), 1e-4);
    _q.setFromUnitVectors(UP, _dir.divideScalar(length));
    _a.addVectors(a, b).multiplyScalar(0.5);
    _m.compose(_a, _q, _s.set(radius, length, radius));
    this.limbs.setMatrixAt(index, _m);
  }

  setJoint(index, position, radius) {
    _m.compose(position, _q.identity(), _s.setScalar(radius));
    this.joints.setMatrixAt(index, _m);
  }

  // body：BodySolver；duty：當值的是第幾條經絡；time：秒
  // picked：正被指著的穴道 { name, side }，沒有就是 null
  // guide：引導用的資訊 { progress 指著它停了多久（0 剛指到 → 1 已經打開）, visited 看過的穴名（Set） }
  update(body, duty, time, picked = null, guide = null) {
    const p = body.p;
    const s = body.scale;

    // ── 身體 ──
    _m.compose(p.headC, body.headQuaternion, _s.set(0.095 * s, 0.115 * s, 0.105 * s));
    this.head.matrix.copy(_m);
    // 軀幹：一顆壓扁的橢圓球，上下對齊「頸根→骨盆」，左右對齊身體的右邊
    _y.subVectors(p.neck, p.hipC);
    const torsoLength = _y.length();
    _y.normalize();
    _x.copy(body.right).addScaledVector(_y, -body.right.dot(_y)).normalize();
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z).scale(_s.set(0.175 * s, torsoLength / 2 + 0.07 * s, 0.105 * s));
    _m.setPosition(_a.addVectors(p.neck, p.hipC).multiplyScalar(0.5));
    this.torso.matrix.copy(_m);
    this.head.matrixWorldNeedsUpdate = this.torso.matrixWorldNeedsUpdate = true;

    for (let i = 0; i < 2; i++) {
      this.setLimb(i, p.shoulder[i], p.elbow[i], 0.04 * s);
      this.setLimb(2 + i, p.elbow[i], p.wrist[i], 0.033 * s);
      this.setLimb(4 + i, p.hipJ[i], p.knee[i], 0.065 * s);
      this.setLimb(6 + i, p.knee[i], p.ankle[i], 0.048 * s);
      this.setLimb(8 + i, p.ankle[i], p.toe[i], 0.03 * s);
      this.setJoint(i, p.shoulder[i], 0.05 * s);
      this.setJoint(2 + i, p.elbow[i], 0.04 * s);
      this.setJoint(4 + i, p.wrist[i], 0.032 * s);
      this.setJoint(6 + i, p.hipJ[i], 0.07 * s);
      this.setJoint(8 + i, p.knee[i], 0.055 * s);
      this.setJoint(10 + i, p.ankle[i], 0.04 * s);
    }
    this.setLimb(10, p.neck, p.headC, 0.045 * s);
    this.limbs.instanceMatrix.needsUpdate = true;
    this.joints.instanceMatrix.needsUpdate = true;

    // ── 經絡：只有當值的那條會亮 ──
    let glowCount = 0;
    let trailCount = 0;
    this.lit.length = 0;
    const flow = (time * LOOK.flowSpeed) % 1; // 0→1 一直循環：光現在流到這條經絡的哪裡
    const cullSq = this.nearCull * this.nearCull;
    const tooNear = (v) => cullSq > 0 && v.distanceToSquared(p.eye) < cullSq;
    for (let i = 0; i < this.anchors.length; i++) {
      const anchor = this.anchors[i];
      this.anchorPosition(anchor.spec, anchor.side, body, _b);
      this.positions[i * 3] = _b.x;
      this.positions[i * 3 + 1] = _b.y;
      this.positions[i * 3 + 2] = _b.z;

      const color = MERIDIAN_COLORS[anchor.meridian];
      const onDuty = anchor.meridian === duty;
      // 一團光沿著經絡從起點流到終點。這個算式給「第幾個錨點」（可以有小數）回傳那裡有多亮
      const waveHead = flow * (anchor.count + 3) - 1.5;
      const brightnessAt = (order) => (0.75 + 0.9 * Math.max(0, 1 - Math.abs(order - waveHead) / 2)) * this.brightness;

      let brightness = 0; // 沒當值：完全不畫
      if (onDuty && !tooNear(_b)) {
        brightness = brightnessAt(anchor.order);
        if (!this.lit.includes(anchor.meridian)) this.lit.push(anchor.meridian);
        if (glowCount < this.glowMax) {
          const g = glowCount * 3;
          const glowBrightness = brightness * 0.55;
          this.glowPositions[g] = _b.x;
          this.glowPositions[g + 1] = _b.y;
          this.glowPositions[g + 2] = _b.z;
          this.glowColors[g] = color.r * glowBrightness;
          this.glowColors[g + 1] = color.g * glowBrightness;
          this.glowColors[g + 2] = color.b * glowBrightness;
          glowCount++;
        }
      }
      this.colors[i * 3] = color.r * brightness;
      this.colors[i * 3 + 1] = color.g * brightness;
      this.colors[i * 3 + 2] = color.b * brightness;

      // 跟上一個錨點之間補上小光點
      if (onDuty && anchor.order > 0) {
        _a.fromArray(this.positions, (i - 1) * 3);
        const steps = Math.ceil(_a.distanceTo(_b) / (LOOK.trailSpacing * s));
        for (let k = 1; k < steps && trailCount < TRAIL_MAX; k++) {
          _x.lerpVectors(_a, _b, k / steps);
          if (tooNear(_x)) continue;
          const trailBrightness = brightnessAt(anchor.order - 1 + k / steps) * 0.8;
          const t = trailCount * 3;
          this.trailPositions[t] = _x.x;
          this.trailPositions[t + 1] = _x.y;
          this.trailPositions[t + 2] = _x.z;
          this.trailColors[t] = color.r * trailBrightness;
          this.trailColors[t + 1] = color.g * trailBrightness;
          this.trailColors[t + 2] = color.b * trailBrightness;
          trailCount++;
        }
      }
    }
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('color').needsUpdate = true;
    this.glow.geometry.setDrawRange(0, glowCount);
    this.glow.visible = glowCount > 0;
    this.glow.geometry.getAttribute('position').needsUpdate = true;
    this.glow.geometry.getAttribute('color').needsUpdate = true;
    this.trail.geometry.setDrawRange(0, trailCount);
    this.trail.visible = trailCount > 0;
    this.trail.geometry.getAttribute('position').needsUpdate = true;
    this.trail.geometry.getAttribute('color').needsUpdate = true;

    // ── 穴道：當值經絡上的每個穴道，位置＝它前後兩個錨點之間按比例取一點 ──
    const list = ACUPOINTS[SHICHEN[duty].key];
    const path = PATHS[SHICHEN[duty].key];
    const pathLength = path.length;
    const dutyColor = MERIDIAN_COLORS[duty];
    let count = 0;
    this.picked.visible = false;
    for (let side = 0; side < 2; side++) {
      const start = this.meridianStart[side][duty];
      for (const item of list) {
        const before = Math.min(Math.floor(item.at), pathLength - 1);
        const after = Math.min(before + 1, pathLength - 1);
        const entry = this.acupoints[count];
        _a.fromArray(this.positions, (start + before) * 3);
        _b.fromArray(this.positions, (start + after) * 3);
        entry.local.lerpVectors(_a, _b, item.at - before);
        entry.world.copy(entry.local).applyMatrix4(this.group.matrix);
        entry.name = item.name;
        entry.where = item.where;
        entry.info = item;
        entry.side = side;
        entry.meridian = duty;
        // 這個穴道是不是長在手臂或手上（前後的錨點有手肘、手腕或指尖）
        entry.onArm = isArmAnchor(path[before]) || (item.at > before && isArmAnchor(path[after]));
        entry.visible = !tooNear(entry.local);
        const isPicked = !!picked && picked.name === item.name && picked.side === side;
        const seen = !!guide && guide.visited.has(item.name);
        // 顏色：經絡的顏色加白，比經絡線更亮一點；被指到的那個全白；還沒看過的會一閃一閃
        const idle = seen ? 0.7 : 0.9 + 0.35 * Math.sin(time * 4);
        const level = entry.visible ? (isPicked ? 1.6 : idle) * this.brightness : 0;
        this.acupointPositions[count * 3] = entry.local.x;
        this.acupointPositions[count * 3 + 1] = entry.local.y;
        this.acupointPositions[count * 3 + 2] = entry.local.z;
        this.acupointColors[count * 3] = (isPicked ? 1 : 0.5 + 0.5 * dutyColor.r) * level;
        this.acupointColors[count * 3 + 1] = (isPicked ? 1 : 0.5 + 0.5 * dutyColor.g) * level;
        this.acupointColors[count * 3 + 2] = (isPicked ? 1 : 0.5 + 0.5 * dutyColor.b) * level;
        if (isPicked && entry.visible) {
          this.picked.visible = true;
          this.picked.position.copy(entry.local);
          // 指著它的時候，圈從大縮到小（像在「按下去」）；縮到底就是打開了，之後輕輕呼吸
          const progress = guide ? guide.progress : 1;
          const squeeze = progress < 1 ? 1.9 - 0.9 * progress : 1 + 0.12 * Math.sin(time * 5);
          this.picked.scale.setScalar(LOOK.pickedSize * this.acupointScale * s * squeeze);
          this.picked.material.color.copy(dutyColor).lerp(_white, 0.5);
        }
        // 漣漪：還沒看過、現在也沒被指著的穴道才有
        const ping = this.pings[count];
        if (ping) {
          ping.visible = entry.visible && !seen && !isPicked;
          const phase = (time * 0.7 + count * 0.37) % 1; // 0 → 1 一直循環，每個穴道錯開一點
          ping.position.copy(entry.local);
          ping.scale.setScalar(LOOK.acupointSize * s * (1.3 + 3.2 * phase));
          ping.material.opacity = 0.9 * (1 - phase);
          ping.material.color.copy(dutyColor).lerp(_white, 0.4);
        }
        count++;
      }
    }
    for (let i = count; i < this.pings.length; i++) this.pings[i].visible = false;
    this.acupointCount = count;
    this.acupointPoints.geometry.setDrawRange(0, count);
    this.acupointPoints.visible = count > 0;
    this.acupointPoints.geometry.getAttribute('position').needsUpdate = true;
    this.acupointPoints.geometry.getAttribute('color').needsUpdate = true;

    // ── 手 ──
    for (let i = 0; i < 2; i++) this.hands[i].update(body.handJoints[i], duty, time);

    // ── 記下畫出來之後的世界座標（鏡中人的話就是鏡射後的位置） ──
    const w = this.world;
    const matrix = this.group.matrix;
    w.head.copy(p.eye).applyMatrix4(matrix);
    w.headCenter.copy(p.headC).applyMatrix4(matrix);
    w.hip.copy(p.hipC).applyMatrix4(matrix);
    for (let i = 0; i < 2; i++) {
      w.hands[i].copy(p.wrist[i]).applyMatrix4(matrix);
      w.feet[i].copy(p.ankle[i]).applyMatrix4(matrix);
      w.knees[i].copy(p.knee[i]).applyMatrix4(matrix);
    }
  }
}
