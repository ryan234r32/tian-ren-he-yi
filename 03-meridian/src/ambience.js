// 環境音：江水聲、風聲、鳥叫、夜裡的蟲鳴、雨聲。
// 全部是用程式「合成」出來的，沒有用到任何音檔——
//   水、風、雨：先做一段沙沙的雜訊（像收音機沒對到台），再用濾波器只留下某一段音高，聽起來就像水或風
//   鳥、蟲：用很單純的音（正弦波），讓音高快速滑動、音量一開一關
// 瀏覽器規定使用者按過一下才能出聲，所以要等 start() 被呼叫（按進入按鈕時）才會開始。

// ───────── 聲音大小：想改什麼先改這裡（0 ＝關掉那一種聲音）─────────
const MIX = {
  water: 0.5, //    江水的低沉流動聲
  lapping: 0.16, // 水拍石台的聲音
  wind: 0.2, //     風聲
  birds: 0.12, //   鳥叫（白天，清晨最多）
  insects: 0.05, // 蟲鳴（夜裡）
  rain: 0.55, //    雨聲
};

export class Ambience {
  // volume：總音量（0–1）
  constructor({ volume = 0.6 } = {}) {
    this.volume = volume;
    this.context = null; // 還沒按過，不能建立
    this.nextBird = 2; //   再過幾秒叫下一聲鳥
    this.nextMix = 0; //    再過幾秒調一次各種聲音的音量
    this.state = { day: 1, rain: 0, hours: 12 };
  }

  // 第一次呼叫時建立所有聲音；之後呼叫只是「繼續播」
  start() {
    if (this.context) {
      this.context.resume();
      return;
    }
    const AudioContext = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContext) return; // 這個瀏覽器不能合成聲音，就安靜
    const ctx = (this.context = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    // 一段 4 秒的雜訊，循環播放，所有「沙沙類」的聲音都從它來
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // 把亂數稍微平滑一下（低的聲音多一點），比較像自然界的聲音，不會刺耳
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      data[i] = last * 7 + (Math.random() * 2 - 1) * 0.25;
    }
    // 一條「雜訊 → 濾波器 → 音量」的聲音。type ＝濾波器種類，frequency ＝留下哪個音高附近，q ＝留得多窄
    const noiseVoice = (type, frequency, q, offset) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master);
      source.start(0, offset); // 每條從雜訊的不同位置開始播，才不會聽起來一模一樣
      return { filter, gain };
    };
    // 一個很慢的「搖擺器」：讓某個數值（音量或音高）自己慢慢忽大忽小。speed ＝每秒搖幾次，depth ＝搖多大
    const sway = (param, speed, depth) => {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = speed;
      const amount = ctx.createGain();
      amount.gain.value = depth;
      lfo.connect(amount).connect(param);
      lfo.start();
    };

    this.water = noiseVoice('lowpass', 420, 0.4, 0);
    sway(this.water.filter.frequency, 0.07, 110);
    this.lapping = noiseVoice('bandpass', 1300, 1.2, 1.3);
    this.lapWave = ctx.createGain(); // 一波一波：音量大約每 4 秒起伏一次
    this.lapping.gain.disconnect();
    this.lapping.gain.connect(this.lapWave).connect(this.master);
    this.lapWave.gain.value = 0.5;
    sway(this.lapWave.gain, 0.23, 0.5);
    this.wind = noiseVoice('bandpass', 380, 0.7, 2.1);
    sway(this.wind.filter.frequency, 0.05, 160);
    this.windGust = ctx.createGain();
    this.wind.gain.disconnect();
    this.wind.gain.connect(this.windGust).connect(this.master);
    this.windGust.gain.value = 0.6;
    sway(this.windGust.gain, 0.031, 0.4);
    this.rain = noiseVoice('highpass', 1700, 0.3, 3.0);

    // 蟲鳴：一個高音，音量很快地一開一關（每秒幾十次），就會變成「唧——」的聲音
    const insect = ctx.createOscillator();
    insect.frequency.value = 4300;
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    sway(chop.gain, 34, 0.5);
    this.insects = ctx.createGain();
    this.insects.gain.value = 0;
    const phrase = ctx.createGain(); // 叫一陣、停一陣
    phrase.gain.value = 0.5;
    sway(phrase.gain, 0.19, 0.5);
    insect.connect(chop).connect(phrase).connect(this.insects).connect(this.master);
    insect.start();

    this.update(this.state, 0);
  }

  // 暫停（離開頭盔模式時）
  stop() {
    this.context?.suspend();
  }

  // 一聲鳥叫：兩到五個很短的音，每個音的音高快速往上或往下滑
  chirp() {
    const ctx = this.context;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8; // 隨機從偏左或偏右傳來
    const out = ctx.createGain();
    out.gain.value = MIX.birds * (0.4 + 0.6 * Math.random());
    pan.connect(out).connect(this.master);
    const base = 2300 + Math.random() * 2000;
    const notes = 2 + Math.floor(Math.random() * 4);
    const gap = 0.09 + Math.random() * 0.09;
    let time = ctx.currentTime + 0.05;
    for (let i = 0; i < notes; i++) {
      const tone = ctx.createOscillator();
      const envelope = ctx.createGain();
      const from = base * (0.9 + 0.3 * Math.random());
      tone.frequency.setValueAtTime(from, time);
      tone.frequency.exponentialRampToValueAtTime(from * (Math.random() < 0.6 ? 1.35 : 0.75), time + gap * 0.7);
      envelope.gain.setValueAtTime(0, time);
      envelope.gain.linearRampToValueAtTime(1, time + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.001, time + gap * 0.8);
      tone.connect(envelope).connect(pan);
      tone.start(time);
      tone.stop(time + gap);
      time += gap;
    }
    setTimeout(() => out.disconnect(), 3000); // 叫完把線拔掉，不然會越積越多
  }

  // 每一格呼叫。day：1 白天 → 0 深夜；rain：0 沒下雨 → 1 下雨；hours：現在幾點（清晨鳥叫得最勤）
  update({ day, rain, hours }, dt) {
    this.state = { day, rain, hours };
    if (!this.context || this.context.state !== 'running') return;
    this.nextBird -= dt;
    this.nextMix -= dt;
    if (this.nextMix <= 0) this.mix(day, rain);
    // 鳥：白天、沒下雨才叫。清晨（5–8 點）幾乎每兩三秒一聲，其他時候比較稀
    if (this.nextBird <= 0) {
      const dawn = hours > 5 && hours < 8.5;
      if (day > 0.5 && rain < 0.4 && MIX.birds > 0) this.chirp();
      this.nextBird = (dawn ? 1.5 : 4) + Math.random() * (dawn ? 3 : 7);
    }
  }

  // 依白天黑夜和雨勢，調整各種聲音的音量。每 0.3 秒調一次就夠了（不用每一格都調，展一整天下來比較不佔資源）
  mix(day, rain) {
    this.nextMix = 0.3;
    const now = this.context.currentTime;
    const set = (voice, value) => voice.gain.gain.setTargetAtTime(value, now, 0.6); // 0.6 ＝大約花一秒滑到新的音量，不會突然跳
    set(this.water, MIX.water * (0.8 + 0.2 * rain));
    set(this.lapping, MIX.lapping);
    set(this.wind, MIX.wind * (0.7 + 0.3 * (1 - day) + 0.8 * rain));
    set(this.rain, MIX.rain * rain);
    this.insects.gain.setTargetAtTime(MIX.insects * (1 - day) * (1 - rain), now, 0.6);

  }
}
