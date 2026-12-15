// 資料：十二時辰、十二經絡、五行
// 這個檔案只有「資料」和幾個小換算，沒有畫面。想改顏色、改經絡走向都在這裡。
//
// 提醒：這是把經絡時辰（子午流注）當成文化意象做的藝術作品，
// 經絡走向是風格化的示意，不是精確的穴位圖，也不是醫療資訊。（穴道的資料在 acupoints.js）

// ───────── 五行：名字和顏色 ─────────
export const ELEMENTS = {
  wood: { name: '木', color: 0x5fd068 }, //  綠
  fire: { name: '火', color: 0xff6a3d }, //  紅橙
  earth: { name: '土', color: 0xf2c14e }, // 金黃
  metal: { name: '金', color: 0xf2f4ff }, // 白
  water: { name: '水', color: 0x4aa8ff }, // 藍
};

// ───────── 十二時辰（順序很重要：第 0 個是子時） ─────────
// branch 地支、range 現實時間、meridian 當值的經絡、key 經絡代號、element 五行
export const SHICHEN = [
  { branch: '子', range: '23–01', meridian: '膽經', key: 'GB', element: 'wood' },
  { branch: '丑', range: '01–03', meridian: '肝經', key: 'LR', element: 'wood' },
  { branch: '寅', range: '03–05', meridian: '肺經', key: 'LU', element: 'metal' },
  { branch: '卯', range: '05–07', meridian: '大腸經', key: 'LI', element: 'metal' },
  { branch: '辰', range: '07–09', meridian: '胃經', key: 'ST', element: 'earth' },
  { branch: '巳', range: '09–11', meridian: '脾經', key: 'SP', element: 'earth' },
  { branch: '午', range: '11–13', meridian: '心經', key: 'HT', element: 'fire' },
  { branch: '未', range: '13–15', meridian: '小腸經', key: 'SI', element: 'fire' },
  { branch: '申', range: '15–17', meridian: '膀胱經', key: 'BL', element: 'water' },
  { branch: '酉', range: '17–19', meridian: '腎經', key: 'KI', element: 'water' },
  { branch: '戌', range: '19–21', meridian: '心包經', key: 'PC', element: 'fire' },
  { branch: '亥', range: '21–23', meridian: '三焦經', key: 'TE', element: 'fire' },
];

// 每根手指上走的是哪條經絡（數字＝上面 SHICHEN 的第幾個）
export const FINGER_MERIDIANS = {
  thumb: [2], //   拇指：肺經
  index: [3], //   食指：大腸經
  middle: [10], // 中指：心包經
  ring: [11], //   無名指：三焦經
  pinky: [6, 7], // 小指：心經、小腸經
};

// ───────── 小換算 ─────────
const wrap = (value, size) => ((value % size) + size) % size;

// 世界時間（0–24 小時）→ 現在是第幾個時辰。子時是 23 點到 1 點，所以要先加 1 小時再除以 2
export function dutyIndex(hours) {
  return Math.floor(wrap(hours + 1, 24) / 2);
}

// 第 i 個時辰的正中間是幾點（子＝0 點、午＝12 點）
export const centerHour = (index) => index * 2;

// 時辰盤的方位：午在正前方（-z），子在正後方（+z），從上往下看是順時針排列。
// 回傳的角度：0 ＝正前方，正的角度往右手邊（+x）轉。
// （跟傳統「上南下北、左東右西」的方位一樣：卯在左、酉在右）
export function hourAngle(hours) {
  return ((hours - 12) / 24) * Math.PI * 2;
}
export const sectorAngle = (index) => hourAngle(centerHour(index));

// 角度 → 地面上的方向（x, z）
export const angleToDirection = (angle) => [Math.sin(angle), -Math.cos(angle)];

// 從圓心往 (dx, dz) 這個方向看過去，是哪一格時辰
export function sectorFromDirection(dx, dz) {
  const angle = Math.atan2(dx, -dz);
  return wrap(Math.round(angle / (Math.PI / 6)) + 6, 12);
}

// ───────── 十二經絡在身上怎麼走 ─────────
// 每條經絡是一串「錨點」，從起點排到終點（氣血流動的方向）。錨點有四種寫法：
//   ['L', 部位A, 部位B, t, [外, 上, 前]]  在 A 到 B 的連線上取一點（t=0 在 A、t=1 在 B），再往旁邊偏一點
//   ['P', 部位, [外, 上, 前]]            某個部位再偏一點
//   ['H', [外, 上, 前]]                  頭上的點（跟著頭轉）
//   ['T', 手指]                          指尖（有追蹤到手指就用真的指尖）
// 偏移的單位是公尺（以身高約 172 公分為準，程式會依身高縮放）：
//   外＝遠離身體中線、上＝往上、前＝往身體正面
// 部位名稱：neck 頸根、hipC 骨盆中心、shoulder 肩、elbow 肘、wrist 腕、hipJ 髖關節、knee 膝、ankle 踝、toe 腳尖
export const PATHS = {
  // 肺經：胸外上 → 手臂內側拇指側 → 拇指
  LU: [
    ['L', 'neck', 'shoulder', 0.75, [0, -0.06, 0.09]],
    ['L', 'shoulder', 'elbow', 0.35, [0, 0, 0.045]],
    ['L', 'shoulder', 'elbow', 1.0, [0.012, 0, 0.04]],
    ['L', 'elbow', 'wrist', 0.5, [0.016, 0, 0.034]],
    ['L', 'elbow', 'wrist', 1.0, [0.02, 0, 0.028]],
    ['T', 'thumb'],
  ],
  // 大腸經：食指 → 手臂外側拇指側 → 肩 → 頸 → 鼻旁
  LI: [
    ['T', 'index'],
    ['L', 'elbow', 'wrist', 1.0, [0.03, 0, 0.004]],
    ['L', 'elbow', 'wrist', 0.5, [0.04, 0, 0.004]],
    ['L', 'shoulder', 'elbow', 1.0, [0.045, 0, 0.004]],
    ['L', 'shoulder', 'elbow', 0.4, [0.046, 0, 0.01]],
    ['P', 'shoulder', [0.02, 0.04, 0]],
    ['L', 'neck', 'headC', 0.35, [0.05, 0, 0.04]],
    ['H', [0.026, -0.03, 0.1]],
  ],
  // 胃經：眼下 → 頸 → 胸腹正面 → 大腿前 → 小腿前 → 第二趾
  ST: [
    ['H', [0.03, 0.0, 0.1]],
    ['H', [0.047, -0.07, 0.083]],
    ['L', 'neck', 'headC', 0.3, [0.035, 0, 0.06]],
    ['L', 'neck', 'hipC', 0.15, [0.09, 0, 0.1]],
    ['L', 'neck', 'hipC', 0.5, [0.06, 0, 0.105]],
    ['L', 'neck', 'hipC', 0.85, [0.05, 0, 0.1]],
    ['L', 'hipJ', 'knee', 0.15, [0.02, 0, 0.07]],
    ['L', 'hipJ', 'knee', 0.6, [0.03, 0, 0.065]],
    ['L', 'hipJ', 'knee', 1.0, [0.03, 0, 0.055]],
    ['L', 'knee', 'ankle', 0.3, [0.03, 0, 0.045]],
    ['L', 'knee', 'ankle', 0.7, [0.025, 0, 0.04]],
    ['L', 'ankle', 'toe', 0.3, [0.005, 0.02, 0]],
    ['P', 'toe', [0.005, 0, 0]],
  ],
  // 脾經：大拇趾 → 腿內側前緣 → 腹 → 胸側
  SP: [
    ['P', 'toe', [-0.025, 0, 0]],
    ['L', 'ankle', 'toe', 0.2, [-0.03, 0, 0]],
    ['L', 'knee', 'ankle', 0.75, [-0.04, 0, 0.015]],
    ['L', 'knee', 'ankle', 0.2, [-0.045, 0, 0.02]],
    ['L', 'hipJ', 'knee', 0.6, [-0.05, 0, 0.04]],
    ['L', 'hipJ', 'knee', 0.1, [-0.02, 0, 0.065]],
    ['L', 'neck', 'hipC', 0.8, [0.11, 0, 0.085]],
    ['L', 'neck', 'hipC', 0.4, [0.15, 0, 0.06]],
    ['L', 'neck', 'hipC', 0.25, [0.165, 0, 0.02]],
  ],
  // 心經：腋下 → 手臂內側小指側 → 小指
  HT: [
    ['P', 'shoulder', [-0.02, -0.08, 0]],
    ['L', 'shoulder', 'elbow', 0.5, [-0.036, 0, 0.004]],
    ['L', 'shoulder', 'elbow', 1.0, [-0.036, 0, 0.006]],
    ['L', 'elbow', 'wrist', 0.5, [-0.03, 0, 0.01]],
    ['L', 'elbow', 'wrist', 1.0, [-0.026, 0, 0.01]],
    ['T', 'pinky'],
  ],
  // 小腸經：小指 → 手臂外側小指側 → 肩胛 → 臉頰 → 耳前
  SI: [
    ['T', 'pinky'],
    ['L', 'elbow', 'wrist', 1.0, [-0.02, 0, -0.02]],
    ['L', 'elbow', 'wrist', 0.5, [-0.02, 0, -0.03]],
    ['L', 'shoulder', 'elbow', 1.0, [-0.015, 0, -0.04]],
    ['L', 'shoulder', 'elbow', 0.4, [0.002, 0, -0.045]],
    ['P', 'shoulder', [-0.02, 0, -0.06]],
    ['L', 'neck', 'shoulder', 0.5, [0, -0.06, -0.09]],
    ['L', 'neck', 'headC', 0.3, [0.045, 0, -0.02]],
    ['H', [0.075, -0.03, 0.06]],
    ['H', [0.1, 0, 0.01]],
  ],
  // 膀胱經：內眼角 → 頭頂 → 背部脊柱旁 → 腿後 → 小趾
  BL: [
    ['H', [0.015, 0.02, 0.1]],
    ['H', [0.02, 0.09, 0.06]],
    ['H', [0.025, 0.105, -0.01]],
    ['H', [0.025, 0.04, -0.1]],
    ['L', 'neck', 'headC', 0.2, [0.03, 0, -0.06]],
    ['L', 'neck', 'hipC', 0.2, [0.04, 0, -0.1]],
    ['L', 'neck', 'hipC', 0.5, [0.04, 0, -0.105]],
    ['L', 'neck', 'hipC', 0.9, [0.04, 0, -0.1]],
    ['L', 'hipJ', 'knee', 0.1, [0, 0, -0.08]],
    ['L', 'hipJ', 'knee', 0.55, [0, 0, -0.065]],
    ['L', 'hipJ', 'knee', 1.0, [0, 0, -0.05]],
    ['L', 'knee', 'ankle', 0.4, [0, 0, -0.055]],
    ['L', 'knee', 'ankle', 0.95, [0.03, 0, -0.03]],
    ['L', 'ankle', 'toe', 0.5, [0.04, 0, 0]],
    ['P', 'toe', [0.04, 0, -0.01]],
  ],
  // 腎經：腳底 → 腿內側後緣 → 腹 → 胸
  KI: [
    ['L', 'ankle', 'toe', 0.6, [0, -0.03, 0]],
    ['P', 'ankle', [-0.035, 0, -0.02]],
    ['L', 'knee', 'ankle', 0.5, [-0.035, 0, -0.03]],
    ['L', 'hipJ', 'knee', 1.0, [-0.045, 0, -0.03]],
    ['L', 'hipJ', 'knee', 0.4, [-0.055, 0, -0.01]],
    ['L', 'neck', 'hipC', 0.95, [0.015, 0, 0.1]],
    ['L', 'neck', 'hipC', 0.6, [0.015, 0, 0.108]],
    ['L', 'neck', 'hipC', 0.3, [0.04, 0, 0.105]],
    ['L', 'neck', 'hipC', 0.08, [0.045, 0, 0.09]],
  ],
  // 心包經：胸 → 手臂內側正中 → 中指
  PC: [
    ['L', 'neck', 'hipC', 0.2, [0.12, 0, 0.09]],
    ['L', 'shoulder', 'elbow', 0.3, [-0.02, 0, 0.035]],
    ['L', 'shoulder', 'elbow', 1.0, [-0.01, 0, 0.04]],
    ['L', 'elbow', 'wrist', 0.5, [-0.005, 0, 0.035]],
    ['L', 'elbow', 'wrist', 1.0, [0, 0, 0.03]],
    ['T', 'middle'],
  ],
  // 三焦經：無名指 → 手臂外側正中 → 肩 → 耳後 → 眉梢
  TE: [
    ['T', 'ring'],
    ['L', 'elbow', 'wrist', 1.0, [0.002, 0, -0.03]],
    ['L', 'elbow', 'wrist', 0.5, [0.01, 0, -0.035]],
    ['L', 'shoulder', 'elbow', 1.0, [0.02, 0, -0.04]],
    ['L', 'shoulder', 'elbow', 0.4, [0.035, 0, -0.03]],
    ['P', 'shoulder', [0.01, 0.035, -0.03]],
    ['L', 'neck', 'headC', 0.35, [0.055, 0, -0.02]],
    ['H', [0.095, -0.01, -0.04]],
    ['H', [0.1, 0.05, -0.01]],
    ['H', [0.075, 0.045, 0.075]],
  ],
  // 膽經：外眼角 → 頭側 → 軀幹側面 → 腿外側 → 第四趾
  GB: [
    ['H', [0.07, 0.02, 0.08]],
    ['H', [0.1, 0.06, 0]],
    ['H', [0.07, 0.05, -0.08]],
    ['P', 'shoulder', [-0.07, 0.05, -0.02]],
    ['L', 'neck', 'hipC', 0.3, [0.17, 0, 0]],
    ['L', 'neck', 'hipC', 0.65, [0.165, 0, 0.02]],
    ['P', 'hipJ', [0.07, 0.02, -0.02]],
    ['L', 'hipJ', 'knee', 0.5, [0.065, 0, 0]],
    ['L', 'hipJ', 'knee', 1.0, [0.055, 0, 0]],
    ['L', 'knee', 'ankle', 0.15, [0.05, 0, 0.01]],
    ['L', 'knee', 'ankle', 0.7, [0.045, 0, 0]],
    ['L', 'ankle', 'toe', 0.4, [0.03, 0.015, 0]],
    ['P', 'toe', [0.025, 0, 0]],
  ],
  // 肝經：大拇趾 → 腿內側正中 → 鼠蹊 → 脅肋
  LR: [
    ['P', 'toe', [-0.02, 0.01, -0.01]],
    ['L', 'ankle', 'toe', 0.35, [-0.02, 0.025, 0]],
    ['L', 'knee', 'ankle', 0.6, [-0.04, 0, 0]],
    ['L', 'hipJ', 'knee', 1.0, [-0.05, 0, -0.01]],
    ['L', 'hipJ', 'knee', 0.4, [-0.06, 0, 0.02]],
    ['L', 'hipJ', 'knee', 0.0, [-0.03, 0.02, 0.06]],
    ['L', 'neck', 'hipC', 0.75, [0.12, 0, 0.075]],
    ['L', 'neck', 'hipC', 0.5, [0.12, 0, 0.085]],
  ],
};
