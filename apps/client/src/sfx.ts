// Synthesized sound effects (Web Audio), so there are no audio files to ship.
const MUTE_KEY = 'jihad.muted';
let ctx: AudioContext | null = null;
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore: preference just won't persist
  }
}

function audio(): AudioContext | null {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(type: OscillatorType, from: number, to: number, dur: number, vol: number, delay = 0) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur);
}

function noise(dur: number, vol: number, fromHz: number, toHz: number, type: BiquadFilterType = 'lowpass') {
  const a = audio();
  if (!a) return;
  const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  src.buffer = buf;
  filter.type = type;
  filter.frequency.setValueAtTime(fromHz, a.currentTime);
  filter.frequency.exponentialRampToValueAtTime(toHz, a.currentTime + dur);
  gain.gain.setValueAtTime(vol, a.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  src.connect(filter).connect(gain).connect(a.destination);
  src.start();
}

export const sfx = {
  click: () => tone('sine', 880, 660, 0.06, 0.05),
  order: () => (tone('triangle', 440, 880, 0.12, 0.06), tone('triangle', 660, 1320, 0.1, 0.04, 0.06)),
  error: () => tone('square', 220, 140, 0.15, 0.04),
  laser: () => tone('sawtooth', 1400 + Math.random() * 600, 180, 0.14, 0.025),
  boom: () => noise(0.5, 0.25, 1200, 60),
  whoosh: () => noise(0.6, 0.06, 400, 2400, 'bandpass'),
  capture: () => [523, 659, 784].forEach((f, i) => tone('triangle', f, f, 0.18, 0.06, i * 0.1)),
  lost: () => [392, 330, 262].forEach((f, i) => tone('sawtooth', f, f * 0.98, 0.22, 0.04, i * 0.12)),
  turn: () => tone('sine', 330, 495, 0.25, 0.05),
};
