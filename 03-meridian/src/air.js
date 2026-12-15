// 空中的小東西：夜裡的螢火蟲、白天飛過的白鷺、下雨時的雨絲。
// 它們讓場景「活」起來——山水本身不會動，有東西在飛、在閃、在落，才像真的站在江邊。
// 三樣都只用很少的點和三角形，位置在顯示卡上用時間算出來，所以幾乎不花力氣。
import * as THREE from 'three';

// ───────── 外觀：想改什麼先改這裡 ─────────
const LOOK = {
  // 螢火蟲
  fireflyNear: 2.4, //    離你最近多遠（公尺）。太近會飛到臉上
  fireflyFar: 17, //      最遠多遠
  fireflyTop: 3.6, //     最高飛到比石台高多少
  fireflySize: 0.075, //  每隻的光暈有多大（公尺）
  fireflyColor: 0xffe880, // 暖黃色
  // 白鷺：一群一群繞著你飛。每一群：[繞的半徑, 飛多高, 幾隻, 方向（1 逆時針、-1 順時針）, 從哪個角度出發]
  flocks: [
    [36, 7, 4, 1, 0.6],
    [110, 22, 3, -1, 3.4],
  ],
  egretSpeed: 8.5, //     每秒飛幾公尺
  egretSize: 1.35, //     放大幾倍（1 ＝翼展約 1.5 公尺。放大一點遠遠的才看得到）
  // 雨絲
  rainRange: 13, //       你周圍多遠以內有雨絲（公尺）。更遠的雨用霧來表現
  rainTop: 13, //         雨從多高落下
  rainSpeed: 12, //       每秒落幾公尺
  rainLength: 0.5, //     每條雨絲多長
  rainOpacity: 0.32,
};

// uniforms、defines、common ＝跟山水共用的時間、光線、霧。floorY ＝石台檯面的高度，waterY ＝水面的高度
export class Air {
  constructor(scene, { uniforms, defines, common, lite, floorY, waterY, counts }) {
    this.uniforms = { ...uniforms, uViewHeight: { value: 800 } }; // uViewHeight ＝畫面有幾個像素高（算光點大小用）
    this.fireflies = this.makeFireflies(counts.fireflies, floorY, common, defines);
    this.egrets = this.makeEgrets(common, defines);
    this.rain = this.makeRain(counts.rainDrops, waterY, common, defines);
    for (const thing of [this.fireflies, this.egrets, this.rain]) {
      thing.frustumCulled = false;
      scene.add(thing);
    }
  }

  // 螢火蟲：一堆會發光的點，各自繞著自己的位置慢慢飄，一明一滅
  makeFireflies(count, floorY, common, defines) {
    let seed = 5;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const far = LOOK.fireflyNear + (LOOK.fireflyFar - LOOK.fireflyNear) * Math.pow(random(), 1.6); // 近的多、遠的少
      positions.set([Math.cos(angle) * far, floorY + 0.25 + random() * LOOK.fireflyTop, Math.sin(angle) * far], i * 3);
      seeds[i] = random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uColor: { value: new THREE.Color(LOOK.fireflyColor) } },
      defines,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uViewHeight;
        varying float vGlow;
        ${common}
        void main() {
          float t = uTime * 0.32 + aSeed * 40.0;
          vec3 p = position + vec3(sin(t * 1.3 + aSeed * 9.0), 0.45 * sin(t * 1.9 + aSeed * 5.0), cos(t * 1.1 + aSeed * 7.0)) * 0.9;
          vec4 view = viewMatrix * vec4(p, 1.0);
          // 一明一滅，每隻的節奏不一樣。天黑才出來，下雨就躲起來
          float blink = smoothstep(0.15, 0.9, sin(uTime * (1.1 + aSeed) + aSeed * 60.0) * 0.5 + 0.5);
          vGlow = blink * uNight * (1.0 - uRain);
          gl_Position = projectionMatrix * view;
          // 越遠的點越小（跟真的東西一樣）
          gl_PointSize = clamp(${LOOK.fireflySize.toFixed(3)} * projectionMatrix[1][1] * uViewHeight * 0.5 / max(-view.z, 0.1), 1.5, 64.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vGlow;
        void main() {
          float glow = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); // 中心最亮、往外淡掉的圓
          gl_FragColor = vec4(uColor * glow * glow * vGlow * 1.6, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 3;
    return points;
  }

  // 白鷺：每隻是幾個白色三角形（身體＋兩片翅膀），翅膀尖會上下拍。整群排成人字形繞著你飛
  makeEgrets(common, defines) {
    // 一隻鳥的形狀（公尺）：[x 左右, z 前後, 這個點是翅膀的多外面（0 ＝身體不動，1 ＝翅膀尖拍最大）]
    const wing = (s) => [
      [s * 0.05, -0.12, 0], [s * 0.05, 0.14, 0], [s * 0.4, 0.12, 0.45],
      [s * 0.05, -0.12, 0], [s * 0.4, 0.12, 0.45], [s * 0.4, -0.08, 0.45],
      [s * 0.4, -0.08, 0.45], [s * 0.4, 0.12, 0.45], [s * 0.74, 0.07, 1],
    ];
    const shape = [
      [0, -0.55, 0], [-0.06, 0, 0], [0.06, 0, 0], // 脖子和嘴（往前伸）
      [-0.06, 0, 0], [0.06, 0, 0], [0, 0.5, 0], //   身體和往後伸的腳
      ...wing(-1), ...wing(1),
    ];
    const positions = [];
    const wings = [];
    const paths = []; //   繞的半徑、高度、現在的角度、方向
    const places = []; //  在隊伍裡的位置：往外偏多少、高多少、落後多少、拍翅膀的節奏
    for (const [radius, height, count, direction, start] of LOOK.flocks) {
      for (let i = 0; i < count; i++) {
        const row = Math.ceil(i / 2); // 人字形：第 0 隻帶頭，後面一左一右
        const sideways = (i % 2 === 0 ? 1 : -1) * row * 1.7;
        for (const [x, z, flap] of shape) {
          positions.push(x * LOOK.egretSize, 0, z * LOOK.egretSize);
          wings.push(flap);
          paths.push(radius, height, start, direction);
          places.push(sideways, row * 0.25, row * 2.1, i * 1.9 + radius);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aWing', new THREE.Float32BufferAttribute(wings, 1));
    geometry.setAttribute('aPath', new THREE.Float32BufferAttribute(paths, 4));
    geometry.setAttribute('aPlace', new THREE.Float32BufferAttribute(places, 4));
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      defines,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aWing;
        attribute vec4 aPath;
        attribute vec4 aPlace;
        varying vec3 vWorld;
        ${common}
        void main() {
          // 這隻鳥現在繞到哪個角度了
          float angle = aPath.z + aPath.w * (uTime * ${LOOK.egretSpeed.toFixed(1)} - aPlace.z) / aPath.x;
          vec2 out2 = vec2(cos(angle), sin(angle)); //                往外的方向
          vec2 ahead = vec2(-sin(angle), cos(angle)) * aPath.w; //    往前飛的方向
          float radius = aPath.x + aPlace.x;
          vec3 centre = vec3(out2.x * radius, aPath.y + aPlace.y + 0.6 * sin(uTime * 0.4 + aPlace.w), out2.y * radius);
          // 拍翅膀：翅膀尖上下動，身體不動
          float flap = sin(uTime * 5.0 + aPlace.w);
          float lift = aWing * (flap * 0.34 + 0.1);
          vec3 world = centre + vec3(out2.x * position.x + ahead.x * position.z, lift, out2.y * position.x + ahead.y * position.z);
          vWorld = world;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
          if (uNight > 0.55) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // 天黑就回巢（移到畫面外）
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        ${common}
        void main() {
          vec3 lit = vec3(0.93, 0.93, 0.9) * (uAmbient * 1.25 + uLightColor * 0.85);
          gl_FragColor = vec4(haze(lit, vWorld), 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    return new THREE.Mesh(geometry, material);
  }

  // 雨絲：很多條短短的直線，一直往下掉，掉到水面就從上面再來一次
  makeRain(count, waterY, common, defines) {
    let seed = 11;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const drops = new Float32Array(count * 2 * 4); // 每條兩個點；每個點：x、z、起始高度、亂數
    const ends = new Float32Array(count * 2); //      0 ＝下端、1 ＝上端
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const far = 0.6 + (LOOK.rainRange - 0.6) * Math.sqrt(random());
      const drop = [Math.cos(angle) * far, Math.sin(angle) * far, random() * LOOK.rainTop, random()];
      drops.set(drop, i * 8);
      drops.set(drop, i * 8 + 4);
      ends[i * 2 + 1] = 1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3)); // 位置在著色器裡算，這裡只是佔位
    geometry.setAttribute('aDrop', new THREE.BufferAttribute(drops, 4));
    geometry.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      defines,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aDrop;
        attribute float aEnd;
        varying float vFade;
        ${common}
        void main() {
          float top = ${LOOK.rainTop.toFixed(1)};
          float y = mod(aDrop.z - uTime * ${LOOK.rainSpeed.toFixed(1)} * (0.85 + 0.3 * aDrop.w), top);
          vec3 world = vec3(cameraPosition.x + aDrop.x, ${waterY.toFixed(3)} + y + aEnd * ${LOOK.rainLength.toFixed(2)}, cameraPosition.z + aDrop.y);
          world.x += aEnd * 0.04; // 雨絲稍微斜一點
          vFade = 0.5 + 0.5 * aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vFade;
        ${common}
        void main() {
          gl_FragColor = vec4(uHazeColor * 0.9 + 0.22, ${LOOK.rainOpacity.toFixed(2)} * uRain * vFade);
          #include <colorspace_fragment>
        }
      `,
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.renderOrder = 2;
    return lines;
  }

  // 每一格呼叫：night ＝ 0 白天 → 1 深夜；rain ＝ 0 沒下 → 1 下雨；viewHeight ＝畫面幾個像素高
  update(night, rain, viewHeight) {
    this.uniforms.uViewHeight.value = viewHeight;
    // 看不到的時候整個不畫，連算都不用算
    this.fireflies.visible = night > 0.02 && rain < 0.98;
    this.egrets.visible = night < 0.6;
    this.rain.visible = rain > 0.01;
  }
}
