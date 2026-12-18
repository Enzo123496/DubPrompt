import { Injectable, signal } from '@angular/core';
import * as Tone from 'tone';
import { DEFAULT_RECIPE, PatternTrack, Recipe } from '../models/recipe.model';
import { chordFrequencies, degreeFrequency } from './music-theory';
import { createBass, createChords, createKit, createLead, DrumKit, Melodic } from './instruments';
import { evolve } from './pattern-tools';
import { DjRack } from './dj-rack';
import { SirenType } from './sirens';
import { BUILD_STEPS, buildPhase, buildStep, KillGroup, Kills, NO_KILLS, playedIndex, Roll, startRoll } from './performance';
import { SOFT_CLIP_HEADROOM, softClipCurve } from './soft-clip';

/** État de la montée : rien, en attente de la prochaine mesure, ou en train de monter. */
export type BuildState = 'idle' | 'armed' | 'rising';

/** Les effets communs, créés une seule fois. */
interface Effects {
  limiter: Tone.Limiter;
  rack: DjRack;
  filter: Tone.Filter;
  delay: Tone.FeedbackDelay;
  reverb: Tone.Reverb;
}

/** Les « oreilles » branchées sur la sortie, pour l'affichage et l'enregistrement. */
interface Taps {
  fft: Tone.FFT;
  waveform: Tone.Waveform;
  meter: Tone.Meter;
  /** Échantillons bruts gauche et droite, pour les visuels MilkDrop. */
  stereo: Tone.Analyser;
  recorder?: Tone.Recorder;
}

/** Les instruments actuels et le nom du son qu'ils jouent (pour savoir quand les remplacer). */
interface Voices {
  kit: { name: Recipe['kit']; instrument: DrumKit };
  bass: { name: Recipe['bassSound']; instrument: Melodic };
  chords: { name: Recipe['chordSound']; instrument: Melodic };
  lead: { name: Recipe['leadSound']; instrument: Melodic };
}

/**
 * Le moteur audio : il joue la recette en boucle avec Tone.js.
 *
 * Principe : le Transport de Tone.js appelle `tick()` à chaque double-croche
 * (16 fois par mesure). `tick()` lit la recette *actuelle* et déclenche les
 * instruments dont le motif contient un "x" (ou un chiffre) à ce pas.
 * - un réglage (curseur) s'applique tout de suite ;
 * - une nouvelle composition attend le début de la mesure suivante, pour que
 *   le changement tombe en rythme (comme un DJ qui enchaîne sur le temps fort).
 */
@Injectable({ providedIn: 'root' })
export class AudioEngineService {
  readonly recipe = signal<Recipe>(DEFAULT_RECIPE);
  readonly playing = signal(false);
  /** Pas en cours (0 à 15) et mesure en cours, pour l'affichage. -1 = arrêté. */
  readonly step = signal(-1);
  readonly bar = signal(0);
  /** Vrai quand une nouvelle recette attend la prochaine mesure. */
  readonly waiting = signal(false);
  /** Évolution automatique : la boucle mute un peu toutes les 4 mesures. */
  readonly evolving = signal(false);
  /** Vrai pendant un enregistrement de la sortie audio. */
  readonly recording = signal(false);
  /** L'enregistrement n'est possible que si le navigateur a MediaRecorder. */
  readonly canRecord = Tone.Recorder.supported;

  // --- Performance DJ ---
  /** Pistes coupées (kill). */
  readonly kills = signal<Kills>(NO_KILLS);
  /** Filtre DJ bipolaire, de -1 (étouffé) à 1 (aigus seuls). */
  readonly djFilter = signal(0);
  /** Vrai pendant un echo throw. */
  readonly throwing = signal(false);
  readonly siren = signal(false);
  /** Sirène choisie : géante de festival, ou dub des sound systems. */
  readonly sirenType = signal<SirenType>('festival');
  /** Longueur du loop roll en cours, en pas (null = pas de roll). */
  readonly roll = signal<number | null>(null);
  readonly build = signal<BuildState>('idle');
  /** Avancement de la montée, de 0 à 1. */
  readonly buildProgress = signal(0);
  /** Montée tenue par le signe 🤙 : le drop attend qu'on enlève la main. */
  readonly buildHeld = signal(false);
  /** Vrai pendant un court instant au moment du drop, pour le flash à l'écran. */
  readonly dropFlash = signal(false);

  private effects?: Effects;
  private taps?: Taps;
  private voices?: Voices;
  private pending?: Recipe;
  private stepIndex = 0;
  private rollState?: Roll;
  /** Force de l'echo throw (0 à 1), ou null quand il est relâché. */
  private throwAmount: number | null = null;
  /** Pas (compteur réel) où commence la montée. */
  private buildStart?: number;
  /** La main a quitté le signe 🤙 : le drop part au pas suivant. */
  private dropRequested = false;

  async play(): Promise<void> {
    // Les navigateurs n'autorisent le son qu'après une action de l'utilisateur (clic).
    await Tone.start();
    this.effects ??= this.buildEffects();
    if (this.pending) this.applyPending();
    this.apply(this.recipe());
    Tone.getTransport().start();
    this.playing.set(true);
  }

  stop(): void {
    Tone.getTransport().stop();
    if (this.build() !== 'idle') this.cancelBuild();
    this.setRoll(null);
    this.stepIndex = 0;
    this.step.set(-1);
    this.bar.set(0);
    this.playing.set(false);
  }

  /** Nouvelle recette (composition, preset) : appliquée à la prochaine mesure si ça joue. */
  load(recipe: Recipe): void {
    if (this.playing()) {
      this.pending = recipe;
      this.waiting.set(true);
    } else {
      this.apply(recipe);
    }
  }

  /** Modification d'une partie de la recette (curseur, son, case du séquenceur) : immédiate. */
  update(changes: Partial<Recipe>): void {
    if (this.pending) this.pending = { ...this.pending, ...changes };
    this.apply({ ...this.recipe(), ...changes });
  }

  /** Allume ou éteint une case du séquenceur. */
  toggleStep(track: PatternTrack, index: number): void {
    const pattern = this.recipe()[track];
    const value = pattern[index] === 'x' ? '.' : 'x';
    this.update({ [track]: pattern.slice(0, index) + value + pattern.slice(index + 1) });
  }

  /** Bouton « Variation » : plusieurs petites mutations d'un coup. */
  vary(): void {
    let recipe = this.pending ?? this.recipe();
    for (let i = 0; i < 3; i++) recipe = evolve(recipe);
    this.load(recipe);
  }

  toggleEvolution(): void {
    this.evolving.update((value) => !value);
  }

  /**
   * Spectre de la sortie (en décibels, des graves vers les aigus) et forme d'onde (-1 à 1).
   * `null` tant que le son n'a jamais été lancé. Lus à chaque image par le visualiseur.
   */
  spectrum(): Float32Array | null {
    return this.taps?.fft.getValue() ?? null;
  }

  waveform(): Float32Array | null {
    return this.taps?.waveform.getValue() ?? null;
  }

  /**
   * Les 1 024 derniers échantillons de la sortie, canal gauche et canal droit (-1 à 1).
   * `null` tant que le son n'a jamais été lancé. Lus à chaque image par les visuels MilkDrop.
   */
  stereoSamples(): [Float32Array, Float32Array] | null {
    const value = this.taps?.stereo.getValue();
    if (!value) return null;
    return Array.isArray(value) ? [value[0], value[1] ?? value[0]] : [value, value];
  }

  /** Niveau gauche et droite de 0 à 1, pour le vu-mètre (échelle de -48 dB à 0 dB). */
  levels(): [number, number] {
    const value = this.taps?.meter.getValue() ?? -Infinity;
    const [left, right] = Array.isArray(value) ? [value[0], value[1] ?? value[0]] : [value, value];
    const toRatio = (db: number) => Math.min(1, Math.max(0, (db + 48) / 48));
    return [toRatio(left), toRatio(right)];
  }

  // -------------------------------------------------------------------------
  // Performance DJ
  // -------------------------------------------------------------------------

  /** Coupe ou relance un groupe de pistes, dès le pas suivant. */
  toggleKill(group: KillGroup): void {
    this.kills.update((kills) => ({ ...kills, [group]: !kills[group] }));
  }

  setKill(group: KillGroup, killed: boolean): void {
    this.kills.update((kills) => ({ ...kills, [group]: killed }));
  }

  setDjFilter(value: number): void {
    this.djFilter.set(value);
    this.effects?.rack.setFilter(value);
  }

  /**
   * Echo throw : l'écho part fort et se répète longtemps. `amount` de 0 à 1,
   * `null` pour relâcher (l'écho revient au réglage de la recette).
   */
  echoThrow(amount: number | null): void {
    this.throwAmount = amount;
    this.throwing.set(amount !== null && amount > 0);
    if (this.effects) this.applyDelay(this.recipe());
  }

  sirenStart(): void {
    if (!this.effects || this.siren()) return;
    this.effects.rack.sirenStart(this.sirenType());
    this.siren.set(true);
  }

  sirenStop(): void {
    if (!this.siren()) return;
    this.effects?.rack.sirenStop(this.sirenType());
    this.siren.set(false);
  }

  /** Change de sirène (celle en train de hurler s'arrête d'abord). */
  setSirenType(type: SirenType): void {
    this.sirenStop();
    this.sirenType.set(type);
  }

  /** Loop roll de `length` pas (1 = 1/16, 4 = 1/4…), ou null pour relâcher. */
  setRoll(length: number | null): void {
    this.rollState = length ? startRoll(this.stepIndex, length) : undefined;
    this.roll.set(length);
  }

  /** Lance une montée de 4 mesures au début de la prochaine mesure, ou l'annule. */
  toggleBuild(): void {
    if (this.build() !== 'idle') {
      this.cancelBuild();
      return;
    }
    if (!this.playing()) return;
    this.buildStart = Math.ceil(this.stepIndex / 16) * 16;
    this.build.set('armed');
  }

  /**
   * Montée tenue (signe 🤙) : elle part au début de la prochaine mesure, monte sur 4 mesures,
   * puis reste au sommet de la tension tant qu'on tient. Le drop attend releaseBuild().
   */
  holdBuild(): void {
    if (!this.playing()) return;
    if (this.build() === 'idle') {
      this.buildStart = Math.ceil(this.stepIndex / 16) * 16;
      this.build.set('armed');
    }
    this.dropRequested = false;
    this.buildHeld.set(true);
  }

  /** La main quitte le signe 🤙 : drop au pas suivant (ou annulation si la montée n'a pas commencé). */
  releaseBuild(): void {
    if (!this.buildHeld()) return;
    if (this.buildStart !== undefined && this.stepIndex < this.buildStart) {
      this.cancelBuild();
      return;
    }
    this.dropRequested = true;
  }

  private cancelBuild(): void {
    this.buildStart = undefined;
    this.dropRequested = false;
    this.buildHeld.set(false);
    this.effects?.rack.riserStop(Tone.now(), false);
    this.build.set('idle');
    this.buildProgress.set(0);
  }

  /** Démarre l'enregistrement de ce qui sort des haut-parleurs (effets compris). */
  async startRecording(): Promise<void> {
    if (!this.taps || !this.canRecord || this.recording()) return;
    this.taps.recorder ??= new Tone.Recorder();
    this.effects!.limiter.connect(this.taps.recorder);
    await this.taps.recorder.start();
    this.recording.set(true);
  }

  /** Arrête l'enregistrement et renvoie le fichier audio (webm, ogg ou mp4 selon le navigateur). */
  async stopRecording(): Promise<Blob | null> {
    const recorder = this.taps?.recorder;
    if (!recorder || !this.recording()) return null;
    this.recording.set(false);
    const blob = await recorder.stop();
    this.effects!.limiter.disconnect(recorder);
    return blob;
  }

  /**
   * Chaîne des effets :
   *   instruments « fx » → filtre → écho → réverb → rack DJ → limiteur → haut-parleurs
   *   kick et basse (« dry ») ───────────────────→ rack DJ
   * Le limiteur alimente aussi le spectre, la forme d'onde, le vu-mètre et l'enregistreur.
   * Le kick et la basse restent secs, comme en dub où l'écho est réservé au reste.
   */
  private buildEffects(): Effects {
    // Sortie : gain -4 dB → limiteur → écrêtage doux. Sans ça, les pics montaient à 1,4
    // et Windows/Android les coupaient net : le son grésillait partout sauf sur Mac.
    const softClipper = new Tone.WaveShaper(softClipCurve, 4096).toDestination();
    const headroom = new Tone.Gain(1 / SOFT_CLIP_HEADROOM).connect(softClipper);
    const limiter = new Tone.Limiter(-3).connect(headroom);
    const master = new Tone.Gain(Tone.dbToGain(-4)).connect(limiter);
    const rack = new DjRack(master);
    const reverb = new Tone.Reverb({ decay: 4, wet: 0.3 }).connect(rack.input);
    const delay = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.4, wet: 0.3 }).connect(reverb);
    const filter = new Tone.Filter({ type: 'lowpass', frequency: 2000, Q: 1 }).connect(delay);
    rack.addSirens(delay);
    rack.setFilter(this.djFilter());

    // Analyseurs en parallèle de la sortie : ils écoutent sans modifier le son.
    this.taps = {
      fft: new Tone.FFT({ size: 256, smoothing: 0.7 }),
      waveform: new Tone.Waveform(512),
      meter: new Tone.Meter({ channelCount: 2, smoothing: 0.8 }),
      stereo: new Tone.Analyser({ type: 'waveform', size: 1024, channels: 2 }),
    };
    limiter.fan(this.taps.fft, this.taps.waveform, this.taps.meter, this.taps.stereo);

    const transport = Tone.getTransport();
    transport.swingSubdivision = '16n';
    transport.scheduleRepeat((time) => this.tick(time), '16n');
    return { limiter, rack, filter, delay, reverb };
  }

  /**
   * Met la recette en place : signal pour l'affichage, instruments et effets pour le son.
   * Les champs absents sont complétés par la recette par défaut : un preset enregistré
   * avec une ancienne version de l'application reste jouable.
   * `time` est fourni quand on est appelé depuis tick() (voir applyParameters).
   */
  private apply(recipe: Recipe, time?: number): void {
    const complete = { ...DEFAULT_RECIPE, ...recipe };
    this.recipe.set(complete);
    if (!this.effects) return; // le son sera préparé au premier « Play »
    this.syncVoices(complete);
    this.applyParameters(complete, time);
  }

  private applyPending(time?: number): void {
    const recipe = this.pending!;
    this.pending = undefined;
    this.waiting.set(false);
    this.apply(recipe, time);
  }

  /** Remplace uniquement les instruments dont le son a changé. */
  private syncVoices(recipe: Recipe): void {
    const { rack, filter: fx } = this.effects!;
    const dry = rack.input;
    const current = this.voices;

    const kit =
      current?.kit.name === recipe.kit ? current.kit : { name: recipe.kit, instrument: createKit(recipe.kit, { dry, fx }) };
    const bass =
      current?.bass.name === recipe.bassSound
        ? current.bass
        : { name: recipe.bassSound, instrument: createBass(recipe.bassSound, dry) };
    const chords =
      current?.chords.name === recipe.chordSound
        ? current.chords
        : { name: recipe.chordSound, instrument: createChords(recipe.chordSound, fx) };
    const lead =
      current?.lead.name === recipe.leadSound
        ? current.lead
        : { name: recipe.leadSound, instrument: createLead(recipe.leadSound, fx) };

    // Les anciens instruments remplacés sont détruits pour libérer la mémoire audio.
    if (current) {
      if (kit !== current.kit) this.disposeLater(current.kit.instrument);
      if (bass !== current.bass) this.disposeLater(current.bass.instrument);
      if (chords !== current.chords) this.disposeLater(current.chords.instrument);
      if (lead !== current.lead) this.disposeLater(current.lead.instrument);
    }
    this.voices = { kit, bass, chords, lead };
  }

  /**
   * On attend 3 secondes avant de détruire un instrument : ses dernières notes
   * (déjà programmées, ou en train de résonner) peuvent ainsi se terminer
   * normalement. Le détruire tout de suite couperait le son, voire provoquerait
   * une erreur sur une note programmée.
   */
  private disposeLater(instrument: { dispose(): void }): void {
    setTimeout(() => instrument.dispose(), 3000);
  }

  /**
   * Traduit les réglages 0→1 de la recette en valeurs audio réelles.
   * Chaque changement est une rampe de 0,3 s, qui démarre à `time` si on est dans tick()
   * (l'instant musical exact), sinon tout de suite.
   */
  private applyParameters(recipe: Recipe, time?: number): void {
    const effects = this.effects!;
    const transport = Tone.getTransport();
    transport.bpm.rampTo(recipe.bpm, 0.3, time);
    transport.swing = recipe.swing * 0.6;
    // Brillance : fréquence de coupure de 200 Hz (sourd) à 12 800 Hz (brillant).
    effects.filter.frequency.rampTo(200 * 2 ** (recipe.brightness * 6), 0.3, time);
    this.applyDelay(recipe, time);
    effects.reverb.wet.rampTo(recipe.reverb * 0.8, 0.3, time);
  }

  /**
   * Écho : la réinjection reste sous 0,75 pour ne pas saturer.
   * Pendant un echo throw, elle monte jusqu'à 0,85 : les répétitions durent longtemps.
   */
  private applyDelay(recipe: Recipe, time?: number): void {
    const { delay } = this.effects!;
    let feedback = 0.15 + recipe.delay * 0.6;
    let wet = 0.1 + recipe.delay * 0.5;
    const amount = this.throwAmount ?? 0;
    if (amount > 0) {
      feedback = Math.max(feedback, 0.3 + amount * 0.55);
      wet = Math.max(wet, amount);
    }
    const ramp = this.throwAmount === null ? 0.3 : 0.05;
    delay.feedback.rampTo(feedback, ramp, time);
    delay.wet.rampTo(wet, ramp, time);
  }

  /** Appelé 16 fois par mesure. `time` est l'instant exact (horloge audio) du pas. */
  private tick(time: number): void {
    // Les mesures (composition en attente, évolution, montée) suivent le temps réel…
    const realStep = this.stepIndex % 16;
    const realBar = Math.floor(this.stepIndex / 16);

    // Début de mesure : on applique la composition en attente, ou une évolution.
    if (realStep === 0) {
      if (this.pending) this.applyPending(time);
      else if (this.evolving() && realBar > 0 && realBar % 4 === 0) this.apply(evolve(this.recipe()), time);
    }

    // … mais les notes jouées suivent le loop roll, s'il y en a un.
    const index = playedIndex(this.stepIndex, this.rollState);
    const step = index % 16;
    const barCount = Math.floor(index / 16);

    const recipe = this.recipe();
    const kills = this.kills();
    const { kit, bass, chords, lead } = this.voices!;
    const bar = barCount % recipe.chords.length;
    const chordDegree = recipe.chords[bar];
    const tension = this.tickBuild(time, kit.instrument);

    if (!kills.kick && !tension && recipe.kick[step] === 'x') kit.instrument.kick(time);
    if (!kills.drums) {
      if (recipe.snare[step] === 'x') kit.instrument.snare(time);
      if (recipe.perc[step] === 'x') kit.instrument.perc(time, 0.8);
      // Densité : ajoute au hasard des charleys « fantômes », plus doux.
      if (recipe.hihat[step] === 'x') kit.instrument.hihat(time);
      else if (Math.random() < recipe.density * 0.3) kit.instrument.hihat(time, 0.4);
    }

    // Densité : avec une densité faible, certaines notes de basse sont sautées.
    const bassDegree = recipe.bass[step];
    if (!kills.bass && !tension && bassDegree !== '.' && Math.random() < 0.5 + recipe.density * 0.5) {
      // Le chiffre est relatif à l'accord en cours : la basse suit l'harmonie.
      const degree = chordDegree + Number(bassDegree) - 1;
      bass.instrument.play([degreeFrequency(recipe.key, recipe.scale, degree, 2)], time);
    }
    if (!kills.chords && recipe.chord[step] === 'x') {
      chords.instrument.play(chordFrequencies(recipe.key, recipe.scale, chordDegree, 3), time);
    }
    // La mélodie suit la gamme (pas l'accord), une octave au-dessus des accords.
    const leadDegree = recipe.lead[step];
    if (!kills.lead && leadDegree !== '.') {
      lead.instrument.play([degreeFrequency(recipe.key, recipe.scale, Number(leadDegree), 4)], time, 0.8);
    }

    // Le son est programmé un peu en avance : Draw met l'affichage à jour
    // au moment où on l'entend vraiment.
    Tone.getDraw().schedule(() => {
      this.step.set(step);
      this.bar.set(bar);
    }, time);
    this.stepIndex++;
  }

  /**
   * La montée, pas à pas : souffle et filtre au départ, caisse claire qui accélère,
   * puis le drop (crash, basses qui reviennent) au début de la 5e mesure.
   * Renvoie vrai pendant la dernière mesure, où kick et basse se taisent.
   */
  private tickBuild(time: number, kit: DrumKit): boolean {
    if (this.buildStart === undefined) return false;
    const position = this.stepIndex - this.buildStart;
    const phase = buildPhase(position, this.buildHeld(), this.dropRequested);
    if (phase === 'wait') return false;

    const rack = this.effects!.rack;
    if (position === 0) {
      rack.riserStart(time, Tone.Time('4m').toSeconds());
      Tone.getDraw().schedule(() => this.build.set('rising'), time);
    }

    if (phase === 'drop') {
      rack.riserStop(time, true);
      this.buildStart = undefined;
      this.dropRequested = false;
      this.buildHeld.set(false);
      Tone.getDraw().schedule(() => {
        this.build.set('idle');
        this.buildProgress.set(0);
        this.dropFlash.set(true);
        setTimeout(() => this.dropFlash.set(false), 500);
      }, time);
      return false;
    }

    // Montée tenue au-delà de 4 mesures : on reste sur la dernière (roulement, tension).
    const { snare, tension, progress } = buildStep(Math.min(position, BUILD_STEPS - 1));
    if (snare !== null) kit.snare(time, snare);
    Tone.getDraw().schedule(() => this.buildProgress.set(progress), time);
    return tension;
  }
}
