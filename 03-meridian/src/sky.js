// 天與地：天空、大地、星星、太陽、月亮、白天黑夜
// 太陽和月亮永遠在「現在這個時辰」的方位上（也就是你面向的那一邊），高度跟著時間變：
//   卯時（清晨）太陽從地平線升起 → 午時最高 → 酉時（傍晚）落下；月亮相反，酉時升起、子時最高、卯時落下。
// 白天黑夜要一眼看得出來：
//   白天＝亮藍色的天、綠色的大地、看不到星星；黑夜＝全黑的天、滿天星星、大地也暗下來；
//   清晨和黃昏＝地平線一圈橘紅色。
import * as THREE from 'three';
import { hourAngle, angleToDirection } from './data.js';
import { getDotTexture } from './figure.js';

// ───────── 外觀：想改星星數量、天空和大地的顏色改這裡 ─────────
const LOOK = {
  starCount: 2600,
  starRadius: 45, //        星星離你多遠（公尺）
  sunDistance: 40, //       太陽、月亮離你多遠（公尺）
  sunMaxElevation: 38, //   太陽（月亮）升到最高時的仰角（度）。0 ＝地平線，90 ＝正頭頂
  skyRadius: 80, //         天空這顆大球的半徑（公尺），大地也鋪到這麼遠
  // 天空分兩個顏色：頭頂（top）和地平線（horizon），中間自動漸層
  nightTop: 0x01020a, //       深夜的頭頂：幾乎全黑
  nightHorizon: 0x0a1230, //   深夜的地平線：很深的藍
  dayTop: 0x2f7fd8, //         白天的頭頂：亮藍
  dayHorizon: 0x9fd0f5, //     白天的地平線：淡藍
  twilightTop: 0x3b3f8a, //    清晨、黃昏的頭頂：藍紫
  twilightHorizon: 0xff9450, // 清晨、黃昏的地平線：橘紅
  groundNight: 0x04060c, //    夜晚的大地：幾乎全黑
  groundDay: 0x3f6b4a, //      白天的大地：草綠（故意不太亮，身上的經絡光點才看得清楚）
};

const COLOR_NAMES = ['nightTop', 'nightHorizon', 'dayTop', 'dayHorizon', 'twilightTop', 'twilightHorizon', 'groundNight', 'groundDay'];

const _axis = new THREE.Vector3();
const _top = new THREE.Color();
const _horizon = new THREE.Color();
const _ground = new THREE.Color();
const smoothstep = THREE.MathUtils.smoothstep;

function radialTexture(stops) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.colors = {};
    for (const name of COLOR_NAMES) this.colors[name] = new THREE.Color(LOOK[name]);
    // 目前的狀態（測試和除錯用）：night 0 白天 → 1 深夜；兩個仰角的單位是弧度，負的＝在地平線下
    this.night = 1;
    this.sunElevation = 0;
    this.moonElevation = 0;

    this.buildDome();
    this.buildGround();
    this.buildStars();
    this.buildSunMoon();
  }

  // ── 天空：一顆把你包在裡面的大球，每個頂點記住自己「有多高」，顏色就照高度在地平線色和頭頂色之間漸層 ──
  buildDome() {
    const geometry = new THREE.SphereGeometry(LOOK.skyRadius, 32, 24);
    const position = geometry.getAttribute('position');
    this.domeHeights = new Float32Array(position.count); // 0 ＝地平線（含以下），1 ＝正頭頂
    for (let i = 0; i < position.count; i++) {
      this.domeHeights[i] = Math.pow(THREE.MathUtils.clamp(position.getY(i) / LOOK.skyRadius, 0, 1), 0.6);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
    this.dome = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false }));
    this.dome.renderOrder = -2; // 最先畫，其他東西都疊在它上面
    this.dome.frustumCulled = false;
    this.scene.add(this.dome);
  }

  // ── 大地：一大片圓形的地。腳邊是大地的顏色，越遠越接近地平線的顏色（像遠方起霧） ──
  buildGround() {
    const geometry = new THREE.CircleGeometry(LOOK.skyRadius, 64).rotateX(-Math.PI / 2);
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3), 3));
    this.ground = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.ground.position.y = -0.01; // 比時辰盤低一點點
    this.ground.renderOrder = -1;
    this.scene.add(this.ground);
  }

  // ── 星星：隨機撒在一顆大球面上，少數特別亮；另外撒一條比較密的「銀河」 ──
  buildStars() {
    const count = LOOK.starCount;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      if (i < count * 0.72) {
        v.randomDirection();
      } else {
        // 銀河：集中在一條斜斜的帶子附近
        const angle = Math.random() * Math.PI * 2;
        v.set(Math.cos(angle), (Math.random() - 0.5) * 0.28, Math.sin(angle)).normalize();
        v.applyAxisAngle(_axis.set(1, 0, 0.4).normalize(), 1.0);
      }
      v.multiplyScalar(LOOK.starRadius);
      positions.set([v.x, v.y, v.z], i * 3);
      const brightness = 0.25 + 0.75 * Math.pow(Math.random(), 3); // 大部分暗、少數很亮
      const warm = Math.random(); // 有的偏藍、有的偏黃
      colors.set([brightness * (0.8 + 0.2 * warm), brightness * 0.88, brightness * (1 - 0.2 * warm)], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.starMaterial = new THREE.PointsMaterial({
      size: 0.42,
      map: getDotTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.stars = new THREE.Points(geometry, this.starMaterial);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  buildSunMoon() {
    this.sun = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: radialTexture([
          [0, 'rgba(255,250,225,1)'],
          [0.18, 'rgba(255,225,150,0.95)'],
          [0.45, 'rgba(255,150,60,0.3)'],
          [1, 'rgba(255,120,40,0)'],
        ]),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.sun.scale.setScalar(9);
    this.moon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: radialTexture([
          [0, 'rgba(245,248,255,1)'],
          [0.42, 'rgba(225,232,255,0.98)'],
          [0.5, 'rgba(180,200,255,0.3)'],
          [1, 'rgba(160,190,255,0)'],
        ]),
        transparent: true,
        depthWrite: false,
      }),
    );
    this.moon.scale.setScalar(5);
    this.scene.add(this.sun, this.moon);
  }

  // hours：世界時間（0–24）；center：使用者的頭在哪（天空和日月都以你為中心擺）
  update(hours, center) {
    // 太陽有多高：-1（子時，在腳下最深處）→ 0（卯、酉，地平線）→ 1（午時，最高）
    const height = Math.sin(((hours - 6) / 12) * Math.PI);
    const maxElevation = THREE.MathUtils.degToRad(LOOK.sunMaxElevation);
    this.sunElevation = height * maxElevation;
    this.moonElevation = -height * maxElevation;
    const [dx, dz] = angleToDirection(hourAngle(hours)); // 現在這個時間在哪個方位
    this.place(this.sun, dx, dz, this.sunElevation, center);
    this.place(this.moon, dx, dz, this.moonElevation, center);

    // 天色：day 0 黑夜 → 1 白天；twilight 在日出日落前後接近 1
    const day = smoothstep(height, -0.15, 0.3);
    this.night = 1 - day;
    const twilight = Math.exp(-((height / 0.28) ** 2));
    const c = this.colors;
    _top.copy(c.nightTop).lerp(c.dayTop, day).lerp(c.twilightTop, 0.5 * twilight);
    _horizon.copy(c.nightHorizon).lerp(c.dayHorizon, day).lerp(c.twilightHorizon, 0.75 * twilight);
    _ground.copy(c.groundNight).lerp(c.groundDay, day).lerp(c.twilightHorizon, 0.08 * twilight);

    // 天空：每個頂點照自己的高度，在地平線色和頭頂色之間取顏色
    const domeColors = this.dome.geometry.getAttribute('color');
    for (let i = 0; i < this.domeHeights.length; i++) {
      const t = this.domeHeights[i];
      domeColors.setXYZ(i, _horizon.r + (_top.r - _horizon.r) * t, _horizon.g + (_top.g - _horizon.g) * t, _horizon.b + (_top.b - _horizon.b) * t);
    }
    domeColors.needsUpdate = true;
    this.dome.position.set(center.x, 0, center.z);

    // 大地：第 0 個頂點是圓心（大地色），其他都在最外圈（地平線色）
    const groundColors = this.ground.geometry.getAttribute('color');
    groundColors.setXYZ(0, _ground.r, _ground.g, _ground.b);
    for (let i = 1; i < groundColors.count; i++) groundColors.setXYZ(i, _horizon.r, _horizon.g, _horizon.b);
    groundColors.needsUpdate = true;

    this.starMaterial.opacity = 1 - day; // 白天看不到星星
    this.stars.visible = day < 0.99;
  }

  // 把太陽或月亮擺到「方位 (dx, dz)、仰角 elevation」的天上；沉到地平線下就淡掉、藏起來
  place(sprite, dx, dz, elevation, center) {
    const flat = Math.cos(elevation) * LOOK.sunDistance;
    sprite.position.set(center.x + dx * flat, center.y + Math.sin(elevation) * LOOK.sunDistance, center.z + dz * flat);
    sprite.material.opacity = THREE.MathUtils.clamp(elevation / 0.14 + 0.5, 0, 1); // 剛好在地平線上時是半透明
    sprite.visible = sprite.material.opacity > 0.01;
  }
}
