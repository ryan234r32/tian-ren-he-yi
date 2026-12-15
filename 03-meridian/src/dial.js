// 地：腳下的時辰盤、浮在前方的時辰文字牌、還有點開穴道時跳出來的說明牌
// 兩個都是用 canvas 2D 畫好再貼到 3D 平面上——畫法跟 p5.js 很像（fill、arc、text）。
import * as THREE from 'three';
import { SHICHEN, ELEMENTS, sectorAngle, hourAngle, angleToDirection } from './data.js';

const SIZE = 1024; // 貼圖解析度
const cssColor = (hex, alpha = 1) => {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${alpha})`;
};
// 字型：霞鶩文楷（楷體）。頭盔裡沒有內建的楷體，所以字型檔跟作品放在一起（assets/fonts/）。
// 載不到的時候，會依序改用後面那幾個系統字型
const FONT_NAME = 'LXGW WenKai TC';
const FONT_FILE = './assets/fonts/LXGWWenKaiTC-Medium-subset.woff';
const FONT = `"${FONT_NAME}", "Kaiti TC", "BiauKai", "PingFang TC", "Noto Sans CJK TC", sans-serif`;

// 畫字之前要先等字型載完（不然第一次畫出來的會是黑體）。最多等 4 秒，還沒到就先用系統的字開始，
// 等字型真的到了（fontArrived），main.js 會把時辰盤和文字牌重畫一次
export let fontArrived = Promise.resolve();
export async function loadFont() {
  try {
    const face = new FontFace(FONT_NAME, `url(${FONT_FILE})`, { weight: '100 900' }); // 粗細只有一種，粗體也用它（不讓瀏覽器硬描粗，會糊）
    document.fonts.add(face);
    fontArrived = face.load();
    await Promise.race([fontArrived, new Promise((resolve) => setTimeout(resolve, 4000))]);
  } catch {
    // 載不到就算了，用系統的字
  }
}

// ───────── 時辰盤的配色：整個盤統一成「墨色的底、米白的字」，只有當值的那一格亮成金色 ─────────
const DIAL_LOOK = {
  base: 'rgba(14, 17, 20, 0.8)', //         盤面的底色
  line: 'rgba(232, 221, 192, 0.38)', //     格線和外圈
  text: 'rgba(238, 230, 208, 0.94)', //     時辰的大字（子、丑、寅……）
  sub: 'rgba(238, 230, 208, 0.74)', //      經絡的名字
  range: 'rgba(238, 230, 208, 0.52)', //    幾點到幾點
  active: 0xd9a441, //                      當值那一格的顏色（金）
  activeText: '#fffaf0', //                 當值那一格的字
  elementColors: false, //                  改成 true ＝每個時辰改回用自己的五行顏色（綠、紅、黃、白、藍）
};

// ════════════ 時辰盤 ════════════
// 方位：午在正前方（-z，鏡中人那一側），子在正後方，從上往下看順時針排列（卯在左、酉在右）
export class Dial {
  constructor(scene, radius) {
    this.radius = radius;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;

    // 圓盤平放在地上。貼圖的「上方」對到 -z（正前方）
    this.mesh = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false }),
    );
    this.mesh.position.y = 0.003;
    this.mesh.renderOrder = -2;
    scene.add(this.mesh);

    // 指針：從圓心指向現在的時間
    this.needle = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.004, radius * 0.86).translate(0, 0, (-radius * 0.86) / 2 - radius * 0.12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.needle.position.y = 0.008;
    this.needle.renderOrder = -1;
    scene.add(this.needle);

    this.active = -1;
    this.draw();
  }

  // active：當值的時辰（整格亮起來）
  set(active) {
    if (active === this.active) return;
    this.active = active;
    this.draw();
  }

  setHours(hours) {
    this.needle.rotation.y = -hourAngle(hours);
  }

  draw() {
    const ctx = this.canvas.getContext('2d');
    const c = SIZE / 2;
    const R = SIZE / 2 - 6;
    const inner = R * 0.24;
    ctx.clearRect(0, 0, SIZE, SIZE);

    // 底：深色半透明的圓
    ctx.fillStyle = DIAL_LOOK.base;
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 12; i++) {
      const entry = SHICHEN[i];
      const own = DIAL_LOOK.elementColors; // 要不要用各自的五行顏色
      const color = own ? ELEMENTS[entry.element].color : DIAL_LOOK.active;
      // canvas 的角度是從「右邊」開始順時針算，而我們的 0 度是「上面」，所以要減 90 度
      const middle = sectorAngle(i) - Math.PI / 2;
      const from = middle - Math.PI / 12;
      const to = middle + Math.PI / 12;

      // 這一格的扇形
      ctx.beginPath();
      ctx.arc(c, c, R, from, to);
      ctx.arc(c, c, inner, to, from, true);
      ctx.closePath();
      if (i === this.active) {
        ctx.fillStyle = cssColor(color, 0.5);
        ctx.fill();
      } else if (own) {
        ctx.fillStyle = cssColor(color, 0.07);
        ctx.fill();
      }
      ctx.lineWidth = i === this.active ? 7 : 2;
      ctx.strokeStyle = i === this.active ? cssColor(color, 1) : DIAL_LOOK.line;
      ctx.stroke();

      // 這一格的字：轉到「字的上方朝外」，站在圓心往外看才是正的
      ctx.save();
      ctx.translate(c + Math.cos(middle) * R * 0.78, c + Math.sin(middle) * R * 0.78);
      ctx.rotate(middle + Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = i === this.active ? DIAL_LOOK.activeText : own ? cssColor(color, 0.95) : DIAL_LOOK.text;
      ctx.font = `700 78px ${FONT}`;
      ctx.fillText(entry.branch, 0, 0);
      ctx.fillStyle = i === this.active ? DIAL_LOOK.activeText : DIAL_LOOK.sub;
      ctx.font = `600 34px ${FONT}`;
      ctx.fillText(entry.meridian, 0, 78);
      ctx.font = `400 26px ${FONT}`;
      ctx.fillStyle = i === this.active ? DIAL_LOOK.activeText : DIAL_LOOK.range;
      ctx.fillText(entry.range, 0, 124);
      ctx.restore();
    }

    // 中間的圓：你站的地方
    ctx.beginPath();
    ctx.arc(c, c, inner, 0, Math.PI * 2);
    ctx.strokeStyle = DIAL_LOOK.line;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.stroke();

    this.texture.needsUpdate = true;
  }
}

// ════════════ 文字牌 ════════════
// 浮在鏡中人上方，寫著現在的時辰，例如「未時 13–15｜小腸經｜火」
export class Label {
  constructor(scene) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 400;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 0.625),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false }),
    );
    scene.add(this.mesh);
    this.index = -1;
    this.hint = '';
    this.text = '';
  }

  // 把牌子擺到圓心的 angle 方位（0 ＝正前方 -z，正的往右轉）、離圓心 distance 公尺、高 height 公尺，正面朝圓心
  place(angle, distance, height) {
    const [dx, dz] = angleToDirection(angle);
    this.mesh.position.set(dx * distance, height, dz * distance);
    this.mesh.rotation.y = -angle;
  }

  // index：第幾個時辰；hint：最下面那行引導文字（例如「指著發光的穴道停一下」）
  set(index, hint = '') {
    if (index === this.index && hint === this.hint) return;
    this.index = index;
    this.hint = hint;
    const entry = SHICHEN[index];
    const element = ELEMENTS[entry.element];
    this.text = `${entry.branch}時 ${entry.range}｜${entry.meridian}｜${element.name}`;

    const ctx = this.canvas.getContext('2d');
    const { width, height } = this.canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(6, 8, 28, 0.6)';
    ctx.strokeStyle = cssColor(element.color, 0.95);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(8, 8, width - 16, height - 16, 60);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 120px ${FONT}`;
    ctx.fillText(`${entry.branch}時 ${entry.range}`, width / 2, 112);
    ctx.fillStyle = cssColor(element.color, 1);
    ctx.font = `600 72px ${FONT}`;
    ctx.fillText(`${entry.meridian}｜${element.name}`, width / 2, 232);
    ctx.fillStyle = 'rgba(225, 232, 255, 0.92)';
    ctx.font = `500 46px ${FONT}`;
    ctx.fillText(hint, width / 2, 324);
    this.texture.needsUpdate = true;
  }
}

// ════════════ 穴道說明牌 ════════════
// 「點」開某個穴道時，浮在它旁邊的牌子：穴名、位置、傳統上常用來處理什麼、口訣或提醒
export class PointLabel {
  constructor(scene) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 768;
    this.canvas.height = 540;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.02, (1.02 * 540) / 768),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, depthTest: false }),
    );
    this.mesh.renderOrder = 5; // 最後畫，才不會被鏡中人的光蓋住
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.text = ''; // 現在牌子上是哪個穴道（沒顯示時是空的）
  }

  // info ＝ acupoints.js 裡的一筆資料 { name, where, use, note, caution }；外框用 color 這個顏色
  show(info, color) {
    this.mesh.visible = true;
    if (info.name === this.text) return;
    this.text = info.name;
    const ctx = this.canvas.getContext('2d');
    const { width, height } = this.canvas;
    const left = 52;
    const inner = width - left * 2;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(6, 8, 28, 0.88)';
    ctx.strokeStyle = cssColor(color, 1);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(6, 6, width - 12, height - 12, 36);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // 穴名
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 112px ${FONT}`;
    ctx.fillText(info.name, left, 136);
    // 位置（太長就縮小字級，一定要塞進牌子裡）
    let size = 38;
    ctx.font = `500 ${size}px ${FONT}`;
    while (ctx.measureText(info.where).width > inner && size > 24) ctx.font = `500 ${(size -= 2)}px ${FONT}`;
    ctx.fillStyle = 'rgba(200, 210, 245, 0.85)';
    ctx.fillText(info.where, left, 198);

    ctx.fillStyle = cssColor(color, 0.7);
    ctx.fillRect(left, 226, inner, 3);

    // 常用於：照「、」斷開，一行放不下就換行（最多兩行）
    ctx.fillStyle = cssColor(color, 1);
    ctx.font = `600 32px ${FONT}`;
    ctx.fillText('傳統上常用於', left, 278);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 50px ${FONT}`;
    const lines = [''];
    for (const word of info.use.split('、')) {
      const tryLine = lines.at(-1) ? `${lines.at(-1)}、${word}` : word;
      if (ctx.measureText(tryLine).width <= inner || !lines.at(-1)) lines[lines.length - 1] = tryLine;
      else lines.push(word);
    }
    lines.slice(0, 2).forEach((line, i) => ctx.fillText(line, left, 340 + i * 62));

    // 最下面：口訣、提醒（有才寫）
    ctx.font = `500 34px ${FONT}`;
    let y = height - 40;
    if (info.caution) {
      ctx.fillStyle = 'rgba(255, 170, 110, 1)';
      ctx.fillText(`提醒：${info.caution}`, left, y);
      y -= 48;
    }
    if (info.note) {
      ctx.fillStyle = 'rgba(225, 232, 255, 0.9)';
      ctx.fillText(info.note, left, y);
    }
    this.texture.needsUpdate = true;
  }

  // 擺到 position，正面朝向 viewer（看的人）
  place(position, viewer) {
    this.mesh.position.copy(position);
    this.mesh.lookAt(viewer);
  }

  hide() {
    this.mesh.visible = false;
    this.text = '';
  }
}
