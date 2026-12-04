/* =========================================================
 *  Zero-MP3 Web Audio Evening Soundscape (Saltline-inspired)
 *  Soft dusk breeze + subtle Japanese evening cicada shimmer
 *  + spatial commuter train rail clack synced to train distance
 * ========================================================= */

export function createAmbientAudio() {
  let ctx = null;
  let master = null;
  let trainGain = null;
  let rainGain = null;
  let targetRain = 0;
  let enabled = false;
  let clackTimer = 0;

  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.0001;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);

    // 1. Soft evening city breeze (filtered pink noise)
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2) * 1.4;
    }
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windFilt = ctx.createBiquadFilter();
    windFilt.type = 'lowpass';
    windFilt.frequency.value = 420;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.22;
    windSrc.connect(windFilt).connect(windGain).connect(master);
    windSrc.start();

    // 2. Distant Japanese evening higurashi cicada shimmer (very subtle)
    const cicOsc = ctx.createOscillator();
    cicOsc.type = 'sine';
    cicOsc.frequency.value = 3950;
    const cicLfo = ctx.createOscillator();
    cicLfo.frequency.value = 7.5;
    const cicLfoG = ctx.createGain();
    cicLfoG.gain.value = 180;
    cicLfo.connect(cicLfoG).connect(cicOsc.frequency);
    const cicGain = ctx.createGain();
    cicGain.gain.value = 0.009;
    cicOsc.connect(cicGain).connect(master);
    cicOsc.start();
    cicLfo.start();

    // 3. Commuter train rumble bed (modulated by real distance to train!)
    const tSrc = ctx.createBufferSource();
    tSrc.buffer = buf;
    tSrc.loop = true;
    const tFilt = ctx.createBiquadFilter();
    tFilt.type = 'bandpass';
    tFilt.frequency.value = 140;
    tFilt.Q.value = 1.2;
    trainGain = ctx.createGain();
    trainGain.gain.value = 0.0;
    tSrc.connect(tFilt).connect(trainGain).connect(master);
    tSrc.start();

    // 4. Procedural Tokyo rain patter bed (synced to real-time Weather!)
    const rSrc = ctx.createBufferSource();
    rSrc.buffer = buf;
    rSrc.loop = true;
    const rHp = ctx.createBiquadFilter();
    rHp.type = 'highpass';
    rHp.frequency.value = 1100;
    const rLp = ctx.createBiquadFilter();
    rLp.type = 'lowpass';
    rLp.frequency.value = 6200;
    rainGain = ctx.createGain();
    rainGain.gain.value = targetRain * 0.34;
    rSrc.connect(rHp).connect(rLp).connect(rainGain).connect(master);
    rSrc.start();
  }

  function playRailClack(vol) {
    if (!ctx || !enabled || vol < 0.015) return;
    const now = ctx.currentTime;
    for (const delay of [0, 0.14]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115, now + delay);
      osc.frequency.exponentialRampToValueAtTime(48, now + delay + 0.06);
      g.gain.setValueAtTime(vol * 0.35, now + delay);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.08);
      osc.connect(g).connect(master);
      osc.start(now + delay);
      osc.stop(now + delay + 0.09);
    }
  }

  function setEnabled(on) {
    enabled = on;
    if (on) {
      init();
      if (ctx.state === 'suspended') ctx.resume();
      master.gain.setTargetAtTime(0.75, ctx.currentTime, 0.25);
    } else if (ctx && master) {
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
    }
  }

  function update(dt, trainDist, trainVisible) {
    if (!ctx || !enabled || !trainGain) return;
    const prox = trainVisible ? Math.max(0, 1 - trainDist / 145) : 0;
    const level = prox * prox * 0.42;
    trainGain.gain.setTargetAtTime(level, ctx.currentTime, 0.12);

    if (prox > 0.15) {
      clackTimer += dt;
      if (clackTimer > 0.72) {
        clackTimer = 0;
        playRailClack(level);
      }
    }
  }

  function setRainLevel(level) {
    targetRain = Math.max(0, Math.min(1, level));
    if (ctx && rainGain) {
      rainGain.gain.setTargetAtTime(targetRain * 0.34, ctx.currentTime, 0.25);
    }
  }

  function playKonbiniChime() {
    if (!ctx || !enabled || !master) return;
    const now = ctx.currentTime;
    // Iconic Japanese convenience store entrance melody
    const notes = [740, 587.3, 440, 587.3, 659.3, 880];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      g.gain.setValueAtTime(0.0001, now + i * 0.16);
      g.gain.linearRampToValueAtTime(0.22, now + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.32);
      osc.connect(g).connect(master);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.34);
    });
  }

  function playRegisterBeep() {
    if (!ctx || !enabled || !master) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1760, now);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  return { setEnabled, setRainLevel, playKonbiniChime, playRegisterBeep, update, isEnabled: () => enabled };
}
