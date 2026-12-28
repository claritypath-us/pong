/**
 * Arcade music, sound effects and crowd, all synthesised with Web Audio, so
 * there are no sound files to load or license. Knows nothing about the game.
 */

/**
 * @typedef {'sound' | 'music'} Switch "sound" silences everything; "music" only the tune.
 * @typedef {'hit' | 'wall' | 'talk' | 'point' | 'match'} SoundName
 */

const STORAGE_PREFIX = 'picklepong-';
const MUSIC_LEVEL = 0.3;
const MIN_GAP = 0.04; // seconds; a sound asked for twice at once plays once

// --- The tune: 16 bars of eighth notes ("-" rests), an original loop in A minor ---
const EIGHTH = 60 / 144 / 2; // seconds, at 144 beats a minute
const LEAD = `
  A4 - C5 E5 - D5 C5 B4   A4 - F4 A4 C5 - A4 -    G4 - C5 E5 - D5 C5 D5   B4 - G4 B4 D5 - B4 -
  A4 - C5 E5 - D5 C5 B4   A4 C5 F5 - E5 D5 C5 -   D5 - B4 G4 B4 D5 G5 -   E5 - G#4 B4 E5 - - -
  F5 - F5 E5 - C5 A4 -    G5 - G5 E5 - C5 G4 -    F5 E5 D5 - A4 D5 F5 -   E5 - E5 D5 C5 B4 G#4 -
  F5 - F5 E5 - C5 A4 -    G5 - E5 C5 - E5 G5 -    A5 G5 F5 D5 B4 D5 F5 -  E5 D5 C5 B4 A4 - A4 -
`.trim().split(/\s+/);
const BASS = 'A2 F2 C3 G2 A2 F2 G2 E2 F2 C3 D3 E2 F2 C3 G2 A2'.split(' '); // one root per bar

/** @type {AudioContext | null} */
let ctx = null;
/** @type {GainNode} */
let fxBus;
/** @type {GainNode} */
let musicBus;
/** Dips the music under the crowd. @type {GainNode} */
let duck;
/** @type {AudioBuffer} */
let noise;
/** @type {Record<Switch, boolean>} */
const switches = { sound: saved('sound'), music: saved('music') };
let step = 0;
let nextStepAt = 0;
/** @type {Map<SoundName, number>} */
const lastPlayed = new Map();

/**
 * Reads one saved switch.
 * @param {Switch} name Which switch.
 * @returns {boolean} True unless the player turned it off.
 */
function saved(name) {
  try {
    return localStorage.getItem(STORAGE_PREFIX + name) !== 'off';
  } catch {
    return true; // storage is blocked
  }
}

/**
 * Converts a note name to a pitch.
 * @param {string} note For example "G#4".
 * @returns {number} Frequency in Hz.
 */
function pitch(note) {
  const semitone = 'C C# D D# E F F# G G# A A# B'.split(' ').indexOf(note.slice(0, -1));
  return 440 * 2 ** ((semitone - 9) / 12 + Number(note.at(-1)) - 4);
}

/**
 * Makes a gain that rises quickly and fades to nothing.
 * @param {AudioNode} bus Where to send it.
 * @param {number} at Start time.
 * @param {number} length Seconds.
 * @param {number} level Peak gain.
 * @param {number} [attack] Seconds to reach the peak.
 * @returns {GainNode} The envelope.
 */
function envelope(bus, at, length, level, attack = 0.004) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(bus);
  return gain;
}

/**
 * Plays one beep.
 * @param {AudioNode} bus Where to send it.
 * @param {OscillatorType} type Wave shape.
 * @param {number} from Starting pitch in Hz.
 * @param {number} to Ending pitch in Hz.
 * @param {number} at Start time.
 * @param {number} length Seconds.
 * @param {number} level Peak gain.
 */
function beep(bus, type, from, to, at, length, level) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  osc.connect(envelope(bus, at, length, level));
  osc.start(at);
  osc.stop(at + length);
}

/**
 * Plays filtered noise: clicks, drums, claps and crowd.
 * @param {AudioNode} bus Where to send it.
 * @param {BiquadFilterType} type Filter.
 * @param {number} freq Filter frequency in Hz.
 * @param {number} at Start time.
 * @param {number} length Seconds.
 * @param {number} level Peak gain.
 * @param {number} [attack] Seconds to reach the peak.
 */
function hiss(bus, type, freq, at, length, level, attack) {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  source.connect(filter).connect(envelope(bus, at, length, level, attack));
  source.start(at, Math.random());
  source.stop(at + length);
}

/**
 * Makes a crowd roar: a wash of noise, a chorus of rising "aah"s and clapping.
 * @param {number} at Start time.
 * @param {number} length Seconds.
 */
function roar(at, length) {
  hiss(fxBus, 'bandpass', 550, at, length, 0.55, 0.2);
  hiss(fxBus, 'bandpass', 1300, at, length * 0.9, 0.4, 0.3);
  hiss(fxBus, 'highpass', 3000, at, length * 0.6, 0.06, 0.25);

  // Two resonances shape plain buzzes into an open "aah".
  for (const formant of [750, 1200]) {
    const mouth = ctx.createBiquadFilter();
    mouth.type = 'bandpass';
    mouth.frequency.value = formant;
    mouth.Q.value = 4;
    mouth.connect(fxBus);
    for (let i = 0; i < 10; i++) {
      const voice = 170 + Math.random() * 280;
      const late = Math.random() * 0.35;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(voice, at + late);
      osc.frequency.linearRampToValueAtTime(voice * 1.25, at + late + 0.4);
      osc.frequency.linearRampToValueAtTime(voice * 0.9, at + length);
      osc.connect(envelope(mouth, at + late, length - late, 0.09, 0.2));
      osc.start(at + late);
      osc.stop(at + length);
    }
  }
  for (let i = 0; i < length * 22; i++) {
    const when = Math.random() * length;
    hiss(fxBus, 'bandpass', 1100 + Math.random() * 900, at + when, 0.05, 0.5 * (1 - when / length) + 0.03, 0.002);
  }
  duck.gain.cancelScheduledValues(at);
  duck.gain.setTargetAtTime(0.35, at, 0.08);
  duck.gain.setTargetAtTime(1, at + length * 0.6, 0.4);
}

/** @type {Record<SoundName, (at: number) => void>} */
const SOUNDS = {
  /** The hollow "pock" of a pickleball. */
  hit(at) {
    beep(fxBus, 'square', 1150, 620, at, 0.07, 0.22);
    hiss(fxBus, 'bandpass', 1700, at, 0.04, 0.7);
  },
  wall(at) {
    beep(fxBus, 'square', 260, 210, at, 0.06, 0.2);
  },
  /** Cartoon chatter as a speech bubble opens. */
  talk(at) {
    for (let i = 0; i < 5; i++) {
      const freq = 320 + Math.random() * 380;
      beep(fxBus, 'square', freq, freq * 1.2, at + i * 0.07, 0.05, 0.07);
    }
  },
  point(at) {
    ['C5', 'E5', 'G5'].forEach((n, i) => beep(fxBus, 'square', pitch(n), pitch(n), at + i * 0.07, 0.12, 0.16));
    roar(at, 2.6);
  },
  match(at) {
    ['C5', 'C5', 'C5', 'E5', 'G5', 'E5', 'G5', 'C6'].forEach((n, i, all) => {
      beep(fxBus, 'square', pitch(n), pitch(n), at + i * 0.13, i === all.length - 1 ? 0.7 : 0.14, 0.2);
    });
    roar(at, 5.5);
  },
};

/** Queues the next fraction of a second of music. Runs on a timer. */
function playMusic() {
  if (ctx.state !== 'running') return;
  nextStepAt = Math.max(nextStepAt, ctx.currentTime + 0.05); // catch up after a stall
  while (nextStepAt < ctx.currentTime + 0.25) {
    if (switches.sound && switches.music) {
      const at = nextStepAt;
      const beat = step % 8;
      const root = pitch(BASS[Math.floor(step / 8)]);
      const note = LEAD[step];
      if (note !== '-') beep(musicBus, 'square', pitch(note), pitch(note), at, EIGHTH * 1.1, 0.22);
      const bass = beat % 2 ? root * 2 : root;
      beep(musicBus, 'triangle', bass, bass, at, EIGHTH * 0.95, 0.55);
      if (beat % 4 === 0) beep(musicBus, 'sine', 150, 45, at, 0.13, 0.8);
      if (beat % 4 === 2) hiss(musicBus, 'highpass', 1500, at, 0.11, 0.3);
      hiss(musicBus, 'highpass', 7000, at, 0.03, 0.15);
    }
    step = (step + 1) % LEAD.length;
    nextStepAt += EIGHTH;
  }
}

/** Applies the switches to the volume controls. */
function applySwitches() {
  if (!ctx) return;
  fxBus.gain.setTargetAtTime(switches.sound ? 0.8 : 0, ctx.currentTime, 0.02);
  musicBus.gain.setTargetAtTime(switches.sound && switches.music ? MUSIC_LEVEL : 0, ctx.currentTime, 0.02);
}

/** Builds the mixer, noise source and music timer. */
function build() {
  ctx = new AudioContext();
  const limiter = ctx.createDynamicsCompressor();
  limiter.connect(ctx.destination);
  fxBus = ctx.createGain();
  fxBus.connect(limiter);
  duck = ctx.createGain();
  duck.connect(limiter);
  musicBus = ctx.createGain();
  musicBus.connect(duck);
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  fxBus.gain.value = 0;
  musicBus.gain.value = 0;
  applySwitches();
  setInterval(playMusic, 60);
}

/** Starts sound, or restarts it. Browsers allow this only during a tap, click or key press. */
export function unlockSound() {
  if (!ctx) build();
  if (ctx.state !== 'running') ctx.resume();
}

/**
 * Plays a sound effect; does nothing until sound is unlocked.
 * @param {SoundName} name Which one.
 */
export function playSound(name) {
  if (!ctx || ctx.state !== 'running' || !switches.sound) return;
  const now = ctx.currentTime;
  if (now - (lastPlayed.get(name) ?? -1) < MIN_GAP) return;
  lastPlayed.set(name, now);
  SOUNDS[name](now + 0.005);
}

/**
 * Reports a switch.
 * @param {Switch} name Which switch.
 * @returns {boolean} True if on.
 */
export const isOn = (name) => switches[name];

/**
 * Flips a switch and remembers it for next time.
 * @param {Switch} name Which switch.
 */
export function toggle(name) {
  switches[name] = !switches[name];
  try {
    localStorage.setItem(STORAGE_PREFIX + name, switches[name] ? 'on' : 'off');
  } catch {
    // Storage is blocked; the choice lasts until the page closes.
  }
  applySwitches();
}

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend();
  else ctx.resume();
});
