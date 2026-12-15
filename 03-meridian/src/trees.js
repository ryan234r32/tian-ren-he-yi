// 江邊的樹和竹叢。
// 做法：不畫立體的樹（幾千棵立體的樹頭盔跑不動），而是先用 canvas 畫四張「樹的小圖」，
//       再把小圖一張張立在地上、永遠轉向你。遠遠看分不出來是平面的，卻省非常多。
// 有了樹，才看得出山有多大：一棵樹十幾公尺，山是它的二三十倍高。
import * as THREE from 'three';

// ───────── 外觀：想改什麼先改這裡 ─────────
const LOOK = {
  reach: 2600, //        離你多遠以內才種樹（公尺）。更遠的地方反正看不清楚
  bankStart: 168, //     離江心多遠才開始有樹（再近就是水和沙洲）
  bankBamboo: 270, //    離江心這麼近的地方，種的大多是竹叢（灕江邊的鳳尾竹）
  maxHeight: 26, //      比水面高超過這麼多（公尺）的地方不種（那已經是山上了，山上的樹用顏色畫）
  maxSlope: 7, //        太陡的地方不種
  clumping: 0.46, //     0–1：越大，樹越是一叢一叢的、中間留越多空地
};
// 四種樹：[小圖的編號, 最窄, 最寬, 最矮, 最高]（公尺）
const KINDS = {
  broadleaf: [0, 9, 15, 10, 16], // 圓圓的闊葉樹
  bamboo: [1, 9, 14, 11, 16], //   竹叢：從根部往外彎成一把扇子
  tall: [2, 5, 7, 14, 20], //      瘦高的樹
  bush: [3, 5, 9, 3, 5], //        矮灌木
};
const CELL = 256; // 每張小圖的大小

// 用 canvas 畫出四張樹的小圖，排成一排
function paintTrees() {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 4;
  canvas.height = CELL;
  const ctx = canvas.getContext('2d');
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const between = (a, b) => a + (b - a) * random();
  // 一團樹葉：很多個深深淺淺的圓疊在一起，越上面越亮（被天光照到）
  const leaves = (x0, cx, cy, rx, ry, count, size, hue) => {
    const blobs = [];
    for (let i = 0; i < count; i++) {
      const angle = between(0, Math.PI * 2);
      const far = Math.sqrt(random());
      blobs.push({ x: cx + Math.cos(angle) * rx * far, y: cy + Math.sin(angle) * ry * far, r: between(size * 0.6, size * 1.3) });
    }
    blobs.sort((a, b) => b.y - a.y); // 先畫下面的，上面的蓋在它上面
    for (const blob of blobs) {
      const up = 1 - (blob.y - (cy - ry)) / (2 * ry); // 0 最下面 → 1 最上面
      ctx.fillStyle = `hsl(${hue + between(-12, 12)}, ${between(30, 45)}%, ${12 + 20 * up + between(-3, 4)}%)`;
      ctx.beginPath();
      ctx.arc(x0 + blob.x, blob.y, blob.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const trunk = (x0, top, width) => {
    ctx.strokeStyle = 'hsl(28, 22%, 14%)';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0 + CELL / 2, CELL);
    ctx.lineTo(x0 + CELL / 2 + 4, top);
    ctx.stroke();
  };

  // 0：闊葉樹
  trunk(0, 150, 12);
  leaves(0, 128, 108, 100, 88, 90, 24, 100);
  // 1：竹叢——很多根竹子從同一個地方長出來，越往上越往外彎，上半段掛滿細細的葉子
  for (let i = 0; i < 34; i++) {
    const lean = between(-1, 1);
    const baseX = CELL + 128 + lean * 14;
    const tipX = CELL + 128 + lean * between(70, 118);
    const tipY = between(14, 80) + Math.abs(lean) * 50;
    const bendX = CELL + 128 + lean * 26;
    ctx.strokeStyle = `hsl(${between(70, 95)}, 32%, ${between(13, 22)}%)`;
    ctx.lineWidth = between(2, 3.5);
    ctx.beginPath();
    ctx.moveTo(baseX, CELL);
    ctx.quadraticCurveTo(bendX, 110, tipX, tipY);
    ctx.stroke();
    for (let j = 0; j < 22; j++) {
      const t = between(0.38, 1);
      const x = (1 - t) * (1 - t) * baseX + 2 * (1 - t) * t * bendX + t * t * tipX;
      const y = (1 - t) * (1 - t) * CELL + 2 * (1 - t) * t * 110 + t * t * tipY;
      ctx.fillStyle = `hsl(${between(72, 100)}, ${between(32, 46)}%, ${between(15, 34) * (0.75 + 0.35 * t)}%)`;
      ctx.beginPath();
      ctx.ellipse(x + between(-9, 9), y + between(-7, 9), between(6, 11), between(3, 5), between(-0.9, 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 2：瘦高的樹
  trunk(CELL * 2, 190, 9);
  leaves(CELL * 2, 128, 112, 48, 104, 70, 17, 112);
  // 3：矮灌木
  leaves(CELL * 3, 128, 196, 108, 52, 60, 20, 92);
  return canvas;
}

// heightAt(x, z) ＝那個位置的地有多高；riverX(z) ＝江心在哪；noise(x, y) ＝平滑的亂數（決定哪裡是樹叢、哪裡是空地）
// uniforms、defines、common ＝跟山水共用的光線、霧的設定和著色器片段，樹才會跟著時辰變色、被霧蓋住
export function createTrees({ count, heightAt, riverX, noise, waterY, uniforms, defines, common }) {
  let seed = 99;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const between = (a, b) => a + (b - a) * random();

  const roots = new Float32Array(count * 3); //   每棵樹的根在哪
  const looks = new Float32Array(count * 4); //   寬、高、用第幾張小圖、顏色深淺
  let planted = 0;
  for (let attempt = 0; attempt < count * 60 && planted < count; attempt++) {
    // 越靠江邊種得越密
    const z = between(-LOOK.reach, LOOK.reach);
    const away = LOOK.bankStart + Math.pow(random(), 2.4) * 1700; // 離江心多遠
    const x = riverX(z) + (random() < 0.5 ? -away : away);
    if (Math.hypot(x, z) > LOOK.reach) continue;
    const ground = heightAt(x, z);
    const above = ground - waterY;
    if (above < 1.2 || above > LOOK.maxHeight) continue;
    const slope = Math.abs(heightAt(x + 12, z) - heightAt(x - 12, z)) + Math.abs(heightAt(x, z + 12) - heightAt(x, z - 12));
    if (slope > LOOK.maxSlope) continue;
    const nearBank = away < LOOK.bankBamboo;
    // 岸邊幾乎種滿；離岸遠的地方一叢一叢的，中間留給田
    if (!nearBank && noise(x / 170 + 31, z / 170 + 17) < LOOK.clumping) continue;

    const pick = random();
    let kind;
    if (nearBank) kind = pick < 0.62 ? KINDS.bamboo : pick < 0.8 ? KINDS.broadleaf : KINDS.bush;
    else kind = pick < 0.5 ? KINDS.broadleaf : pick < 0.74 ? KINDS.tall : pick < 0.93 ? KINDS.bush : KINDS.bamboo;
    roots.set([x, ground - 0.3, z], planted * 3);
    looks.set([between(kind[1], kind[2]), between(kind[3], kind[4]), kind[0], between(0.72, 1.18)], planted * 4);
    planted++;
  }

  // 一張立著的長方形（底邊在地上），重複用 planted 次
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(card.getIndex());
  geometry.setAttribute('position', card.getAttribute('position'));
  geometry.setAttribute('uv', card.getAttribute('uv'));
  geometry.setAttribute('aRoot', new THREE.InstancedBufferAttribute(roots, 3));
  geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(looks, 4));
  geometry.instanceCount = planted;

  const map = new THREE.CanvasTexture(paintTrees());
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uTreeMap: { value: map } },
    defines,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aRoot;
      attribute vec4 aLook;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec2 vShade; // x ＝顏色深淺，y ＝有沒有被山的影子蓋住
      ${common}
      void main() {
        // 讓這張小圖的正面永遠朝著你（只繞著直立的軸轉，所以樹不會躺下來）
        vec2 toYou = cameraPosition.xz - aRoot.xz;
        vec2 side = normalize(vec2(toYou.y, -toYou.x));
        float sway = sin(uTime * 1.1 + aRoot.x * 0.7) * 0.012 * position.y * aLook.y; // 樹梢被風吹得輕輕晃
        float across = position.x * aLook.x + sway;
        vec3 world = aRoot + vec3(side.x * across, position.y * aLook.y, side.y * across);
        vWorld = world;
        vUv = vec2((uv.x + aLook.z) / 4.0, uv.y);
        vShade = vec2(aLook.w, sunlit(aRoot));
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTreeMap;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec2 vShade;
      ${common}
      void main() {
        vec4 tree = texture2D(uTreeMap, vUv);
        if (tree.a < 0.5) discard; // 小圖上透明的地方不畫
        vec3 lit = tree.rgb * vShade.x * (uAmbient * 1.15 + uLightColor * (0.35 + 0.75 * vShade.y));
        gl_FragColor = vec4(haze(lit, vWorld), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.userData.planted = planted; // 實際種了幾棵（測試用）
  return mesh;
}
