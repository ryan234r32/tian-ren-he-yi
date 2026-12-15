// 共用：進入頭盔模式
// 負責偵測「這台裝置能不能進 VR／混合實境」、顯示按鈕、按下後開始。
// 作品二、三都用這個檔案。

// 用法：
//   const xr = setupXR({ renderer, prefer: 'immersive-ar', button, hint, readyText: '按下按鈕開始' });
//   xr.mode     → 實際用的模式（'immersive-ar' 混合實境 / 'immersive-vr' 純 VR / null 沒有頭盔）
//   xr.enter()  → 進入頭盔模式
export function setupXR({ renderer, prefer = 'immersive-ar', button, hint, readyText, optionalFeatures = [] }) {
  const xr = { mode: null, enter };

  async function detect() {
    if (!navigator.xr) return;
    const order = prefer === 'immersive-ar' ? ['immersive-ar', 'immersive-vr'] : ['immersive-vr', 'immersive-ar'];
    for (const mode of order) {
      if (await navigator.xr.isSessionSupported(mode)) {
        xr.mode = mode;
        break;
      }
    }
    if (xr.mode && button) {
      button.hidden = false;
      if (hint && readyText) hint.textContent = readyText;
    }
  }

  async function enter() {
    const session = await navigator.xr.requestSession(xr.mode, {
      requiredFeatures: ['local-floor'], // 以地板為高度 0
      optionalFeatures: ['hand-tracking', ...optionalFeatures], // 徒手追蹤
    });
    renderer.xr.setReferenceSpaceType('local-floor');
    await renderer.xr.setSession(session);
  }

  button?.addEventListener('click', () =>
    enter().catch((error) => {
      if (hint) hint.textContent = `進不去：${error.message}`;
    }),
  );
  xr.ready = detect();
  return xr;
}
