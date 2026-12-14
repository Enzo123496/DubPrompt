import * as Tone from 'tone';
import { DubSiren, FestivalSiren, Siren, SirenType } from './sirens';

/**
 * Le « rack DJ » : les sons et filtres de performance, placés juste avant le limiteur.
 *
 *   tout le mix → master → passe-bas DJ → passe-haut DJ → passe-haut de montée → limiteur
 *   sirènes ────→ master (la sirène dub va aussi dans l'écho, voir addSirens)
 *   souffle de montée, crash ─→ master
 *
 * Le filtre DJ est « bipolaire » : un seul réglage de -1 à 1.
 *   -1 → passe-bas fermé (son étouffé, comme sous l'eau)
 *    0 → les deux filtres grands ouverts : on n'entend aucune différence
 *   +1 → passe-haut fermé (il ne reste que les aigus, plus de basse)
 */
export class DjRack {
  /** L'entrée du rack : tous les instruments et la réverb s'y branchent. */
  readonly input = new Tone.Gain();

  private readonly lowpass = new Tone.Filter({ type: 'lowpass', frequency: 20000, Q: 2 });
  private readonly highpass = new Tone.Filter({ type: 'highpass', frequency: 10, Q: 2 });
  private readonly buildFilter = new Tone.Filter({ type: 'highpass', frequency: 10, Q: 1 });

  private sirens?: Record<SirenType, Siren>;

  // Montée : un souffle blanc dont le filtre s'ouvre, puis un crash au moment du drop.
  private readonly riserFilter = new Tone.Filter({ type: 'bandpass', frequency: 300, Q: 1.5 });
  private readonly riser = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 1, decay: 0, sustain: 1, release: 0.05 },
    volume: -14,
  });
  private readonly crashFilter = new Tone.Filter({ type: 'highpass', frequency: 4000 });
  private readonly crash = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 1.8, sustain: 0 },
    volume: -12,
  });

  constructor(output: Tone.InputNode) {
    this.input.chain(this.lowpass, this.highpass, this.buildFilter, output);

    this.riser.chain(this.riserFilter, this.input);
    this.crash.chain(this.crashFilter, this.input);
  }

  /** Crée les sirènes. L'écho est créé après le rack, d'où cette étape séparée. */
  addSirens(delay: Tone.InputNode): void {
    this.sirens = {
      festival: new FestivalSiren(this.input),
      dub: new DubSiren(this.input, delay),
    };
  }

  /** Filtre DJ bipolaire, `value` de -1 à 1 (échelle en octaves, comme l'oreille). */
  setFilter(value: number): void {
    const low = value < 0 ? 20000 * 2 ** (value * 7) : 20000; // -1 → ~160 Hz
    const high = value > 0 ? 10 * 2 ** (value * 10) : 10; // +1 → ~10 kHz
    this.lowpass.frequency.rampTo(low, 0.05);
    this.highpass.frequency.rampTo(high, 0.05);
  }

  sirenStart(type: SirenType): void {
    this.sirens?.[type].start();
  }

  sirenStop(type: SirenType): void {
    this.sirens?.[type].stop();
  }

  /** Démarre la montée à `time`, pendant `duration` secondes. */
  riserStart(time: number, duration: number): void {
    this.riser.envelope.attack = duration;
    this.riser.triggerAttack(time);
    this.riserFilter.frequency.setValueAtTime(300, time);
    this.riserFilter.frequency.exponentialRampToValueAtTime(9000, time + duration);
    // Le mix perd peu à peu ses basses : on « respire » avant de tout relâcher au drop.
    this.buildFilter.frequency.setValueAtTime(10, time);
    this.buildFilter.frequency.exponentialRampToValueAtTime(700, time + duration);
  }

  /** Fin de la montée : le souffle s'arrête et les basses reviennent d'un coup. */
  riserStop(time: number, withCrash: boolean): void {
    this.riser.triggerRelease(time);
    this.buildFilter.frequency.cancelScheduledValues(time);
    this.riserFilter.frequency.cancelScheduledValues(time);
    this.buildFilter.frequency.setValueAtTime(10, time);
    if (withCrash) this.crash.triggerAttackRelease('1n', time);
  }
}
