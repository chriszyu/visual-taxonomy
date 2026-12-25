/**
 * Subtle optional Web Audio tactile micro-synthesizer.
 * Starts muted by default; toggled via [M] or the Director Rail.
 */

let ctx = null;
let enabled = false;
let lastHoverTs = 0;

function ensureCtx() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function setSoundEnabled(on) {
  enabled = Boolean(on);
  if (enabled) playToggle();
}

export function isSoundEnabled() {
  return enabled;
}

function tone(freq, endFreq, duration, gainPeak, type = "triangle") {
  if (!enabled) return;
  const ac = ensureCtx();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq && endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + duration + 0.01);
}

export function playHover() {
  const now = performance.now();
  if (now - lastHoverTs < 65) return;
  lastHoverTs = now;
  tone(640, 520, 0.032, 0.012, "sine");
}

export function playPin() {
  tone(420, 680, 0.065, 0.024, "triangle");
}

export function playLayout() {
  tone(300, 520, 0.11, 0.018, "sine");
  setTimeout(() => tone(480, 660, 0.09, 0.014, "sine"), 45);
}

export function playToggle() {
  tone(520, 640, 0.05, 0.018, "triangle");
}
