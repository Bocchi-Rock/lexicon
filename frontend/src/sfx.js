import { getCookies, setCookie } from "./cookies.js";

let audioCtx = null;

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

function playNoise(ctx, { duration = 0.08, filterFreq = 1400, q = 1.2, gain = 0.08, start = 0 } = {}) {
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
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(filterFreq, t);
  filter.Q.setValueAtTime(q, t);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);

  src.connect(filter).connect(amp).connect(ctx.destination);
  src.start(t);
  src.stop(t + duration);
}

function playTone(ctx, { freq = 440, endFreq = null, type = "sine", duration = 0.14, gain = 0.06, start = 0 } = {}) {
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);

  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);

  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration);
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
      playTone(ctx, { freq: 140, endFreq: 75, type: "triangle", duration: 0.18, gain: 0.09 });
      playNoise(ctx, { duration: 0.22, filterFreq: 1100, q: 0.9, gain: 0.09, start: 0.05 });
      break;
    case "pageTurn":
      playNoise(ctx, { duration: 0.11, filterFreq: 1700, q: 1.1, gain: 0.075 });
      break;
    case "rapidTurn":
      for (let i = 0; i < 5; i++) {
        playNoise(ctx, { duration: 0.055, filterFreq: 1600 + i * 160, q: 1.3, gain: 0.055, start: i * 0.042 });
      }
      break;
    case "erase":
      playNoise(ctx, { duration: 0.18, filterFreq: 900, q: 0.8, gain: 0.07 });
      break;
    case "restore":
      [523.25, 659.25, 783.99, 987.77].forEach((freq, i) => {
        playTone(ctx, { freq, type: "triangle", duration: 0.24, gain: 0.045, start: i * 0.055 });
      });
      break;
    case "starOn":
      playTone(ctx, { freq: 784, endFreq: 1046.5, type: "sine", duration: 0.16, gain: 0.05 });
      break;
    case "starOff":
      playTone(ctx, { freq: 523.25, endFreq: 392, type: "sine", duration: 0.14, gain: 0.035 });
      break;
    case "lookup":
      playTone(ctx, { freq: 587.33, type: "triangle", duration: 0.1, gain: 0.045 });
      playTone(ctx, { freq: 880, type: "sine", duration: 0.16, gain: 0.04, start: 0.055 });
      break;
    case "charge":
      playTone(ctx, { freq: 180, endFreq: 420, type: "sawtooth", duration: 0.55, gain: 0.022 });
      break;
    case "toast":
      playNoise(ctx, { duration: 0.08, filterFreq: 2100, q: 1.5, gain: 0.04 });
      break;
    default:
      break;
  }
}
