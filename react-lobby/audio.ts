// Lightweight Web Audio API synthesizer with global mute toggle
const MUTE_KEY = "casino-muted";
let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

export function isMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

export function setMuted(m: boolean) {
  try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch {}
}

function getCtx(): AudioContext | null {
  if (isMuted()) return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.08), ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function playCardSnap() {
  const a = getCtx();
  if (!a || !noiseBuf) return;
  const src = a.createBufferSource();
  const f = a.createBiquadFilter();
  const g = a.createGain();
  src.buffer = noiseBuf;
  f.type = "bandpass";
  f.frequency.value = 2400;
  f.Q.value = 1.0;
  g.gain.value = 0.25;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}

export function playWaterfallShuffle(count = 8) {
  const a = getCtx();
  if (!a || !noiseBuf) return;
  for (let i = 0; i < count; i++) {
    const src = a.createBufferSource();
    const f = a.createBiquadFilter();
    const g = a.createGain();
    const at = a.currentTime + i * 0.038;
    src.buffer = noiseBuf;
    f.type = "bandpass";
    f.frequency.value = 2200 + i * 90;
    f.Q.value = 1.2;
    g.gain.value = 0.18;
    src.connect(f).connect(g).connect(a.destination);
    src.start(at);
  }
}

export function playChipClink() {
  const a = getCtx();
  if (!a) return;
  [1850, 2650].forEach((hz, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    const at = a.currentTime + i * 0.03;
    o.type = "triangle";
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.001, at);
    g.gain.exponentialRampToValueAtTime(0.12, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
    o.connect(g).connect(a.destination);
    o.start(at);
    o.stop(at + 0.13);
  });
}

export function playPieceClack() {
  const a = getCtx();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(240, a.currentTime);
  o.frequency.exponentialRampToValueAtTime(110, a.currentTime + 0.06);
  g.gain.setValueAtTime(0.25, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.07);
  o.connect(g).connect(a.destination);
  o.start();
  o.stop(a.currentTime + 0.08);
}

export function playTimerTick() {
  const a = getCtx();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "sine";
  o.frequency.value = 880;
  g.gain.setValueAtTime(0.001, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.09, a.currentTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.07);
  o.connect(g).connect(a.destination);
  o.start();
  o.stop(a.currentTime + 0.08);
}

export function playOutcome(res: "win" | "loss" | "draw") {
  const a = getCtx();
  if (!a) return;
  const notes = res === "win" ? [523, 659, 784, 1047] : res === "loss" ? [392, 330, 262] : [440, 440];
  notes.forEach((hz, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    const at = a.currentTime + i * 0.1;
    o.type = res === "loss" ? "sawtooth" : "triangle";
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.001, at);
    g.gain.exponentialRampToValueAtTime(0.14, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
    o.connect(g).connect(a.destination);
    o.start(at);
    o.stop(at + 0.24);
  });
}
