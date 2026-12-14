import * as Tone from 'tone';
import { BassSound, ChordSound, Kit, LeadSound } from '../models/recipe.model';

// Fabriques d'instruments : chaque son de la recette (kit "808", basse "acid"…)
// correspond ici à des réglages de synthétiseurs Tone.js. Changer de style
// change donc vraiment le timbre, pas seulement les notes.

/** Une batterie : 4 voix déclenchables à un instant précis. */
export interface DrumKit {
  kick(time: number): void;
  snare(time: number, velocity?: number): void;
  hihat(time: number, velocity?: number): void;
  perc(time: number, velocity?: number): void;
  dispose(): void;
}

/** Un instrument mélodique : joue une ou plusieurs fréquences (accord). */
export interface Melodic {
  play(frequencies: number[], time: number, velocity?: number): void;
  dispose(): void;
}

/** Où brancher les instruments : `dry` = sans effets, `fx` = vers filtre, écho, réverb. */
export interface Outputs {
  dry: Tone.InputNode;
  fx: Tone.InputNode;
}

type Disposable = { dispose(): unknown };

// ---------------------------------------------------------------------------
// Batteries
// ---------------------------------------------------------------------------

/** Une voix de bruit filtré : caisse claire, charley, clap, shaker… */
interface NoiseVoice {
  noise: 'white' | 'pink' | 'brown';
  decay: number;
  filter: BiquadFilterType;
  frequency: number;
  Q: number;
  volume: number;
}

interface KitSettings {
  kick: { note: string; pitchDecay: number; octaves: number; decay: number; volume: number };
  snare: NoiseVoice;
  hihat: NoiseVoice;
  perc: NoiseVoice;
}

const KIT_SETTINGS: Record<Kit, KitSettings> = {
  electro: {
    kick: { note: 'C1', pitchDecay: 0.05, octaves: 6, decay: 0.4, volume: 0 },
    snare: { noise: 'pink', decay: 0.12, filter: 'bandpass', frequency: 1800, Q: 0.7, volume: -10 },
    hihat: { noise: 'white', decay: 0.04, filter: 'highpass', frequency: 7000, Q: 1, volume: -18 },
    perc: { noise: 'white', decay: 0.06, filter: 'bandpass', frequency: 3500, Q: 2, volume: -14 },
  },
  // Kick long et grave qui « glisse », charleys très secs : le son trap.
  '808': {
    kick: { note: 'A0', pitchDecay: 0.12, octaves: 8, decay: 1.1, volume: 0 },
    snare: { noise: 'white', decay: 0.18, filter: 'highpass', frequency: 1500, Q: 0.7, volume: -12 },
    hihat: { noise: 'white', decay: 0.03, filter: 'highpass', frequency: 9000, Q: 1, volume: -16 },
    perc: { noise: 'pink', decay: 0.15, filter: 'bandpass', frequency: 1200, Q: 1.5, volume: -10 },
  },
  // Kick court, caisse claire plus « boisée », percussion grave (rimshot / tom).
  acoustic: {
    kick: { note: 'D1', pitchDecay: 0.02, octaves: 4, decay: 0.3, volume: -2 },
    snare: { noise: 'white', decay: 0.2, filter: 'bandpass', frequency: 2500, Q: 0.6, volume: -8 },
    hihat: { noise: 'white', decay: 0.07, filter: 'highpass', frequency: 6000, Q: 1, volume: -20 },
    perc: { noise: 'brown', decay: 0.05, filter: 'bandpass', frequency: 900, Q: 3, volume: -4 },
  },
  // Tout est plus doux et plus sourd (en plus du filtre ajouté dans createKit).
  lofi: {
    kick: { note: 'C1', pitchDecay: 0.03, octaves: 5, decay: 0.35, volume: -2 },
    snare: { noise: 'brown', decay: 0.16, filter: 'bandpass', frequency: 1500, Q: 0.8, volume: -4 },
    hihat: { noise: 'pink', decay: 0.05, filter: 'highpass', frequency: 5000, Q: 1, volume: -16 },
    perc: { noise: 'pink', decay: 0.08, filter: 'bandpass', frequency: 2000, Q: 2, volume: -14 },
  },
  // Sons très courts, façon console de jeu.
  chip: {
    kick: { note: 'C2', pitchDecay: 0.08, octaves: 4, decay: 0.15, volume: -6 },
    snare: { noise: 'white', decay: 0.1, filter: 'lowpass', frequency: 6000, Q: 0.5, volume: -16 },
    hihat: { noise: 'white', decay: 0.02, filter: 'highpass', frequency: 8000, Q: 1, volume: -20 },
    perc: { noise: 'white', decay: 0.03, filter: 'bandpass', frequency: 4000, Q: 4, volume: -16 },
  },
};

function noiseVoice(settings: NoiseVoice, output: Tone.InputNode, nodes: Disposable[]) {
  const filter = new Tone.Filter({ type: settings.filter, frequency: settings.frequency, Q: settings.Q }).connect(output);
  const synth = new Tone.NoiseSynth({
    noise: { type: settings.noise },
    envelope: { attack: 0.001, decay: settings.decay, sustain: 0 },
    volume: settings.volume,
  }).connect(filter);
  nodes.push(filter, synth);
  return (time: number, velocity = 1) => synth.triggerAttackRelease('16n', time, velocity);
}

export function createKit(kit: Kit, outputs: Outputs): DrumKit {
  const nodes: Disposable[] = [];
  let { dry, fx } = outputs;

  if (kit === 'lofi') {
    // Lo-fi : toute la batterie passe dans un passe-bas, comme un vieux sampler.
    const dryFilter = new Tone.Filter(2500, 'lowpass').connect(dry);
    const fxFilter = new Tone.Filter(3000, 'lowpass').connect(fx);
    nodes.push(dryFilter, fxFilter);
    dry = dryFilter;
    fx = fxFilter;
  }

  const settings = KIT_SETTINGS[kit];
  const kick = new Tone.MembraneSynth({
    pitchDecay: settings.kick.pitchDecay,
    octaves: settings.kick.octaves,
    envelope: { attack: 0.001, decay: settings.kick.decay, sustain: 0, release: 0.1 },
    volume: settings.kick.volume,
  }).connect(dry);
  nodes.push(kick);

  return {
    kick: (time) => kick.triggerAttackRelease(settings.kick.note, '8n', time),
    snare: noiseVoice(settings.snare, fx, nodes),
    hihat: noiseVoice(settings.hihat, fx, nodes),
    perc: noiseVoice(settings.perc, fx, nodes),
    dispose: () => nodes.forEach((node) => node.dispose()),
  };
}

// ---------------------------------------------------------------------------
// Basses (monophoniques : une note à la fois)
// ---------------------------------------------------------------------------

const BASSES: Record<BassSound, () => Tone.MonoSynth | Tone.FMSynth> = {
  // Sinusoïde pure : grave, rond, sans aigus.
  sub: () =>
    new Tone.MonoSynth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.01, decay: 0.3, sustain: 0.5, release: 0.3 },
      volume: -6,
    }),
  // La « 303 » : dent de scie + filtre résonant qui s'ouvre et se referme à chaque note.
  acid: () =>
    new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: { type: 'lowpass', Q: 8 },
      envelope: { attack: 0.005, decay: 0.2, sustain: 0.2, release: 0.1 },
      filterEnvelope: { attack: 0.001, decay: 0.18, sustain: 0.1, release: 0.1, baseFrequency: 180, octaves: 3.5 },
      volume: -14,
    }),
  // Note courte et percussive, comme une corde pincée.
  pluck: () =>
    new Tone.MonoSynth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.1 },
      filterEnvelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.1, baseFrequency: 300, octaves: 2.5 },
      volume: -6,
    }),
  // Synthèse FM : un oscillateur en module un autre, son métallique et riche.
  fm: () =>
    new Tone.FMSynth({
      harmonicity: 1,
      modulationIndex: 6,
      envelope: { attack: 0.005, decay: 0.3, sustain: 0.3, release: 0.2 },
      modulationEnvelope: { attack: 0.005, decay: 0.2, sustain: 0.2, release: 0.2 },
      volume: -10,
    }),
  square: () =>
    new Tone.MonoSynth({
      oscillator: { type: 'square' },
      filter: { type: 'lowpass', Q: 2 },
      envelope: { attack: 0.005, decay: 0.2, sustain: 0.4, release: 0.1 },
      filterEnvelope: { attack: 0.005, decay: 0.2, sustain: 0.3, release: 0.1, baseFrequency: 250, octaves: 2 },
      volume: -14,
    }),
};

export function createBass(sound: BassSound, output: Tone.InputNode): Melodic {
  const synth = BASSES[sound]().connect(output);
  return {
    play: (frequencies, time, velocity = 1) => synth.triggerAttackRelease(frequencies[0], '8n', time, velocity),
    dispose: () => synth.dispose(),
  };
}

// ---------------------------------------------------------------------------
// Accords (polyphoniques : plusieurs notes en même temps)
// ---------------------------------------------------------------------------

const CHORDS: Record<ChordSound, { create: () => Tone.PolySynth; duration: Tone.Unit.Time }> = {
  // Accord bref et sec : l'écho du dub fait le reste.
  stab: {
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.005, decay: 0.25, sustain: 0, release: 0.2 },
        volume: -20,
      }),
    duration: '16n',
  },
  // Nappe : attaque lente, son tenu, plusieurs oscillateurs légèrement désaccordés.
  pad: {
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fatsawtooth', count: 3, spread: 30 },
        envelope: { attack: 0.4, decay: 0.5, sustain: 0.7, release: 1.5 },
        volume: -26,
      }),
    duration: '2n',
  },
  // Piano électrique (type Rhodes) en synthèse FM.
  keys: {
    create: () =>
      new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3,
        modulationIndex: 2,
        envelope: { attack: 0.005, decay: 1.2, sustain: 0.1, release: 1 },
        volume: -16,
      }),
    duration: '4n',
  },
  // Orgue : addition de quelques harmoniques, son tenu tant que la note dure.
  organ: {
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine4' },
        envelope: { attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.1 },
        volume: -22,
      }),
    duration: '8n',
  },
  pluck: {
    create: () =>
      new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.2 },
        volume: -14,
      }),
    duration: '16n',
  },
  // Cloches : FM avec un rapport de fréquences non entier → son inharmonique.
  bell: {
    create: () =>
      new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3.01,
        modulationIndex: 12,
        envelope: { attack: 0.001, decay: 1.5, sustain: 0, release: 1.5 },
        modulationEnvelope: { attack: 0.001, decay: 0.8, sustain: 0, release: 0.5 },
        volume: -22,
      }),
    duration: '8n',
  },
};

export function createChords(sound: ChordSound, output: Tone.InputNode): Melodic {
  const { create, duration } = CHORDS[sound];
  const synth = create().connect(output);
  return {
    play: (frequencies, time, velocity = 1) => synth.triggerAttackRelease(frequencies, duration, time, velocity),
    dispose: () => synth.dispose(),
  };
}

// ---------------------------------------------------------------------------
// Mélodie
// ---------------------------------------------------------------------------

const LEADS: Record<Exclude<LeadSound, 'none'>, { create: () => Tone.Synth | Tone.FMSynth | Tone.MonoSynth; duration: Tone.Unit.Time }> = {
  bell: {
    create: () =>
      new Tone.FMSynth({
        harmonicity: 3.01,
        modulationIndex: 10,
        envelope: { attack: 0.001, decay: 1, sustain: 0, release: 1 },
        volume: -16,
      }),
    duration: '8n',
  },
  pluck: {
    create: () =>
      new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.2 },
        volume: -10,
      }),
    duration: '16n',
  },
  square: {
    create: () =>
      new Tone.Synth({
        oscillator: { type: 'square' },
        envelope: { attack: 0.005, decay: 0.1, sustain: 0.3, release: 0.1 },
        volume: -22,
      }),
    duration: '16n',
  },
  saw: {
    create: () =>
      new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        filter: { type: 'lowpass', Q: 3 },
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.2 },
        filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0.3, release: 0.2, baseFrequency: 600, octaves: 3 },
        volume: -20,
      }),
    duration: '16n',
  },
  flute: {
    create: () =>
      new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.06, decay: 0.1, sustain: 0.7, release: 0.3 },
        volume: -12,
      }),
    duration: '8n',
  },
};

export function createLead(sound: LeadSound, output: Tone.InputNode): Melodic {
  if (sound === 'none') return { play: () => undefined, dispose: () => undefined };
  const { create, duration } = LEADS[sound];
  const synth = create().connect(output);
  return {
    play: (frequencies, time, velocity = 1) => synth.triggerAttackRelease(frequencies[0], duration, time, velocity),
    dispose: () => synth.dispose(),
  };
}
