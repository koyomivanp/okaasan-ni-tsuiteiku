let context: AudioContext | null = null;

export function unlockSound(): void {
  if (!context) context = new AudioContext();
  if (context.state === "suspended") void context.resume();
}

function tone(
  freq: number,
  endFreq: number,
  at: number,
  length: number,
  type: OscillatorType = "square",
  volume = 0.12,
  out?: AudioNode,
): void {
  if (!context) return;
  toneAt(freq, endFreq, context.currentTime + at, length, type, volume, out);
}

// Like tone(), but `start` is on the audio clock, for music scheduled ahead of time.
function toneAt(
  freq: number,
  endFreq: number,
  start: number,
  length: number,
  type: OscillatorType = "square",
  volume = 0.12,
  out?: AudioNode,
): void {
  if (!context) return;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  osc.frequency.exponentialRampToValueAtTime(endFreq, start + length);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  osc.connect(gain).connect(out ?? context.destination);
  osc.start(start);
  osc.stop(start + length);
}

let noiseBuffer: AudioBuffer | null = null;

function noiseSource(audio: AudioContext): AudioBufferSourceNode {
  if (!noiseBuffer) {
    noiseBuffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = audio.createBufferSource();
  src.buffer = noiseBuffer;
  return src;
}

function panner(pan: number, endPan = pan, length = 0): StereoPannerNode | null {
  if (!context) return null;
  const node = context.createStereoPanner();
  node.pan.setValueAtTime(pan, context.currentTime);
  if (endPan !== pan) node.pan.linearRampToValueAtTime(endPan, context.currentTime + length);
  node.connect(context.destination);
  return node;
}

// Wobbles a parameter (a pitch, usually) by ±depth at `rate` Hz.
function wobble(target: AudioParam, rate: number, depth: number, start: number, length: number): void {
  if (!context) return;
  const osc = context.createOscillator();
  osc.frequency.value = rate;
  const gain = context.createGain();
  gain.gain.value = depth;
  osc.connect(gain).connect(target);
  osc.start(start);
  osc.stop(start + length);
}

// A burst of high-passed noise: a hi-hat when short and bright, a snare when longer and lower.
function noiseAt(start: number, volume: number, out: AudioNode, cutoff = 7000, length = 0.04): void {
  if (!context) return;
  const src = noiseSource(context);
  const filter = context.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = cutoff;
  const gain = context.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  src.connect(filter).connect(gain).connect(out);
  src.start(start);
  src.stop(start + length + 0.01);
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// One loop of a song, scheduled from t0 on the audio clock.
type Song = { length: number; volume: number; play: (bus: GainNode, t0: number) => void };
// Melody notes: [bar, step in the bar, MIDI note, length in steps].
type Notes = [number, number, number, number][];

function song(
  step: number,
  perBar: number,
  bars: number,
  volume: number,
  play: (bus: GainNode, at: (bar: number, s: number) => number) => void,
): Song {
  return { length: step * perBar * bars, volume, play: (bus, t0) => play(bus, (bar, s) => t0 + (bar * perBar + s) * step) };
}

// A soft music-box tune in 3/4, looping while the family swims.
const BEAT = 0.46;
const CHORDS = [
  [174.61, 261.63, 349.23],
  [130.81, 261.63, 329.63],
  [146.83, 220, 349.23],
  [196, 246.94, 392],
  [174.61, 261.63, 440],
  [130.81, 329.63, 392],
  [146.83, 293.66, 349.23],
  [196, 293.66, 392],
];
const MELODY: [number, number, number][] = [
  [0, 0, 880],
  [0, 1, 784],
  [0, 2, 698.46],
  [1, 0, 659.25],
  [1, 2, 784],
  [2, 0, 880],
  [2, 1, 987.77],
  [2, 2, 880],
  [3, 0, 783.99],
  [4, 0, 880],
  [4, 1, 1046.5],
  [4, 2, 987.77],
  [5, 0, 880],
  [5, 2, 783.99],
  [6, 0, 698.46],
  [6, 1, 783.99],
  [6, 2, 880],
  [7, 0, 783.99],
];
const HOME: Song = {
  length: CHORDS.length * 3 * BEAT,
  volume: 0.85,
  play(bus, at) {
    CHORDS.forEach((chord, bar) => {
      chord.forEach((freq, k) => {
        toneAt(freq, freq, at + (bar * 3 + k) * BEAT, BEAT * 2.4, "triangle", 0.05, bus);
      });
    });
    for (const [bar, beat, freq] of MELODY) {
      const when = at + (bar * 3 + beat) * BEAT;
      toneAt(freq, freq, when, BEAT * 2.2, "sine", 0.1, bus);
      toneAt(freq * 2, freq * 2, when, BEAT * 0.8, "sine", 0.025, bus);
    }
  },
};

// The walking theme: an oom-pah march in C, for everywhere without its own tune.
const WALK_STEP = 0.25;
const WALK_CHORDS = [[48, 52, 55], [53, 57, 60], [43, 50, 55], [48, 52, 55], [45, 52, 57], [53, 57, 60], [43, 50, 53], [48, 52, 55]];
const WALK_MELODY: Notes = [
  [0, 0, 76, 1], [0, 2, 79, 1], [0, 4, 76, 1], [0, 6, 72, 1],
  [1, 0, 77, 1], [1, 2, 81, 1], [1, 4, 81, 1], [1, 5, 79, 1], [1, 6, 77, 1],
  [2, 0, 74, 1], [2, 2, 79, 1], [2, 4, 71, 1], [2, 6, 74, 1],
  [3, 0, 76, 1], [3, 1, 74, 1], [3, 2, 72, 3],
  [4, 0, 72, 1], [4, 2, 76, 1], [4, 4, 81, 1], [4, 6, 76, 1],
  [5, 0, 77, 1], [5, 2, 81, 1], [5, 4, 84, 1], [5, 6, 81, 1],
  [6, 0, 83, 1], [6, 1, 81, 1], [6, 2, 79, 1], [6, 3, 77, 1], [6, 4, 76, 1], [6, 6, 74, 1],
  [7, 0, 72, 3], [7, 6, 67, 1],
];
const WALK = song(WALK_STEP, 8, WALK_CHORDS.length, 0.45, (bus, at) => {
  WALK_CHORDS.forEach(([root, third, fifth], bar) => {
    toneAt(hz(root - 12), hz(root - 12), at(bar, 0), 0.22, "triangle", 0.16, bus);
    toneAt(hz(fifth - 12), hz(fifth - 12), at(bar, 4), 0.22, "triangle", 0.13, bus);
    for (const s of [2, 6]) for (const n of [third, fifth, root + 12]) toneAt(hz(n), hz(n), at(bar, s), 0.12, "triangle", 0.035, bus);
    for (const s of [1, 3, 5, 7]) noiseAt(at(bar, s), 0.025, bus);
  });
  for (const [bar, s, n, len] of WALK_MELODY) {
    toneAt(hz(n), hz(n), at(bar, s), WALK_STEP * len * 0.8, "triangle", 0.11, bus);
    toneAt(hz(n), hz(n), at(bar, s), WALK_STEP * 0.5, "square", 0.025, bus);
  }
});

// The cave: slow, in A minor, the melody echoing off the walls, with a drip now and then.
const CAVE_STEP = 0.3125;
const CAVE_BASS = [[45, 52], [45, 52], [41, 48], [40, 47], [45, 52], [45, 52], [38, 45], [40, 47]];
const CAVE_MELODY: Notes = [
  [0, 0, 76, 2], [0, 3, 72, 1], [0, 4, 69, 3],
  [1, 2, 71, 1], [1, 3, 72, 1], [1, 4, 74, 2], [1, 6, 72, 2],
  [2, 0, 77, 3], [2, 4, 76, 2], [2, 6, 72, 1],
  [3, 0, 71, 4], [3, 4, 68, 3],
  [4, 0, 76, 2], [4, 3, 72, 1], [4, 4, 69, 3],
  [5, 2, 71, 1], [5, 3, 72, 1], [5, 4, 76, 2], [5, 6, 74, 1],
  [6, 0, 77, 2], [6, 2, 76, 1], [6, 3, 74, 1], [6, 4, 72, 2], [6, 6, 71, 1],
  [7, 0, 68, 2], [7, 2, 71, 2], [7, 4, 76, 3],
];
const caveEchoes = new WeakMap<GainNode, GainNode>();

// A feedback delay hung off one playback's bus, made once and reused by every loop.
function caveEcho(bus: GainNode): GainNode {
  const made = caveEchoes.get(bus);
  if (made || !context) return made ?? bus;
  const input = context.createGain();
  const delay = context.createDelay(2);
  delay.delayTime.value = 0.47;
  const feedback = context.createGain();
  feedback.gain.value = 0.38;
  const wet = context.createGain();
  wet.gain.value = 0.45;
  input.connect(bus);
  input.connect(delay);
  delay.connect(feedback).connect(delay);
  delay.connect(wet).connect(bus);
  caveEchoes.set(bus, input);
  return input;
}

const CAVE = song(CAVE_STEP, 8, CAVE_BASS.length, 0.45, (bus, at) => {
  const echo = caveEcho(bus);
  CAVE_BASS.forEach(([root, fifth], bar) => {
    toneAt(hz(root - 12), hz(root - 12) * 0.99, at(bar, 0), 0.5, "triangle", 0.17, bus);
    toneAt(hz(fifth - 12), hz(fifth - 12) * 0.99, at(bar, 4), 0.4, "triangle", 0.12, bus);
  });
  for (const [bar, s, n, len] of CAVE_MELODY) {
    toneAt(hz(n), hz(n), at(bar, s), CAVE_STEP * len * 0.9, "triangle", 0.09, echo);
    toneAt(hz(n + 12), hz(n + 12), at(bar, s), CAVE_STEP * 0.6, "sine", 0.02, echo);
  }
  for (const [bar, s] of [[0, 5], [2, 2], [5, 7], [7, 3]]) toneAt(1800, 2700, at(bar, s), 0.05, "sine", 0.05, echo);
});

// The sea: a bouncy calypso in F with a steel-drum lead.
const SEA_STEP = 0.21;
const SEA_CHORDS = [[41, 57, 60, 65], [46, 58, 62, 65], [36, 55, 60, 64], [41, 57, 60, 65], [38, 57, 62, 65], [46, 58, 62, 65], [36, 55, 60, 64], [41, 57, 60, 65]];
const SEA_MELODY: Notes = [
  [0, 0, 72, 1], [0, 1, 69, 1], [0, 3, 72, 1], [0, 4, 77, 2], [0, 6, 76, 1],
  [1, 0, 74, 2], [1, 3, 70, 1], [1, 4, 74, 2], [1, 6, 72, 1],
  [2, 0, 76, 1], [2, 1, 74, 1], [2, 3, 72, 1], [2, 4, 67, 2], [2, 6, 70, 1],
  [3, 0, 69, 3], [3, 4, 65, 1], [3, 6, 67, 1],
  [4, 0, 69, 1], [4, 1, 74, 1], [4, 3, 77, 1], [4, 4, 76, 2], [4, 6, 74, 1],
  [5, 0, 74, 1], [5, 1, 70, 1], [5, 3, 74, 1], [5, 4, 77, 2], [5, 6, 79, 1],
  [6, 0, 79, 1], [6, 1, 77, 1], [6, 3, 76, 1], [6, 4, 74, 1], [6, 5, 72, 1], [6, 6, 70, 1],
  [7, 0, 77, 3], [7, 4, 72, 1], [7, 6, 72, 1],
];
const SEA = song(SEA_STEP, 8, SEA_CHORDS.length, 0.45, (bus, at) => {
  SEA_CHORDS.forEach(([root, x, y, z], bar) => {
    for (const [s, n] of [[0, root], [3, root], [6, root + 7]]) toneAt(hz(n), hz(n), at(bar, s), 0.2, "triangle", 0.17, bus);
    for (const s of [2, 6]) for (const n of [x, y, z]) toneAt(hz(n), hz(n), at(bar, s), 0.08, "triangle", 0.03, bus);
    for (let s = 0; s < 8; s++) noiseAt(at(bar, s), s % 2 ? 0.022 : 0.01, bus);
  });
  for (const [bar, s, n, len] of SEA_MELODY) {
    const length = Math.min(0.35, SEA_STEP * len + 0.1);
    toneAt(hz(n), hz(n), at(bar, s), length, "sine", 0.12, bus);
    toneAt(hz(n) * 2, hz(n) * 2, at(bar, s), length * 0.5, "sine", 0.04, bus);
    toneAt(hz(n) * 3.01, hz(n) * 3.01, at(bar, s), length * 0.25, "sine", 0.02, bus);
  }
});

// The king: fast, in C minor, with a jumping bass and a full kit.
const BOSS_STEP = 0.2;
const BOSS_ROOTS = [48, 48, 44, 46, 48, 48, 44, 43];
const BOSS_MELODY: Notes = [
  [0, 0, 72, 2], [0, 2, 75, 2], [0, 4, 79, 3],
  [1, 0, 80, 1], [1, 1, 79, 1], [1, 2, 77, 1], [1, 3, 75, 1], [1, 4, 74, 2], [1, 6, 72, 2],
  [2, 0, 72, 2], [2, 2, 75, 1], [2, 3, 80, 3], [2, 6, 79, 1], [2, 7, 80, 1],
  [3, 0, 82, 3], [3, 4, 79, 2], [3, 6, 77, 2],
  [4, 0, 72, 2], [4, 2, 75, 2], [4, 4, 79, 3],
  [5, 0, 84, 2], [5, 2, 82, 1], [5, 3, 79, 1], [5, 4, 80, 2], [5, 6, 79, 2],
  [6, 0, 77, 1], [6, 1, 79, 1], [6, 2, 80, 1], [6, 3, 77, 1], [6, 4, 75, 2], [6, 6, 72, 2],
  [7, 0, 71, 2], [7, 2, 74, 2], [7, 4, 77, 2], [7, 6, 79, 2],
];
const BOSS = song(BOSS_STEP, 8, BOSS_ROOTS.length, 0.45, (bus, at) => {
  BOSS_ROOTS.forEach((root, bar) => {
    for (let s = 0; s < 8; s++) {
      const n = root - 12 + (s % 2 ? 12 : 0);
      toneAt(hz(n), hz(n), at(bar, s), BOSS_STEP * 0.8, "triangle", 0.15, bus);
      toneAt(hz(n), hz(n), at(bar, s), BOSS_STEP * 0.4, "square", 0.02, bus);
      noiseAt(at(bar, s), s % 2 ? 0.025 : 0.012, bus);
    }
    for (const s of [0, 4]) toneAt(150, 45, at(bar, s), 0.14, "sine", 0.3, bus);
    for (const s of [2, 6]) noiseAt(at(bar, s), 0.07, bus, 1800, 0.12);
  });
  for (const [bar, s, n, len] of BOSS_MELODY) {
    toneAt(hz(n), hz(n), at(bar, s), BOSS_STEP * len * 0.85, "square", 0.04, bus);
    toneAt(hz(n), hz(n), at(bar, s), BOSS_STEP * len * 0.95, "triangle", 0.09, bus);
  }
});

export type MusicId = "walk" | "cave" | "sea" | "boss";
const SONGS: Record<MusicId, Song> = { walk: WALK, cave: CAVE, sea: SEA, boss: BOSS };

// How far ahead of a loop's end the next one is queued; generous, since timers lag in a background tab.
const LOOKAHEAD = 1.5;
type Loop = { bus: GainNode; timer: number };

function startLoop(tune: Song, lead: number): Loop | null {
  if (!context) return null;
  const audio = context;
  const bus = audio.createGain();
  bus.gain.value = tune.volume;
  bus.connect(audio.destination);
  const loop: Loop = { bus, timer: 0 };
  let t0 = audio.currentTime + lead;
  const queue = () => {
    // A timer that slept through its slot restarts the tune instead of piling notes into the past.
    if (t0 < audio.currentTime) t0 = audio.currentTime + 0.1;
    tune.play(bus, t0);
    t0 += tune.length;
    loop.timer = window.setTimeout(queue, Math.max(0, (t0 - audio.currentTime - LOOKAHEAD) * 1000));
  };
  queue();
  return loop;
}

function fadeOut(loop: Loop | null): void {
  if (!loop || !context) return;
  window.clearTimeout(loop.timer);
  loop.bus.gain.setTargetAtTime(0, context.currentTime, 0.1);
  const bus = loop.bus;
  window.setTimeout(() => bus.disconnect(), 800);
}

let homeLoop: Loop | null = null;
let musicLoop: Loop | null = null;
let musicId: MusicId | null = null;

export const sound = {
  tap(): void {
    tone(660, 880, 0, 0.07, "triangle", 0.16);
  },
  peep(): void {
    tone(1400, 900, 0, 0.12, "triangle", 0.1);
  },
  rumble(): void {
    tone(120, 60, 0, 0.5, "sawtooth", 0.09);
    tone(90, 50, 0.08, 0.5, "triangle", 0.12);
  },
  fail(): void {
    tone(520, 140, 0, 0.42, "sawtooth", 0.1);
  },
  // One chick into the water; the pitch climbs with each one.
  plop(index: number): void {
    const up = 1 + index * 0.06;
    tone(240 * up, 620 * up, 0, 0.09, "sine", 0.2);
    tone(1500 * up, 2300 * up, 0.04, 0.07, "triangle", 0.05);
  },
  note(index: number): void {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];
    const freq = scale[(index - 1) % scale.length];
    tone(freq, freq, 0, 0.32, "sine", 0.07);
  },
  star(index: number): void {
    const freq = [1046.5, 1318.51, 1567.98][index % 3];
    tone(freq, freq, 0, 0.5, "triangle", 0.13);
    tone(freq * 2, freq * 2, 0.03, 0.34, "sine", 0.05);
  },
  fanfare(): void {
    [
      [523.25, 0],
      [659.25, 0.12],
      [783.99, 0.24],
      [1046.5, 0.38],
      [783.99, 0.56],
      [1046.5, 0.68],
    ].forEach(([freq, at]) => {
      tone(freq, freq, at, at === 0.68 ? 1.1 : 0.2, "triangle", 0.14);
      tone(freq / 2, freq / 2, at, at === 0.68 ? 1.1 : 0.2, "square", 0.035);
    });
  },
  home(): void {
    sound.homeStop();
    homeLoop = startLoop(HOME, 0.6);
  },
  homeStop(): void {
    fadeOut(homeLoop);
    homeLoop = null;
  },
  // The background tune while playing; null fades it out. Asking for the one already playing does nothing.
  music(id: MusicId | null): void {
    if (id === musicId || !context) return;
    fadeOut(musicLoop);
    musicLoop = id ? startLoop(SONGS[id], 0.15) : null;
    musicId = id;
  },
  // A car going by: wind swept up and back down, sliding across. near: 0 for the far lane, 1 right beside.
  carPass(near: number, big: boolean, fromPan: number, toPan: number): void {
    if (!context) return;
    const t = context.currentTime;
    const length = big ? 0.9 : 0.6;
    const out = panner(fromPan, toPan, length)!;
    const src = noiseSource(context);
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 1.2;
    const top = big ? 900 : 1600;
    band.frequency.setValueAtTime(top * 0.3, t);
    band.frequency.exponentialRampToValueAtTime(top, t + length * 0.45);
    band.frequency.exponentialRampToValueAtTime(top * 0.35, t + length);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime((big ? 0.22 : 0.18) * (0.25 + 0.75 * near), t + length * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(band).connect(gain).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + length + 0.02);
    toneAt(big ? 70 : 110, big ? 50 : 75, t + length * 0.3, length * 0.7, "triangle", 0.12 * near, out);
    window.setTimeout(() => out.disconnect(), (length + 0.2) * 1000);
  },
  // A ghost's moan: two voices a little out of tune, wavering down, echoing.
  ghost(): void {
    if (!context) return;
    const t = context.currentTime;
    const mix = context.createGain();
    const delay = context.createDelay(1);
    delay.delayTime.value = 0.28;
    const feedback = context.createGain();
    feedback.gain.value = 0.35;
    mix.connect(context.destination);
    mix.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(context.destination);
    for (const detune of [0, 9]) {
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(720 + detune, t);
      osc.frequency.exponentialRampToValueAtTime(360 + detune, t + 1.6);
      wobble(osc.frequency, 4.5, 45, t, 1.7);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.07, t + 0.4);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 1.7);
      osc.connect(gain).connect(mix);
      osc.start(t);
      osc.stop(t + 1.7);
    }
    window.setTimeout(() => {
      mix.disconnect();
      delay.disconnect();
    }, 4000);
  },
  // A toy-like footfall. near: 0..1 by distance, pan: -1 (left) .. 1 (right).
  step(near: number, run: boolean, pan: number): void {
    const out = panner(pan);
    if (!out) return;
    const volume = (run ? 0.12 : 0.08) * near;
    const freq = 330 + Math.random() * 60;
    tone(freq, freq * 0.7, 0, 0.05, "triangle", volume, out);
    tone(freq * 3, freq * 2, 0, 0.015, "sine", volume * 0.3, out);
    window.setTimeout(() => out.disconnect(), 200);
  },
  piyo(): void {
    const chirps = [2120, 2560, 1880, 2410, 2780, 2240, 1980];
    chirps.forEach((freq, i) => {
      const at = i * 0.038;
      tone(freq, freq * 1.32, at, 0.08, "sine", 0.07);
      tone(freq * 1.12, freq * 0.7, at + 0.04, 0.07, "sine", 0.045);
    });
  },
};
