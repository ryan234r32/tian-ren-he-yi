// 灕江世界：作品的天與地。你站在江心的一座圓形石台上，四面都是水，水的外面是一座座喀斯特山峰。
// 它取代原本單純的天空（sky.js），用法一樣：每一格呼叫 update(現在幾點, 過了幾秒)。
// 畫面是這幾樣東西疊出來的：
//   1. 地形：一張「高度圖」（每一格記一個高度）拉成立體的山。現在是用程式模擬的，之後可以換成真實的衛星資料
//   2. 著色：陡的地方是灰白的石壁，緩的地方是綠色的植被，低平的地方是田，水邊是沙洲
//   3. 霧：越遠越淡（空氣透視），越靠近水面越濃（江霧）。山水畫一層一層的感覺就是它
//   4. 天空：地平線到頭頂的漸層、太陽、月亮、星星、薄雲
//   5. 江面：把山和天空上下顛倒再畫一次當倒影，再用水波把它搖一搖
//   6. 十二時辰：每個時辰一組光線顏色，時間在它們之間慢慢變
//   7. 山的影子：事先算好「太陽在每個方位時，哪些地方被山擋住」，存成一疊圖（見 Lijiang 裡的 shadow）
//   8. 煙雨：下雨時天變灰、霧變濃、水面多出一圈圈雨點漣漪（雨絲本身在 air.js）
//   9. 江邊的樹和竹叢在 trees.js；螢火蟲、白鷺、雨絲在 air.js
// 太陽和月亮永遠在「現在這個時辰」的方位上（也就是你面向的那一邊）：
//   卯時太陽從地平線升起 → 午時最高 → 酉時落下；月亮相反，酉時升起、子時最高、卯時落下。
import * as THREE from 'three';
import { hourAngle, angleToDirection } from './data.js';
import { createTrees } from './trees.js';
import { Air } from './air.js';

// ───────── 外觀：想改什麼先改這裡 ─────────
const LOOK = {
  worldSize: 10000, //    整塊地形的邊長（公尺）
  grid: 769, //           高度圖每邊幾格（越多越細，也越吃效能）
  liteGrid: 385, //       輕量版（頭盔）用的格數
  standHeight: 0.8, //    你站的石台比水面高多少（公尺）
  platformRadius: 4, //   石台的半徑（公尺）。地上的時辰盤和鏡中人都要站得下
  sunMaxElevation: 38, // 太陽（月亮）升到最高時的仰角（度）。0 ＝地平線，90 ＝正頭頂
  reflectionScale: 0.5, // 倒影用幾分之幾的解析度畫（越小越省，但倒影越糊）
  liteReflection: 384, // 輕量版倒影的寬度上限（像素）
  // 山的影子
  shadowSize: 384, //         一張影子圖一邊幾格（越大影子的邊越清楚，但開場要算比較久）
  liteShadowSize: 256, //     輕量版
  shadowLayers: 48, //        一天切成幾張影子圖（48 ＝每半小時一張）
  liteShadowLayers: 24,
  shadowMinElevation: 5, //   日月再低也當作至少這麼高（度），不然整片大地都在影子裡
  shadowSoft: 0.05, //        影子邊緣有多柔（越大越柔）
  // 樹、螢火蟲、雨絲各幾個（lite 開頭的是輕量版）。它們的大小、顏色、飛多高那些外觀設定在 trees.js 和 air.js 最上面
  trees: 9000,
  liteTrees: 3500,
  fireflies: 170,
  liteFireflies: 90,
  rainDrops: 1800,
  liteRainDrops: 800,
};

// 十二時辰的光線。顏色都是「這個時辰正中間」的樣子，中間的時間會自動混色。
//   zenith 頭頂的天　horizon 地平線的天　haze 霧的顏色　glow 太陽那一側霧的顏色
//   light 直射光　ambient 環境光　water 水本身的顏色
//   mist 江霧有多濃（0–1.5）　far 空氣有多混濁（越大越看不遠）　cloud 雲的顏色
export const LIGHTS = [
  { name: '子', mood: '月色', zenith: 0x0a1226, horizon: 0x1c2a44, haze: 0x18243c, glow: 0x4a5c86, light: 0x8ea6d6, ambient: 0x1a2438, water: 0x0b1622, mist: 0.75, far: 1.0, cloud: 0x2b3a58 },
  { name: '丑', mood: '夜深', zenith: 0x070d1c, horizon: 0x141f36, haze: 0x111b2e, glow: 0x3a4a72, light: 0x7f96c6, ambient: 0x141c2c, water: 0x08111b, mist: 0.9, far: 1.1, cloud: 0x222e48 },
  { name: '寅', mood: '靛藍', zenith: 0x142046, horizon: 0x3c4c76, haze: 0x2f3d62, glow: 0x6a6f9a, light: 0x8a9cc8, ambient: 0x263250, water: 0x101c30, mist: 1.15, far: 1.2, cloud: 0x3a476c },
  { name: '卯', mood: '晨霧', zenith: 0x7f9bb8, horizon: 0xf0c9a0, haze: 0xd9cfc2, glow: 0xffd9a0, light: 0xffd2a0, ambient: 0x8f9aa6, water: 0x3d5a5c, mist: 1.4, far: 1.5, cloud: 0xf4d9c0 },
  { name: '辰', mood: '金光', zenith: 0x86b3d1, horizon: 0xf3e2bd, haze: 0xe2dfce, glow: 0xffe9b8, light: 0xffe6bc, ambient: 0xa0acb2, water: 0x3f6460, mist: 1.0, far: 1.25, cloud: 0xfbf0dc },
  { name: '巳', mood: '晴嵐', zenith: 0x6fa9d6, horizon: 0xdfeaea, haze: 0xd0dedd, glow: 0xf6f0d8, light: 0xfff3dc, ambient: 0xa9b8c0, water: 0x3a6660, mist: 0.6, far: 1.0, cloud: 0xffffff },
  { name: '午', mood: '碧空', zenith: 0x4f96d8, horizon: 0xcfe3ee, haze: 0xc3d9e4, glow: 0xeef2e6, light: 0xfff8ea, ambient: 0xaebdc8, water: 0x34645e, mist: 0.4, far: 0.85, cloud: 0xffffff },
  { name: '未', mood: '午後', zenith: 0x5b9bd2, horizon: 0xd8e4e2, haze: 0xcddad6, glow: 0xf4efd6, light: 0xfff2d8, ambient: 0xabb8be, water: 0x38655e, mist: 0.5, far: 0.95, cloud: 0xffffff },
  { name: '申', mood: '斜陽', zenith: 0x7ba3c4, horizon: 0xf0dcb4, haze: 0xe4d5b8, glow: 0xffdc9c, light: 0xffdba8, ambient: 0xa3a8a4, water: 0x416358, mist: 0.75, far: 1.15, cloud: 0xfbe6c4 },
  { name: '酉', mood: '晚霞', zenith: 0x5a5f96, horizon: 0xf3a26b, haze: 0xd79c80, glow: 0xff9a58, light: 0xffa870, ambient: 0x8a7a84, water: 0x3a4650, mist: 1.0, far: 1.3, cloud: 0xf08a6a },
  { name: '戌', mood: '藍調', zenith: 0x1b2a55, horizon: 0x4a5a86, haze: 0x3a4870, glow: 0x7a6a8c, light: 0x8a9ac4, ambient: 0x2c3854, water: 0x121e32, mist: 0.95, far: 1.2, cloud: 0x46527a },
  { name: '亥', mood: '夜靜', zenith: 0x0d1730, horizon: 0x223150, haze: 0x1b2843, glow: 0x45567e, light: 0x8ca4d4, ambient: 0x1c2740, water: 0x0c1826, mist: 0.8, far: 1.05, cloud: 0x2e3c5c },
];

const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = THREE.MathUtils.smoothstep;
const FLOOR_Y = -0.02; // 石台的檯面：比 0 低 2 公分，才不會跟地上的時辰盤搶位置
const WATER_Y = FLOOR_Y - LOOK.standHeight; // 水面在哪個高度

// ───────── 模擬的喀斯特地形：算出一張高度圖 ─────────
// 雜訊：平滑的亂數起伏（fbm ＝把好幾層不同粗細的雜訊疊起來）
const hash2 = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi));
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
function fbm2(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, y);
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 5.7;
    amp *= 0.5;
  }
  return sum;
}
// 江的中線：往 z 方向流，左右彎來彎去，剛好流過你站的地方 (0, 0)
const riverX = (z) => 900 * (Math.sin(z / 1900 + 0.6) - Math.sin(0.6)) + 420 * (Math.sin(z / 800 + 2.1) - Math.sin(2.1));

function buildHeights(N) {
  const W = LOOK.worldSize;
  const CELL = W / (N - 1);
  // 固定種子的亂數：每次打開，山都長在同樣的地方
  let seed = 20;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const between = (a, b) => a + (b - a) * random();

  // 一座座石峰：每座是一個邊很陡、頂尖尖的土丘，形狀再用雜訊弄得不規則
  const towers = [];
  const addTower = (x, z, h, r) => towers.push({ x, z, h, r, squash: between(0.75, 1.3), turn: between(0, Math.PI), p1: between(0, 6.28), p2: between(0, 6.28) });
  const nearYou = (x, z, r) => Math.hypot(x, z) < r + 260; //                     不要長在你站的地方
  const inRiver = (x, z, r) => Math.abs(x - riverX(z)) < r * 0.7 + 150; //        也不要長在江裡
  const radiusFor = (h) => 45 + h * between(0.42, 0.62); // 灕江的峰又瘦又高：底的半徑大約是高度的一半
  for (let i = 0; i < 1300; i++) {
    const x = between(-W / 2, W / 2);
    const z = between(-W / 2, W / 2);
    const cluster = fbm2(x / 1300 + 3, z / 1300 + 9); // 峰是一叢一叢長的，不是平均撒
    if (cluster < 0.4) continue;
    const h = between(90, 260) * (0.55 + cluster);
    const r = radiusFor(h);
    if (inRiver(x, z, r) || nearYou(x, z, r)) continue;
    addTower(x, z, h, r);
    // 旁邊再長零到兩座矮一點的，黏在一起變成一叢（像筆架）
    for (let j = Math.floor(between(0, 3)); j > 0; j--) {
      const angle = between(0, Math.PI * 2);
      const away = r * between(0.7, 1.2);
      const x2 = x + Math.cos(angle) * away;
      const z2 = z + Math.sin(angle) * away;
      const h2 = h * between(0.45, 0.85);
      const r2 = radiusFor(h2);
      if (inRiver(x2, z2, r2) || nearYou(x2, z2, r2)) continue;
      addTower(x2, z2, h2, r2);
    }
  }
  // 「主角」：你轉身換時辰，所以四個方向都要有好看的峰。寫法：(x, z, 高度, 底的半徑)
  // 午時那一邊（-z，順著江往前看）
  addTower(riverX(-650) - 330, -650, 280, 170);
  addTower(riverX(-700) - 520, -760, 190, 120);
  addTower(riverX(-1250) + 360, -1250, 340, 200);
  addTower(riverX(-1900) - 420, -1900, 300, 180);
  addTower(riverX(-2000) - 610, -2050, 220, 140);
  addTower(riverX(-2700) + 380, -2700, 400, 230);
  // 子時那一邊（+z，順著江往回看）
  addTower(riverX(700) - 400, 700, 290, 175);
  addTower(riverX(1300) + 380, 1300, 330, 195);
  addTower(riverX(1400) + 560, 1480, 210, 130);
  addTower(riverX(2100) - 450, 2100, 380, 220);
  // 卯時那一邊（-x，隔著江看對岸）
  addTower(-470, -110, 260, 150);
  addTower(-640, -430, 200, 125);
  addTower(-760, 280, 320, 190);
  // 酉時那一邊（+x，另一邊的岸）
  addTower(460, 150, 250, 145);
  addTower(700, -260, 330, 195);
  addTower(620, 540, 210, 130);

  const stamp = new Float32Array(N * N);
  for (const tower of towers) {
    const reach = tower.r * 1.45;
    const cos = Math.cos(tower.turn);
    const sin = Math.sin(tower.turn);
    const x0 = Math.max(0, Math.floor((tower.x - reach + W / 2) / CELL));
    const x1 = Math.min(N - 1, Math.ceil((tower.x + reach + W / 2) / CELL));
    const z0 = Math.max(0, Math.floor((tower.z - reach + W / 2) / CELL));
    const z1 = Math.min(N - 1, Math.ceil((tower.z + reach + W / 2) / CELL));
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const dx = ix * CELL - W / 2 - tower.x;
        const dz = iz * CELL - W / 2 - tower.z;
        const ex = (dx * cos + dz * sin) * tower.squash;
        const ez = (-dx * sin + dz * cos) / tower.squash;
        const angle = Math.atan2(ez, ex);
        const t = (Math.hypot(ex, ez) / tower.r) * (1 + 0.16 * Math.sin(angle * 3 + tower.p1) + 0.09 * Math.sin(angle * 7 + tower.p2));
        if (t >= 1) continue;
        // 剖面：下半段很陡、上面收成尖尖的圓頂
        const p = tower.h * (0.55 * Math.pow(1 - t * t * t, 1.5) + 0.45 * Math.pow(1 - t, 1.3));
        const k = iz * N + ix;
        stamp[k] = Math.max(stamp[k], p) + 0.3 * Math.min(stamp[k], p); // 疊在一起的峰會連成一叢
      }
    }
  }

  // 下面算的高度都是「比水面高多少」，最後再整張往下移，配合水面的高度
  const heights = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const x = ix * CELL - W / 2;
      const z = iz * CELL - W / 2;
      const d = Math.abs(x - riverX(z)); // 離江心多遠
      const plain = 5 + 9 * smoothstep(d, 120, 700) + 5 * fbm2(x / 260, z / 260); // 岸邊的平地，離江越遠越高一點
      let h = lerp(-7, plain, smoothstep(d, 95, 165)); // 江底比水面低
      h += stamp[iz * N + ix] * smoothstep(d, 110, 260);
      // 遠處一圈比較大的山，把視野圍起來
      const far = smoothstep(Math.hypot(x, z), 3000, 4900);
      h += far * (120 + 520 * fbm2(x / 2300 + 20, z / 2300 + 40, 5));
      // 表面的小起伏
      h += (fbm2(x / 90, z / 90) - 0.5) * 6 * smoothstep(d, 150, 400);
      heights[iz * N + ix] = h + WATER_Y;
    }
  }
  return heights;
}

// ───────── 著色器（在顯示卡上跑的小程式）共用的片段：雜訊、天空、霧 ─────────
const COMMON = /* glsl */ `
  uniform float uTime, uGlow, uNight, uHazeDensity, uMistAmount, uMistHeight, uWaterY, uMirror, uSunVisible, uMoonVisible, uRain, uShadowOn, uShadowLayer, uShadowLayers;
  uniform sampler2DArray uShadowMap;
  uniform vec3 uSunDir, uMoonDir, uLightDir, uLightColor, uAmbient, uZenith, uHorizon, uHazeColor, uGlowColor, uCloudColor, uWaterColor;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < OCTAVES; i++) { s += a * noise(p); p = p * 2.03 + vec2(11.3, 5.7); a *= 0.5; }
    return s;
  }
  // 往 dir 這個方向看出去，天空是什麼顏色（漸層、薄雲、日月的光暈；地平線附近融進霧裡）
  vec3 skyColor(vec3 dir, out float cloud) {
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 color = mix(uHorizon, uZenith, pow(up, 0.45));
    // 薄雲：拉得長長的幾抹
    vec2 cloudUv = dir.xz / (abs(dir.y) + 0.22);
    cloud = fbm(cloudUv * vec2(0.9, 2.2) + vec2(uTime * 0.004, 0.0));
    cloud = smoothstep(0.52, 0.78, cloud) * smoothstep(0.02, 0.22, dir.y);
    color = mix(color, uCloudColor, cloud * 0.55);
    float toSun = max(dot(dir, uSunDir), 0.0);
    color += uGlowColor * (pow(toSun, 10.0) * 0.30 + pow(toSun, 120.0) * 0.55) * uGlow * uSunVisible;
    float toMoon = max(dot(dir, uMoonDir), 0.0);
    color += vec3(0.55, 0.62, 0.80) * (pow(toMoon, 300.0) * 0.5 + pow(toMoon, 30.0) * 0.08) * uMoonVisible;
    // 地平線以下就是霧的顏色
    vec3 fogColor = mix(uHazeColor, uGlowColor, pow(toSun, 5.0) * uGlow);
    color = mix(fogColor, color, smoothstep(-0.01, 0.16, dir.y) * 0.9 + 0.1 * step(0.0, dir.y));
    // 下雨：整片天變成灰濛濛的
    vec3 overcast = mix(uHazeColor, vec3(dot(uHazeColor, vec3(0.333))), 0.5) * 0.9;
    return mix(color, overcast, uRain * 0.82);
  }
  // 這個地方照不照得到太陽（或月亮）：1 ＝照得到，0 ＝在山的影子裡。
  // 影子是事先算好的一疊圖（一天好幾張），這裡取「現在這個時間」前後兩張混在一起
  float sunlit(vec3 world) {
    if (uShadowOn < 0.5) return 1.0;
    vec2 uv = world.xz / ${LOOK.worldSize.toFixed(1)} + 0.5;
    float layer = floor(uShadowLayer);
    float before = texture(uShadowMap, vec3(uv, layer)).r;
    float after = texture(uShadowMap, vec3(uv, mod(layer + 1.0, uShadowLayers))).r;
    return mix(before, after, fract(uShadowLayer));
  }
  // 一段路上累積了多少江霧：從高度 a 走到高度 b，路長 len。霧越靠近水面越濃
  float mistAlong(float a, float b, float len) {
    float k = 1.0 / uMistHeight;
    a = max(a, 0.0); b = max(b, 0.0);
    float diff = (b - a) * k;
    float avg = abs(diff) < 0.001 ? exp(-a * k) : (exp(-a * k) - exp(-b * k)) / diff;
    return avg * len;
  }
  // 霧：把顏色 color 往霧的顏色靠，越遠、越低靠得越多
  vec3 haze(vec3 color, vec3 worldPos) {
    vec3 ray = worldPos - cameraPosition;
    float dist = length(ray);
    vec3 dir = ray / dist;
    float camH = (cameraPosition.y - uWaterY) * uMirror;
    float pointH = worldPos.y - uWaterY;
    float mist;
    if (uMirror > 0.0) {
      mist = mistAlong(camH, pointH, dist);
    } else {
      // 倒影：光是「從山到水面、再從水面到眼睛」，分兩段算
      float total = max(camH + max(pointH, 0.0), 0.001);
      mist = mistAlong(max(pointH, 0.0), 0.0, dist * max(pointH, 0.0) / total) + mistAlong(0.0, camH, dist * camH / total);
    }
    float through = exp(-dist * uHazeDensity - mist * uMistAmount * 0.00042);
    float toward = pow(max(dot(vec3(dir.x, dir.y * uMirror, dir.z), uSunDir), 0.0), 5.0);
    vec3 fogColor = mix(uHazeColor, uGlowColor, toward * uGlow);
    return mix(fogColor, color, through);
  }
`;
// 這塊地是什麼顏色（還沒打光、還沒加霧）。world ＝位置，n ＝地面朝哪，dist ＝離眼睛多遠
const TERRAIN_COLOR = /* glsl */ `
  vec3 terrainColor(vec3 world, vec3 n, float dist) {
    float h = world.y - uWaterY;
    float slope = 1.0 - n.y;
    float detail = 1.0 - smoothstep(1500.0, 5000.0, dist); // 遠處不畫細節，才不會閃
    float big = fbm(world.xz * 0.011);
    float fine = mix(0.5, fbm(world.xz * 0.085 + 7.0), detail);

    // 植被：深深淺淺的綠
    vec3 green = mix(vec3(0.05, 0.12, 0.045), vec3(0.19, 0.29, 0.09), big) * (0.75 + 0.5 * fine);
    #ifndef LITE
      // 樹冠：近處看得到一團一團的深淺（之後會換成真的樹）
      float canopy = noise(world.xz * 0.23) * noise(world.xz * 0.61 + 3.0);
      green *= mix(1.0, 0.62 + 1.5 * canopy, detail);
    #endif
    // 石壁：陡的地方露出灰白的石灰岩，有直直往下流的水痕
    float streak = fbm(vec2(dot(world.xz, vec2(0.71, 0.71)) * 0.07, world.y * 0.011));
    vec3 rock = mix(vec3(0.20, 0.19, 0.17), vec3(0.50, 0.48, 0.43), streak);
    float cliff = smoothstep(0.50, 0.80, slope + (fine - 0.5) * 0.35 + (big - 0.5) * 0.3); // 只有最陡的地方才露出石頭，其他都長滿樹
    vec3 color = mix(green, rock, cliff * 0.8);
    // 田：又低又平的地方，一塊一塊不同的黃綠色
    float flatLand = (1.0 - smoothstep(0.015, 0.09, slope)) * (1.0 - smoothstep(16.0, 34.0, h));
    vec2 plot = floor(world.xz / 64.0 + big * 3.0);
    vec3 field = mix(vec3(0.13, 0.21, 0.07), vec3(0.30, 0.31, 0.11), hash(plot));
    color = mix(color, field, flatLand * 0.85 * detail + flatLand * 0.4 * (1.0 - detail));
    #ifndef LITE
      // 近處的地面：加一點細碎的深淺，才不會是一整片平平的顏色
      float near = 1.0 - smoothstep(40.0, 220.0, dist);
      color *= 1.0 + near * (noise(world.xz * 2.2) * noise(world.xz * 5.5 + 9.0) * 1.6 - 0.4);
    #endif
    // 沙洲：貼著水邊
    vec3 sand = mix(vec3(0.24, 0.22, 0.17), vec3(0.38, 0.35, 0.27), noise(world.xz * 0.9)) * (0.8 + 0.4 * noise(world.xz * 7.0));
    sand *= mix(0.5, 1.0, smoothstep(0.0, 0.45, h)); // 貼著水的那一圈是濕的，比較深
    return mix(color, sand, 1.0 - smoothstep(0.4, 1.6 + 1.4 * fine, h));
  }
`;
const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec4 vClip;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normal;
    gl_Position = projectionMatrix * viewMatrix * world;
    vClip = gl_Position;
  }
`;
const TERRAIN_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  #ifdef LITE
    varying vec3 vColor;
    varying float vShade;
    ${COMMON}
    ${TERRAIN_COLOR}
  #endif
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normal;
    #ifdef LITE
      vColor = terrainColor(world.xyz, normalize(normal), distance(world.xyz, cameraPosition));
      vShade = sunlit(world.xyz);
    #endif
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const TERRAIN_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${COMMON}
  #ifdef LITE
    varying vec3 vColor;
    varying float vShade;
  #else
    ${TERRAIN_COLOR}
  #endif
  void main() {
    if (vWorld.y < uWaterY) discard; // 水面以下的地不畫（反正被水蓋住）
    vec3 n = normalize(vNormal);
    #ifdef LITE
      // 輕量版：顏色在每個頂點算好了，這裡只加一點深淺變化
      vec3 color = vColor * (0.86 + 0.28 * noise(vWorld.xz * 0.19));
      float shade = vShade;
    #else
      vec3 color = terrainColor(vWorld, n, distance(vWorld, cameraPosition));
      float shade = sunlit(vWorld);
    #endif
    float sun = max(dot(n, uLightDir), 0.0) * shade; // 在山的影子裡就照不到直射光，只剩天光
    vec3 lit = color * (uAmbient + uLightColor * sun * 1.6);
    gl_FragColor = vec4(haze(lit, vWorld), 1.0);
    #include <colorspace_fragment>
  }
`;
// 你站的石台：灰色的石頭，檯面有一圈一圈的石板縫，側面靠近水的地方是濕的、長了青苔
const PLATFORM_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${COMMON}
  void main() {
    float h = vWorld.y - uWaterY;
    if (h < 0.0) discard;
    vec3 n = normalize(vNormal);
    vec3 color = mix(vec3(0.27, 0.26, 0.24), vec3(0.47, 0.46, 0.42), fbm(vWorld.xz * 0.7 + vWorld.y * 1.3));
    color *= 0.82 + 0.36 * noise(vWorld.xz * 11.0 + vWorld.y * 7.0);
    float top = step(0.5, n.y);
    float seam = 1.0 - smoothstep(0.0, 0.03, abs(fract(length(vWorld.xz) / 1.1 + 0.5) - 0.5) * 1.1);
    color *= 1.0 - 0.4 * seam * top;
    float wet = (1.0 - smoothstep(0.0, 0.35, h)) * (1.0 - top);
    color = mix(color, vec3(0.07, 0.10, 0.06), wet * 0.7);
    color *= 1.0 - 0.22 * uRain; // 下雨：石頭濕了，顏色變深
    float sun = max(dot(n, uLightDir), 0.0) * sunlit(vWorld);
    vec3 lit = color * (uAmbient + uLightColor * sun * 1.6);
    gl_FragColor = vec4(haze(lit, vWorld), 1.0);
    #include <colorspace_fragment>
  }
`;
const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // 只跟著相機轉、不跟著相機移動：天空永遠以你為中心。.xyww ＝把它推到最遠的地方
    gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
  }
`;
const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vDir;
  ${COMMON}
  void main() {
    vec3 dir = normalize(vDir);
    float cloud;
    vec3 color = skyColor(dir, cloud);
    // 星星
    vec2 starUv = vec2(atan(dir.z, dir.x) * 180.0, asin(clamp(dir.y, -1.0, 1.0)) * 180.0);
    vec2 cell = floor(starUv);
    float twinkle = 0.75 + 0.25 * sin(uTime * 2.0 + hash(cell) * 40.0);
    float star = step(0.985, hash(cell + 3.0)) * smoothstep(0.35, 0.0, length(fract(starUv) - 0.5)) * twinkle;
    color += vec3(0.9, 0.92, 1.0) * star * uNight * smoothstep(0.03, 0.25, dir.y) * (1.0 - cloud);
    // 太陽和月亮的圓盤
    color = mix(color, vec3(1.0, 0.96, 0.86), smoothstep(0.99972, 0.99982, dot(dir, uSunDir)) * uSunVisible);
    color = mix(color, vec3(0.96, 0.95, 0.88), smoothstep(0.99962, 0.99972, dot(dir, uMoonDir)) * uMoonVisible);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;
const WATER_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  varying vec4 vClip;
  uniform sampler2D uReflection;
  uniform float uReflectionOn;
  ${COMMON}
  float ripple(vec2 p) {
    #ifdef LITE
      return 1.3 * fbm(p * 0.07 + vec2(uTime * 0.04, uTime * 0.025));
    #else
      return fbm(p * 0.05 + vec2(uTime * 0.035, uTime * 0.02)) + 0.5 * fbm(p * 0.17 - vec2(uTime * 0.05, -uTime * 0.04));
    #endif
  }
  // 雨點打在水面上的一圈圈漣漪：把水面切成一格一格，每格有一個不斷往外擴散的圓
  float rainRing(vec2 p) {
    vec2 cell = floor(p);
    vec2 inCell = fract(p) - 0.5 - (vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5) * 0.5;
    float age = fract(uTime * 0.8 + hash(cell)); //                    0 剛落下 → 1 散掉了
    float edge = abs(length(inCell) - age * 0.42); //                  離那一圈有多遠
    return smoothstep(0.035, 0.0, edge) * (1.0 - age);
  }
  void main() {
    vec3 view = cameraPosition - vWorld;
    float dist = length(view);
    view /= dist;
    // 水波：看水面的高低差，決定倒影往哪邊偏
    float e = 1.2;
    float calm = 1.0 / (1.0 + dist * 0.0035); // 遠處的水波看不出來
    float here = ripple(vWorld.xz);
    vec2 wave = vec2(ripple(vWorld.xz + vec2(e, 0.0)) - here, ripple(vWorld.xz + vec2(0.0, e)) - here) * 2.0 * calm;
    float rings = 0.0;
    if (uRain > 0.01) {
      // 只有近處看得出一圈一圈；遠處的雨點太小，改成整片水面變得比較霧
      rings = (rainRing(vWorld.xz * 0.9) + rainRing(vWorld.xz * 1.7 + 4.3)) * uRain * (1.0 - smoothstep(18.0, 70.0, dist));
      wave += vec2(rings) * 0.35;
    }
    vec3 n = normalize(vec3(wave.x * 5.0, 1.0, wave.y * 5.0));
    vec3 mirrored;
    if (uReflectionOn > 0.5) {
      // 有畫倒影：這個點在畫面上的位置，就是它在倒影圖上的位置
      vec2 uv = vClip.xy / vClip.w * 0.5 + 0.5 + wave * vec2(0.05, 0.16);
      mirrored = texture2D(uReflection, clamp(uv, 0.001, 0.999)).rgb;
    } else {
      // 沒畫倒影（最省的模式）：只映出天空
      vec3 r = reflect(-view, n);
      float cloud;
      mirrored = skyColor(vec3(r.x, abs(r.y), r.z), cloud);
    }
    // 正著往下看：看到水的顏色；斜斜看過去：幾乎全是倒影
    float fresnel = 0.30 + 0.70 * pow(1.0 - max(view.y, 0.0), 4.0);
    #ifdef LITE
      float shade = 1.0; // 輕量版：水面不算山的影子（江面佔畫面很大一塊，每個點多查兩次圖不划算）
    #else
      float shade = sunlit(vWorld);
    #endif
    vec3 color = mix(uWaterColor * (uAmbient + uLightColor * 0.4 * shade), mirrored * 0.94, fresnel);
    // 下雨時遠處的倒影被雨點打糊，往霧的顏色靠
    color = mix(color, uHazeColor * 0.85, uRain * 0.35 * smoothstep(20.0, 400.0, dist));
    color += rings * 0.07 * (uAmbient + uLightColor);
    // 波光：太陽（或月亮）在水面上碎成一片亮點
    float glint = pow(max(dot(reflect(-view, n), uLightDir), 0.0), 240.0);
    color += uLightColor * glint * 0.7 * shade;
    gl_FragColor = vec4(haze(color, vWorld), 1.0);
    #include <colorspace_fragment>
  }
`;

const COLOR_KEYS = { zenith: 'uZenith', horizon: 'uHorizon', haze: 'uHazeColor', glow: 'uGlowColor', ambient: 'uAmbient', water: 'uWaterColor', cloud: 'uCloudColor' };
const MIRROR_LAYER = 5; // 畫倒影時只畫這一層的東西（山和天空），鏡中人、文字牌那些不用倒映
const _a = new THREE.Color();
const _b = new THREE.Color();
const _size = new THREE.Vector2();

export class Lijiang {
  // lite: true ＝輕量版（給頭盔）：地形格數減半、倒影解析度比較低、雜訊少疊一層
  // reflect: false ＝完全不畫山的倒影，水面只映出天空（最省）
  constructor(scene, { lite = false, reflect = true } = {}) {
    this.lite = lite;
    this.reflect = reflect;
    // 目前的狀態（測試和除錯用）：night 0 白天 → 1 深夜；兩個仰角的單位是弧度，負的＝在地平線下
    this.night = 0;
    this.sunElevation = 0;
    this.moonElevation = 0;

    this.rain = 0; //         0 沒下雨 → 1 下雨
    this.reflections = []; // 倒影圖：電腦上一張；戴頭盔時左右眼各一張
    this.views = []; //       這一格的倒影是替哪幾台相機畫的
    const U = (this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, //   太陽在哪個方向
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uLightDir: { value: new THREE.Vector3(0, 1, 0) }, // 現在照亮大地的光從哪來（白天是太陽，晚上是月亮）
      uLightColor: { value: new THREE.Color() },
      uAmbient: { value: new THREE.Color() },
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uHazeColor: { value: new THREE.Color() },
      uGlowColor: { value: new THREE.Color() },
      uCloudColor: { value: new THREE.Color() },
      uWaterColor: { value: new THREE.Color() },
      uGlow: { value: 0 }, //        太陽那一側的霧有多亮
      uNight: { value: 0 }, //       0 白天 → 1 深夜
      uSunVisible: { value: 1 },
      uMoonVisible: { value: 0 },
      uHazeDensity: { value: 0.0002 }, // 空氣透視：每公尺淡掉多少
      uMistAmount: { value: 0.5 }, //     江霧有多濃
      uMistHeight: { value: 70 }, //      江霧大概多高（公尺）
      uWaterY: { value: WATER_Y },
      uMirror: { value: 1 }, //           1 ＝正常畫；-1 ＝正在畫倒影
      uReflection: { value: null },
      uReflectionOn: { value: reflect ? 1 : 0 },
      uRain: { value: 0 }, //             0 沒下雨 → 1 下雨
      uShadowMap: { value: null }, //     山的影子圖（一疊）
      uShadowOn: { value: 1 },
      uShadowLayer: { value: 0 }, //      現在的時間落在第幾張影子圖（帶小數：在兩張之間）
      uShadowLayers: { value: 1 },
    });
    const defines = lite ? { OCTAVES: 3, LITE: 1 } : { OCTAVES: 4 };
    const material = (vertexShader, fragmentShader, options = {}) =>
      new THREE.ShaderMaterial({ uniforms: U, defines, vertexShader, fragmentShader, ...options });

    // 畫的順序是「由近到遠」：石台 → 山 → 江面 → 天空。後面的只需要畫沒被前面擋住的地方，比較省
    // 天空：一顆把你包在裡面的球
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material(SKY_VERTEX, SKY_FRAGMENT, { side: THREE.DoubleSide, depthWrite: false }));
    this.sky.renderOrder = -7;

    // 江面：一大片平面。水面以下的地形都不畫，所以岸邊線就是「地形剛好碰到水面」的地方
    const W = LOOK.worldSize;
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(W * 3, W * 3).rotateX(-Math.PI / 2), material(VERTEX, WATER_FRAGMENT));
    this.water.position.y = WATER_Y;
    this.water.renderOrder = -8;

    // 地形：把高度圖拉成立體的山
    const N = lite ? LOOK.liteGrid : LOOK.grid;
    const heights = buildHeights(N);
    this.heights = heights;
    this.grid = N;
    const geometry = new THREE.PlaneGeometry(W, W, N - 1, N - 1).rotateX(-Math.PI / 2);
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) position.setY(i, heights[i]);
    geometry.computeVertexNormals();
    this.terrain = new THREE.Mesh(geometry, material(TERRAIN_VERTEX, TERRAIN_FRAGMENT, { side: THREE.DoubleSide }));
    this.terrain.renderOrder = -9;

    // 石台：上窄下寬的圓柱，下半截泡在水裡。它不用倒映（你站在它上面，看不到它自己的倒影）
    const depth = LOOK.standHeight + 1.5;
    this.platform = new THREE.Mesh(new THREE.CylinderGeometry(LOOK.platformRadius, LOOK.platformRadius + 0.5, depth, 72), material(VERTEX, PLATFORM_FRAGMENT));
    this.platform.position.y = FLOOR_Y - depth / 2;
    this.platform.renderOrder = -10;

    for (const mesh of [this.sky, this.water, this.terrain, this.platform]) {
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    this.sky.layers.enable(MIRROR_LAYER);
    this.terrain.layers.enable(MIRROR_LAYER);

    // 山的影子、江邊的樹、空中的小東西
    this.setupShadows();
    this.trees = createTrees({
      count: lite ? LOOK.liteTrees : LOOK.trees,
      heightAt: (x, z) => this.heightAt(x, z),
      riverX,
      noise: fbm2,
      waterY: WATER_Y,
      uniforms: U,
      defines,
      common: COMMON,
    });
    this.trees.renderOrder = -8.5; // 畫在山的後面、江面的前面
    if (!lite) this.trees.layers.enable(MIRROR_LAYER); // 完整版：樹也有倒影
    scene.add(this.trees);
    this.air = new Air(scene, {
      uniforms: U,
      defines,
      common: COMMON,
      lite,
      floorY: FLOOR_Y,
      waterY: WATER_Y,
      counts: { fireflies: lite ? LOOK.liteFireflies : LOOK.fireflies, rainDrops: lite ? LOOK.liteRainDrops : LOOK.rainDrops },
    });

    // 倒影：用一台「對水面鏡射的相機」把山和天空畫到一張圖上，江面再拿這張圖來貼（見下面的 prepare）
    this.mirrorCamera = new THREE.PerspectiveCamera();
    this.mirrorCamera.matrixAutoUpdate = false;
    this.mirrorCamera.matrixWorldAutoUpdate = false;
    this.mirrorCamera.layers.set(MIRROR_LAYER);
    this.flip = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * WATER_Y, 0);
    // 畫江面之前，換上「現在這隻眼睛」的那張倒影圖
    this.water.onBeforeRender = (renderer, currentScene, camera) => {
      const reflection = this.reflections[Math.max(0, this.views.indexOf(camera))];
      if (reflection) U.uReflection.value = reflection.texture;
    };

    this.update(12, 0);
  }

  // 每一格在畫正式畫面「之前」呼叫一次：先把倒影畫好。
  // （一定要在之前畫完：頭盔的顯示晶片很怕畫到一半跑去畫別張圖，會慢非常多）
  prepare(renderer, scene, camera) {
    const U = this.uniforms;
    const xr = renderer.xr;
    const presenting = xr.isPresenting;
    // 螢火蟲的光點要知道畫面有幾個像素高，才算得出該畫多大
    if (presenting) _size.set(0, xr.getCamera().cameras[0]?.viewport.w ?? 1000);
    else renderer.getDrawingBufferSize(_size);
    this.air.update(this.night, this.rain, _size.y);
    this.workOnShadows(presenting ? 2.5 : 6); // 影子圖還沒算完的話，每一格撥幾毫秒繼續算
    if (!this.reflect) return;
    // 戴頭盔時左右眼各一台相機；電腦上就是那一台
    this.views = presenting ? xr.getCamera().cameras : [camera];
    if (!presenting) camera.updateMatrixWorld();

    const target = renderer.getRenderTarget();
    const xrEnabled = xr.enabled;
    xr.enabled = false; // 畫倒影這幾遍不要被頭盔的雙眼模式接手
    U.uMirror.value = -1;
    const mirror = this.mirrorCamera;
    this.views.forEach((view, i) => {
      mirror.projectionMatrix.copy(view.projectionMatrix);
      mirror.projectionMatrixInverse.copy(view.projectionMatrixInverse);
      mirror.matrixWorld.multiplyMatrices(this.flip, presenting ? view.matrix : view.matrixWorld);
      mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();

      // 倒影圖的大小跟著畫面走（戴頭盔時是一隻眼睛的畫面）
      if (presenting) _size.set(view.viewport.z, view.viewport.w);
      else renderer.getDrawingBufferSize(_size);
      let scale = LOOK.reflectionScale;
      if (this.lite) scale = Math.min(scale, LOOK.liteReflection / _size.x);
      const width = Math.max(4, Math.round(_size.x * scale));
      const height = Math.max(4, Math.round(_size.y * scale));
      const reflection = (this.reflections[i] ??= new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType }));
      if (reflection.width !== width || reflection.height !== height) reflection.setSize(width, height);

      renderer.setRenderTarget(reflection);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, mirror);
    });
    U.uMirror.value = 1;
    xr.enabled = xrEnabled;
    renderer.setRenderTarget(target);
  }

  // 高度圖上 (x, z) 這個位置的地有多高（在格子之間就取附近四格的平均）
  heightAt(x, z) {
    const N = this.grid;
    const fx = THREE.MathUtils.clamp((x / LOOK.worldSize + 0.5) * (N - 1), 0, N - 1.001);
    const fz = THREE.MathUtils.clamp((z / LOOK.worldSize + 0.5) * (N - 1), 0, N - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const k = iz * N + ix;
    const H = this.heights;
    return lerp(lerp(H[k], H[k + 1], fx - ix), lerp(H[k + N], H[k + N + 1], fx - ix), fz - iz);
  }

  // ───────── 山的影子 ─────────
  // 做法：一天切成好幾個時刻，每個時刻算一張「影子圖」——圖上每一格記著那塊地照不照得到光。
  // 怎麼算一格：從那塊地往太陽的方向一步一步走出去，如果路上有山比「光線這時候的高度」還高，就是被擋住了。
  // 地形不會動，所以每張只要算一次。全部算完要一點時間，所以分散在很多格畫面裡慢慢算（workOnShadows），
  // 先算現在這個時間附近的；還沒算到的那幾張先當作「沒有影子」。
  setupShadows() {
    const S = (this.shadowSize = this.lite ? LOOK.liteShadowSize : LOOK.shadowSize);
    const layers = (this.shadowLayers = this.lite ? LOOK.liteShadowLayers : LOOK.shadowLayers);
    // 把高度圖縮成跟影子圖一樣大（水面以下當作水面：江面也會被山的影子蓋到）
    const low = (this.shadowHeights = new Float32Array(S * S));
    let highest = 0;
    for (let iz = 0; iz < S; iz++) {
      for (let ix = 0; ix < S; ix++) {
        const h = Math.max(this.heightAt((ix / (S - 1) - 0.5) * LOOK.worldSize, (iz / (S - 1) - 0.5) * LOOK.worldSize), WATER_Y);
        low[iz * S + ix] = h;
        highest = Math.max(highest, h);
      }
    }
    this.shadowTop = highest;
    this.shadowData = new Uint8Array(S * S * layers).fill(255); // 255 ＝照得到
    const map = new THREE.DataArrayTexture(this.shadowData, S, S, layers);
    map.format = THREE.RedFormat;
    map.type = THREE.UnsignedByteType;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    this.shadowMap = map;
    this.uniforms.uShadowMap.value = map;
    this.uniforms.uShadowLayers.value = layers;
    this.shadowDone = new Array(layers).fill(false);
    this.shadowJob = null; // 正在算哪一張、算到第幾列
    this.shadowsReady = false;
  }

  // 繼續算影子圖，最多花 budget 毫秒就先停，下一格再接著算
  workOnShadows(budget) {
    if (this.shadowsReady) return;
    const S = this.shadowSize;
    const layers = this.shadowLayers;
    const heights = this.shadowHeights;
    const cell = LOOK.worldSize / (S - 1); // 影子圖一格是幾公尺
    const start = performance.now();
    while (performance.now() - start < budget) {
      if (!this.shadowJob) {
        // 挑下一張：離現在的時間最近、還沒算過的
        const now = this.uniforms.uShadowLayer.value;
        let best = -1;
        let bestGap = Infinity;
        for (let i = 0; i < layers; i++) {
          if (this.shadowDone[i]) continue;
          const gap = Math.min(Math.abs(i - now), layers - Math.abs(i - now)) - (i >= now ? 0.25 : 0); // 一樣近的話先算後面那張
          if (gap < bestGap) [best, bestGap] = [i, gap];
        }
        if (best < 0) {
          this.shadowsReady = true;
          return;
        }
        // 這一張代表幾點：光從哪個方位來、有多高
        const hours = (best / layers) * 24;
        const [dx, dz] = angleToDirection(hourAngle(hours));
        const elevation = Math.max(Math.abs(Math.sin(((hours - 6) / 12) * Math.PI)) * LOOK.sunMaxElevation, LOOK.shadowMinElevation);
        this.shadowJob = { layer: best, row: 0, dx, dz, rise: Math.tan(THREE.MathUtils.degToRad(elevation)) * cell };
      }
      const job = this.shadowJob;
      const out = job.layer * S * S;
      // 一次算一整列
      for (let ix = 0, iz = job.row; ix < S; ix++) {
        const from = heights[iz * S + ix] + 1.5;
        let blocked = 0;
        for (let step = 1; step < 96; step++) {
          const ray = from + job.rise * step; // 光線走到這一步時的高度
          if (ray > this.shadowTop) break; //    已經比最高的山還高，不可能再被擋
          const px = Math.round(ix + job.dx * step);
          const pz = Math.round(iz + job.dz * step);
          if (px < 0 || pz < 0 || px >= S || pz >= S) break;
          const over = (heights[pz * S + px] - ray) / (step * cell * LOOK.shadowSoft); // 山比光線高出多少（剛好擦過＝影子的邊，比較淡）
          if (over > blocked) {
            blocked = over;
            if (blocked >= 1) break;
          }
        }
        this.shadowData[out + iz * S + ix] = 255 * (1 - Math.min(blocked, 1));
      }
      if (++job.row >= S) {
        this.shadowDone[job.layer] = true;
        this.shadowMap.addLayerUpdate(job.layer); // 只把剛算好的這一張送進顯示卡
        this.shadowMap.needsUpdate = true;
        this.shadowJob = null;
      }
    }
  }

  // hours：世界時間（0–24）；dt：離上一格過了幾秒（讓雲和水波動起來）；rain：0 沒下雨 → 1 下雨
  update(hours, dt = 0, rain = 0) {
    const U = this.uniforms;
    U.uTime.value += dt;
    hours = ((hours % 24) + 24) % 24;
    this.rain = rain;
    U.uRain.value = rain;
    U.uShadowLayer.value = (hours / 24) * this.shadowLayers;
    // 現在落在哪兩個時辰之間
    const at = hours / 2;
    const from = LIGHTS[Math.floor(at) % 12];
    const to = LIGHTS[(Math.floor(at) + 1) % 12];
    const t = smoothstep(at % 1, 0, 1);
    for (const [key, uniform] of Object.entries(COLOR_KEYS)) U[uniform].value.copy(_a.set(from[key])).lerp(_b.set(to[key]), t);
    // 下雨：江霧更濃、遠山更淡（煙雨灕江）
    U.uMistAmount.value = lerp(from.mist, to.mist, t) * (1 + 1.5 * rain);
    U.uHazeDensity.value = 0.00013 * lerp(from.far, to.far, t) * (1 + 2.4 * rain);

    // 太陽有多高：-1（子時，在腳下最深處）→ 0（卯、酉，地平線）→ 1（午時，最高）
    const height = Math.sin(((hours - 6) / 12) * Math.PI);
    const maxElevation = THREE.MathUtils.degToRad(LOOK.sunMaxElevation);
    this.sunElevation = height * maxElevation;
    this.moonElevation = -height * maxElevation;
    const [dx, dz] = angleToDirection(hourAngle(hours)); // 現在這個時間在哪個方位
    const flat = Math.cos(this.sunElevation);
    U.uSunDir.value.set(dx * flat, Math.sin(this.sunElevation), dz * flat);
    U.uMoonDir.value.set(dx * flat, Math.sin(this.moonElevation), dz * flat);
    const sunUp = height > 0;
    U.uLightDir.value.copy(sunUp ? U.uSunDir.value : U.uMoonDir.value);
    // 日月剛好在地平線時，直射光淡到沒有，所以換太陽／月亮當光源的那一刻看不出來
    const strength = smoothstep(Math.abs(height), 0.0, 0.22) * (sunUp ? 1 : 0.38) * (1 - 0.65 * rain); // 下雨時雲把直射光擋掉大半
    U.uLightColor.value.copy(_a.set(from.light)).lerp(_b.set(to.light), t).multiplyScalar(strength);
    this.night = 1 - smoothstep(height, -0.25, 0.05);
    U.uNight.value = this.night;
    U.uSunVisible.value = smoothstep(height, -0.12, 0.0) * (1 - rain);
    U.uMoonVisible.value = smoothstep(-height, -0.12, 0.0) * (1 - rain);
    U.uGlow.value = (0.35 + 0.65 * Math.exp(-((height / 0.35) ** 2))) * (1 - 0.5 * rain); // 日出日落時，太陽那一側的霧特別亮
  }
}
