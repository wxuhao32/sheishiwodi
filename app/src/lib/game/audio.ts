import type { SfxName } from "./types";

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

export function unlockAudio() {
  const c = ac();
  if (c && c.state === "suspended") void c.resume();
}

function tone(
  freq: number,
  duration: number,
  when = 0,
  type: OscillatorType = "sine",
  gain = 0.05,
) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + when;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export function playSfx(name: SfxName, enabled: boolean) {
  if (!enabled) return;
  unlockAudio();
  switch (name) {
    case "tap":
      tone(640, 0.05, 0, "triangle", 0.03);
      break;
    case "join":
      tone(420, 0.08, 0, "sine", 0.04);
      tone(630, 0.1, 0.05, "sine", 0.035);
      break;
    case "ready":
      tone(520, 0.07, 0, "triangle", 0.04);
      tone(780, 0.1, 0.06, "sine", 0.04);
      break;
    case "flip":
      tone(300, 0.12, 0, "triangle", 0.045);
      tone(480, 0.14, 0.08, "sine", 0.04);
      break;
    case "speak":
      tone(360, 0.08, 0, "sine", 0.035);
      break;
    case "vote":
      tone(500, 0.07, 0, "square", 0.025);
      break;
    case "tally":
      tone(440, 0.1, 0, "sine", 0.04);
      tone(550, 0.12, 0.1, "sine", 0.04);
      tone(660, 0.16, 0.2, "sine", 0.045);
      break;
    case "eliminate":
      tone(220, 0.22, 0, "sawtooth", 0.03);
      tone(160, 0.28, 0.08, "sine", 0.04);
      break;
    case "win":
      tone(523, 0.12, 0, "sine", 0.045);
      tone(659, 0.12, 0.1, "sine", 0.045);
      tone(784, 0.22, 0.2, "sine", 0.05);
      break;
    case "lose":
      tone(392, 0.16, 0, "triangle", 0.04);
      tone(311, 0.22, 0.12, "sine", 0.04);
      break;
    default:
      break;
  }
}
