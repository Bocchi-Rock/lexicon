import { getCookies, setCookie } from "./cookies.js";

let audioCtx = null;
let chargeNodes = [];

function getCtx() {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) audioCtx = new AudioContextClass();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

export function isSfxEnabled() {
  if (typeof document === "undefined") return true;
  return getCookies().sfx !== "0";
}

export function setSfxEnabled(enabled) {
  setCookie("sfx", enabled ? "1" : "0");
}

function playNoise(ctx, { duration = 0.08, filterType = "bandpass", filterFreq = 1400, endFreq = null, q = 1.2, gain = 0.08, start = 0 } = {}) {
  const t = ctx.currentTime + start;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, t);
  if (endFreq) filter.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
  filter.Q.setValueAtTime(q, t);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);

  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(t);
  src.stop(t + duration);
  return src;
}

function playTone(ctx, { freq = 440, endFreq = null, type = "sine", duration = 0.14, gain = 0.06, start = 0, filterFreq = null, filterEnd = null } = {}) {
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);

  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);

  if (filterFreq) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(filterFreq, t);
    if (filterEnd) filter.frequency.exponentialRampToValueAtTime(filterEnd, t + duration);
    osc.connect(filter).connect(amp).connect(ctx.destination);
  } else {
    osc.connect(amp).connect(ctx.destination);
  }

  osc.start(t);
  osc.stop(t + duration);
  return osc;
}

/**
 * Immediately silence an in-progress hold-to-jump radiation charge.
 */
export function stopChargeSfx() {
  for (const node of chargeNodes) {
    try {
      node.stop();
    } catch {
      // already stopped
    }
  }
  chargeNodes = [];
}

/**
 * Play a lightweight procedural sound effect for notebook interactions.
 */
export function playSfx(name) {
  if (!isSfxEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;

  switch (name) {
    case "coverOpen":
      playTone(ctx, { freq: 135, endFreq: 68, type: "triangle", duration: 0.22, gain: 0.1 });
      playNoise(ctx, { duration: 0.26, filterFreq: 950, endFreq: 1650, q: 0.9, gain: 0.095, start: 0.04 });
      break;
    case "pageTurn":
      playNoise(ctx, { duration: 0.1, filterFreq: 1400, endFreq: 2300, q: 1.1, gain: 0.07 });
      playNoise(ctx, { duration: 0.07, filterFreq: 2400, q: 1.5, gain: 0.035, start: 0.03 });
      break;
    case "rapidTurn":
      stopChargeSfx();
      playTone(ctx, { freq: 520, endFreq: 140, type: "triangle", duration: 0.16, gain: 0.075 });
      [0, 0.038, 0.074, 0.108, 0.14, 0.172].forEach((offset, i) => {
        playNoise(ctx, { duration: 0.048, filterFreq: 1500 + i * 220, q: 1.4, gain: 0.06, start: offset });
      });
      break;
    case "eraserPick":
      playTone(ctx, { freq: 340, endFreq: 480, type: "sine", duration: 0.08, gain: 0.035 });
      break;
    case "erase":
      // 4 rhythmic rubber-on-paper rub strokes matching the 0.7s rub-out animation
      [
        { at: 0, f1: 720, f2: 1180, g: 0.09 },
        { at: 0.14, f1: 1100, f2: 680, g: 0.095 },
        { at: 0.28, f1: 740, f2: 1220, g: 0.09 },
        { at: 0.42, f1: 1050, f2: 520, g: 0.08 },
      ].forEach(({ at, f1, f2, g }) => {
        playNoise(ctx, { duration: 0.12, filterFreq: f1, endFreq: f2, q: 1.1, gain: g, start: at });
      });
      // soft paper-dust sweep at the end
      playNoise(ctx, { duration: 0.14, filterType: "highpass", filterFreq: 2100, endFreq: 3200, q: 0.8, gain: 0.035, start: 0.52 });
      break;
    case "restore":
      [523.25, 659.25, 783.99, 987.77, 1318.5].forEach((freq, i) => {
        playTone(ctx, { freq, type: "triangle", duration: 0.28, gain: 0.042, start: i * 0.05 });
      });
      break;
    case "starOn":
      playTone(ctx, { freq: 784, endFreq: 1046.5, type: "sine", duration: 0.16, gain: 0.05 });
      playTone(ctx, { freq: 1567.98, type: "sine", duration: 0.14, gain: 0.025, start: 0.04 });
      break;
    case "starOff":
      playTone(ctx, { freq: 523.25, endFreq: 392, type: "sine", duration: 0.14, gain: 0.035 });
      break;
    case "lookup":
      playNoise(ctx, { duration: 0.025, filterFreq: 2800, q: 2.0, gain: 0.04 });
      playTone(ctx, { freq: 587.33, type: "triangle", duration: 0.11, gain: 0.045, start: 0.02 });
      playTone(ctx, { freq: 880, type: "sine", duration: 0.18, gain: 0.04, start: 0.07 });
      break;
    case "charge": {
      stopChargeSfx();
      // Nuclear radiation collector: rising sub/plasma core + accelerating Geiger crackles
      const core = playTone(ctx, {
        freq: 68, endFreq: 150, type: "triangle", duration: 0.68, gain: 0.055,
      });
      const swellA = playTone(ctx, {
        freq: 145, endFreq: 560, type: "sawtooth", duration: 0.68, gain: 0.032,
        filterFreq: 380, filterEnd: 2600,
      });
      const swellB = playTone(ctx, {
        freq: 149, endFreq: 572, type: "sawtooth", duration: 0.68, gain: 0.028,
        filterFreq: 380, filterEnd: 2600,
      });
      chargeNodes.push(core, swellA, swellB);

      const tickTimes = [0.02, 0.11, 0.19, 0.26, 0.32, 0.375, 0.425, 0.47, 0.51, 0.545, 0.578, 0.61, 0.64];
      tickTimes.forEach((at, idx) => {
        const tick = playNoise(ctx, {
          duration: 0.018,
          filterType: "highpass",
          filterFreq: 2400 + idx * 210,
          q: 2.2,
          gain: 0.032 + idx * 0.0025,
          start: at,
        });
        chargeNodes.push(tick);
      });
      break;
    }
    case "toast":
      playNoise(ctx, { duration: 0.075, filterFreq: 2100, q: 1.5, gain: 0.038 });
      break;
    default:
      break;
  }
}
