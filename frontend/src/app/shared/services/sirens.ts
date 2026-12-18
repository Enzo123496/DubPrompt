import * as Tone from 'tone';

/** Une sirène : elle hurle tant qu'on la tient (start), puis s'éteint (stop). */
export interface Siren {
  start(): void;
  stop(): void;
}

export type SirenType = 'festival' | 'dub';

/** Ce qu'on démarre et arrête : oscillateurs, LFO, chorus. */
interface Startable {
  start(time?: number): unknown;
  stop(time?: number): unknown;
}

/**
 * Les oscillateurs d'une sirène ne tournent que quand elle sert. Avant, ils tournaient
 * en permanence dès le Play, en silence : ce calcul inutile (dont une réverb de 7 s)
 * surchargeait les appareils moins puissants qu'un Mac, et toute la musique grésillait.
 */
class Sleeper {
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly parts: Startable[]) {}

  /** Démarre tout (si ce n'est pas déjà fait) et annule un arrêt prévu. */
  wake(time: number): void {
    clearTimeout(this.timer);
    if (this.running) return;
    this.parts.forEach((part) => part.start(time));
    this.running = true;
  }

  /** Arrête tout une fois la queue du son terminée. */
  sleepAfter(seconds: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.parts.forEach((part) => part.stop());
      this.running = false;
    }, seconds * 1000);
  }
}

/**
 * Sirène de festival, façon sirène d'alerte géante qu'on entend avant un drop sur une main stage.
 *
 * - Au départ, le son gonfle et monte de deux octaves en deux secondes.
 * - Tenue : il plane en haut avec un léger vibrato.
 * - Au relâchement, il redescend lentement en s'éteignant (le « wind-down » des sirènes à moteur).
 *
 * Pour qu'elle sonne énorme :
 *   2 « fat » oscillateurs (5 dents de scie et 3 carrés légèrement désaccordés) + un sub une octave en dessous
 *   → enveloppe de volume → saturation légère → filtre qui s'ouvre avec la hauteur
 *   → chorus stéréo → grande réverb de 7 s → élargisseur stéréo
 * Une seule « hauteur » (Signal) pilote tous les oscillateurs : on la fait glisser, tout suit.
 */
export class FestivalSiren implements Siren {
  private readonly pitch = new Tone.Signal({ value: 150, units: 'frequency' });
  private readonly gate = new Tone.AmplitudeEnvelope({ attack: 0.35, decay: 0.01, sustain: 1, release: 2.8 });
  private readonly sleeper: Sleeper;

  constructor(output: Tone.InputNode) {
    const saw = new Tone.FatOscillator({ type: 'sawtooth', count: 5, spread: 45, volume: -14 });
    const square = new Tone.FatOscillator({ type: 'square', count: 3, spread: 25, volume: -22 });
    const sub = new Tone.Oscillator({ type: 'sine', volume: -10 });

    // Hauteur commune : les deux couches à la note, le sub une octave plus bas.
    this.pitch.connect(saw.frequency);
    this.pitch.connect(square.frequency);
    this.pitch.connect(new Tone.Multiply(0.5).connect(sub.frequency));

    // Vibrato : ± 25 centièmes de demi-ton, 5,5 fois par seconde.
    const vibrato = new Tone.LFO({ frequency: 5.5, min: -25, max: 25 });
    vibrato.connect(saw.detune);
    vibrato.connect(square.detune);

    // Le filtre suit la hauteur (4 fois la fréquence) : plus la sirène monte, plus elle est brillante.
    const filter = new Tone.Filter({ type: 'lowpass', Q: 1.5 });
    this.pitch.connect(new Tone.Multiply(4).connect(filter.frequency));

    const drive = new Tone.Distortion({ distortion: 0.3, oversample: '2x', wet: 0.35 });
    const chorus = new Tone.Chorus({ frequency: 1.5, delayTime: 4, depth: 0.7, wet: 0.5 });
    const reverb = new Tone.Reverb({ decay: 7, preDelay: 0.04, wet: 0.45 });
    const widener = new Tone.StereoWidener(0.7);

    saw.connect(this.gate);
    square.connect(this.gate);
    sub.connect(this.gate);
    this.gate.chain(drive, filter, chorus, reverb, widener, output);

    this.sleeper = new Sleeper([saw, square, sub, vibrato, chorus]);
  }

  start(): void {
    const now = Tone.now();
    this.sleeper.wake(now);
    // On repart de la hauteur actuelle : relancée pendant la descente, elle remonte sans à-coup.
    this.pitch.cancelAndHoldAtTime(now);
    this.pitch.exponentialRampToValueAtTime(880, now + 2.2);
    this.gate.triggerAttack(now);
  }

  stop(): void {
    const now = Tone.now();
    this.pitch.cancelAndHoldAtTime(now);
    this.pitch.exponentialRampToValueAtTime(140, now + 3);
    this.gate.triggerRelease(now);
    this.sleeper.sleepAfter(3.5); // relâchement de 2,8 s, plus une marge
  }
}

/**
 * Sirène dub des sound systems reggae : un oscillateur dont la hauteur est balancée
 * par un LFO (oscillateur lent). Elle monte et accélère tant qu'on la tient.
 */
export class DubSiren implements Siren {
  private readonly gate = new Tone.AmplitudeEnvelope({ attack: 0.03, decay: 0.01, sustain: 1, release: 0.6 });
  private readonly osc = new Tone.Oscillator({ type: 'triangle', volume: -10 });
  private readonly lfo = new Tone.LFO({ frequency: 5, min: 420, max: 900, type: 'triangle' });
  private readonly sleeper = new Sleeper([this.lfo, this.osc]);

  /** `echo` : la dub siren part aussi dans l'écho, c'est ce qui fait son son. */
  constructor(output: Tone.InputNode, echo: Tone.InputNode) {
    this.lfo.connect(this.osc.frequency);
    this.osc.connect(this.gate);
    this.gate.connect(output);
    this.gate.connect(echo);
  }

  start(): void {
    const now = Tone.now();
    this.sleeper.wake(now);
    this.osc.detune.cancelScheduledValues(now);
    this.osc.detune.setValueAtTime(-500, now);
    this.osc.detune.linearRampToValueAtTime(700, now + 2);
    this.lfo.frequency.cancelScheduledValues(now);
    this.lfo.frequency.setValueAtTime(3, now);
    this.lfo.frequency.linearRampToValueAtTime(9, now + 2);
    this.gate.triggerAttack(now);
  }

  stop(): void {
    this.gate.triggerRelease(Tone.now());
    this.sleeper.sleepAfter(1); // relâchement de 0,6 s, plus une marge
  }
}
