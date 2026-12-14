import { Component, computed, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Composition,
  DEFAULT_PADS,
  Health,
  KIT_LABELS,
  PAD_COLORS,
  SCALE_LABELS,
  WeightedPrompt,
} from './shared/models/recipe.model';
import { ApiService } from './shared/services/api.service';
import { AudioEngineService } from './shared/services/audio-engine.service';
import { PromptPadsComponent } from './components/prompt-pads/prompt-pads';
import { LiveControlsComponent } from './components/live-controls/live-controls';
import { StepGridComponent } from './components/step-grid/step-grid';
import { CompositionsComponent } from './components/compositions/compositions';
import { AccountComponent } from './components/account/account';
import { AuthService } from './shared/services/auth.service';
import { VisualizerComponent } from './components/visualizer/visualizer';
import { VuMeterComponent } from './components/vu-meter/vu-meter';
import { DjPanelComponent } from './components/dj-panel/dj-panel';
import { MilkdropComponent } from './components/milkdrop/milkdrop';
import { IsfRackComponent } from './components/isf-rack/isf-rack';
import { HandControlComponent } from './components/hand-control/hand-control';
import { TapTempo } from './shared/services/tap-tempo';
import { STAGE_PANELS, StageModeService, StagePanel } from './shared/services/stage-mode.service';
import { HandTrackingService } from './shared/services/hand-tracking.service';

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/**
 * Composant racine : il relie les composants d'affichage au moteur audio et à l'API.
 * Les composants enfants ne font pas d'appels HTTP : ils émettent des événements.
 */
@Component({
  selector: 'app-root',
  imports: [
    PromptPadsComponent,
    LiveControlsComponent,
    StepGridComponent,
    CompositionsComponent,
    AccountComponent,
    VisualizerComponent,
    VuMeterComponent,
    DjPanelComponent,
    MilkdropComponent,
    IsfRackComponent,
    HandControlComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: {
    '[class.playing]': 'engine.playing()',
    '[class.pulse]': 'pulse()',
    '[class.downbeat]': 'engine.step() === 0',
    '[class.drop]': 'engine.dropFlash()',
    '[class.stage-mode]': 'stage.active()',
    '[class.stage-left]': "stage.side() === 'left'",
    '[class.stage-wide]': 'stage.wide()',
    '[class.hand-on]': "tracking.status() === 'on'",
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'onKeyup($event)',
    '(window:blur)': 'releaseHolds()',
  },
})
export class AppComponent {
  readonly engine = inject(AudioEngineService);
  private readonly api = inject(ApiService);

  readonly pads = signal<WeightedPrompt[]>(DEFAULT_PADS);
  /** Mode live : bouger un curseur fait évoluer la musique tout de suite. */
  readonly live = signal(true);
  readonly loading = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly health = signal<Health | null>(null);
  readonly auth = inject(AuthService);
  /** Les compositions de l'utilisateur connecté, les plus récentes d'abord. */
  readonly compositions = signal<Composition[]>([]);
  /** La composition chargée ou enregistrée en dernier : « Mettre à jour » la réenregistre. */
  readonly currentCompositionId = signal<string | null>(null);
  readonly saving = signal(false);

  readonly scaleLabel = computed(() => SCALE_LABELS[this.engine.recipe().scale]);
  readonly kitLabel = computed(() => KIT_LABELS[this.engine.recipe().kit]);
  readonly padColors = PAD_COLORS;
  /** Couleurs des pads actifs : elles colorent le visualiseur. */
  readonly activeColors = computed(() =>
    this.pads().flatMap((pad, i) => (pad.weight > 0 ? [PAD_COLORS[i % PAD_COLORS.length]] : [])),
  );
  /** Temps en cours dans la mesure (0 à 3), pour les 4 voyants du métronome. */
  readonly beat = computed(() => Math.floor(this.engine.step() / 4));
  /**
   * Vrai pendant le pas où le kick frappe (ou sur chaque temps s'il n'y a pas de kick) :
   * la classe CSS « pulse » fait alors battre l'interface en rythme.
   */
  readonly pulse = computed(() => {
    const step = this.engine.step();
    if (step < 0) return false;
    const kick = this.engine.recipe().kick;
    return kick.includes('x') ? kick[step] === 'x' : step % 4 === 0;
  });

  /** Durée de l'enregistrement en cours, en secondes. */
  readonly recordSeconds = signal(0);
  private recordTimer?: ReturnType<typeof setInterval>;
  private readonly tapTempo = new TapTempo();
  private readonly milkdrop = viewChild(MilkdropComponent);
  /** Mode scène : toute l'application en plein écran, les sections deviennent des panneaux. */
  readonly stage = inject(StageModeService);
  readonly tracking = inject(HandTrackingService);
  readonly panels = STAGE_PANELS;
  /** Menu déroulant des panneaux ouvert ou fermé. */
  readonly navOpen = signal(false);

  /** Graine du hasard de la composition en cours. Elle ne change qu'avec « Nouvelle composition ». */
  private seed = newSeed();
  /** Numéro de la dernière requête : une réponse plus ancienne arrivée en retard est ignorée. */
  private requestId = 0;
  private liveTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // C'est l'application entière qui passe en plein écran en mode scène.
    this.stage.register(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);

    this.api.health().subscribe({
      next: (health) => {
        this.health.set(health);
        // Un jeton gardé d'une visite précédente : on vérifie qu'il est encore valable.
        // S'il a expiré, authInterceptor reçoit 401 et déconnecte.
        if (health.db && this.auth.token()) this.auth.restore().subscribe({ error: () => {} });
      },
      error: () => this.error.set('Backend injoignable : lancez « npm start » dans backend/.'),
    });

    // Connexion → on charge SES compositions ; déconnexion → la liste disparaît.
    effect(() => {
      const user = this.auth.currentUser();
      const db = this.health()?.db;
      untracked(() => {
        this.currentCompositionId.set(null);
        if (user && db) this.refreshCompositions();
        else this.compositions.set([]);
      });
    });
  }

  async togglePlay(): Promise<void> {
    if (this.engine.playing()) {
      this.engine.stop();
      return;
    }
    await this.engine.play();
    this.mix(); // joue tout de suite le mélange des pads
  }

  /** Nouvelle composition : nouvelle graine, et Gemini s'il est configuré. */
  compose(): void {
    this.seed = newSeed();
    this.request(false);
  }

  /** Appelé quand un pad change. On attend 300 ms sans mouvement avant d'envoyer la requête. */
  onMixChange(): void {
    if (!this.live()) return;
    clearTimeout(this.liveTimer);
    this.liveTimer = setTimeout(() => this.mix(), 300);
  }

  /** Mélange instantané des pads avec la graine actuelle (générateur local). */
  mix(): void {
    this.request(true);
  }

  private request(live: boolean): void {
    const prompts = this.pads().filter((pad) => pad.text.trim() && pad.weight > 0);
    if (!prompts.length) {
      this.message.set('Montez le curseur d’au moins un pad pour entendre de la musique.');
      return;
    }

    const id = ++this.requestId;
    this.error.set('');
    this.message.set('');
    if (!live) this.loading.set(true);

    this.api.generate(prompts, this.seed, live).subscribe({
      next: ({ recipe, source, warning }) => {
        if (id !== this.requestId) return; // une requête plus récente a déjà été envoyée
        this.loading.set(false);
        this.engine.load(recipe);
        if (!live) {
          this.message.set(warning ?? `« ${recipe.name} » composé par ${source === 'gemini' ? 'Gemini' : 'le générateur local'}.`);
        }
        if (!this.engine.playing()) void this.engine.play();
      },
      error: (error: HttpErrorResponse) => {
        if (id !== this.requestId) return;
        this.loading.set(false);
        this.error.set(error.error?.message ?? 'Génération impossible');
      },
    });
  }

  /** Pad en solo (touches 1 à 8) : ce pad à 100 %, les autres à 0. */
  solo(index: number): void {
    this.pads.update((pads) => pads.map((pad, i) => ({ ...pad, weight: i === index ? 1 : 0 })));
    this.onMixChange();
  }

  tap(): void {
    const bpm = this.tapTempo.tap(performance.now());
    if (bpm) this.engine.update({ bpm });
  }

  /** Enregistre la sortie audio, puis propose le fichier au téléchargement. */
  async toggleRecording(): Promise<void> {
    if (!this.engine.recording()) {
      if (!this.engine.playing()) await this.togglePlay();
      await this.engine.startRecording();
      this.recordSeconds.set(0);
      this.recordTimer = setInterval(() => this.recordSeconds.update((s) => s + 1), 1000);
      return;
    }
    clearInterval(this.recordTimer);
    const blob = await this.engine.stopRecording();
    if (!blob) return;
    const extension = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
    const name = this.engine.recipe().name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'boucle';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `dubprompt-${name}.${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.message.set(`Enregistrement de ${this.recordTime()} téléchargé.`);
  }

  recordTime(): string {
    const seconds = this.recordSeconds();
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  /**
   * Raccourcis clavier : Espace (play / stop), 1 à 8 (solo d'un pad), V (variation),
   * T (tap tempo), R (enregistrer), B (build-up), N / P (preset visuel suivant / précédent),
   * F (visuels en plein écran), M (mode scène : plein écran + caméra + mains),
   * et à maintenir : E (echo throw), S (sirène).
   * Ignorés pendant la saisie dans un champ.
   */
  onKeydown(event: KeyboardEvent): void {
    if (!this.isShortcut(event)) return;
    const key = event.key.toLowerCase();
    if (event.repeat) {
      if (key === 'e' || key === 's') event.preventDefault(); // touche maintenue : rien à refaire
      return;
    }
    if (key === ' ') void this.togglePlay();
    else if (key >= '1' && key <= '8') this.solo(Number(key) - 1);
    else if (key === 'v') this.engine.vary();
    else if (key === 't') this.tap();
    else if (key === 'r' && this.engine.canRecord) void this.toggleRecording();
    else if (key === 'b') this.engine.toggleBuild();
    else if (key === 'e' && this.engine.playing()) this.engine.echoThrow(1);
    else if (key === 's') this.engine.sirenStart();
    else if (key === 'n') this.milkdrop()?.step(1);
    else if (key === 'p') this.milkdrop()?.step(-1);
    else if (key === 'f') void this.milkdrop()?.toggleFullscreen();
    else if (key === 'm') this.toggleStage();
    else return;
    event.preventDefault();
  }

  /** Mode scène : plein écran demandé pendant l'appui (règle des navigateurs), puis caméra. */
  private toggleStage(): void {
    if (this.stage.active()) {
      void this.stage.exit();
      return;
    }
    void this.stage.enter();
    void this.tracking.start();
  }

  /** Un panneau est affiché seulement en mode scène, et s'il est coché dans le menu. */
  panelOpen(panel: StagePanel): boolean {
    return this.stage.active() && this.stage.isOpen(panel);
  }

  setCameraOpacity(event: Event): void {
    this.stage.cameraOpacity.set(Number((event.target as HTMLInputElement).value));
  }

  /** Fin des gestes « à maintenir » (E, S). */
  onKeyup(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    if (key === 'e' && this.engine.throwing()) this.engine.echoThrow(null);
    else if (key === 's') this.engine.sirenStop();
  }

  /** Si la fenêtre perd le focus touche enfoncée, on ne reçoit jamais le keyup : on relâche tout. */
  releaseHolds(): void {
    if (this.engine.throwing()) this.engine.echoThrow(null);
    this.engine.sirenStop();
    if (this.engine.roll()) this.engine.setRoll(null);
  }

  private isShortcut(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [role="slider"]')) return false;
    // Espace ou Entrée sur un bouton choisi au clavier : on laisse le bouton faire son travail.
    const activation = event.key === ' ' || event.key === 'Enter';
    return !(activation && target.closest('button') && target.matches(':focus-visible'));
  }

  refreshCompositions(): void {
    this.api.compositions().subscribe({
      next: (list) => this.compositions.set(list),
      error: (error: HttpErrorResponse) => {
        if (error.status !== 401) this.error.set('Impossible de charger vos compositions');
      },
    });
  }

  saveComposition(name: string): void {
    this.saving.set(true);
    this.api.saveComposition(name, this.pads(), this.engine.recipe()).subscribe({
      next: (composition) => {
        this.saving.set(false);
        this.compositions.update((list) => [composition, ...list]);
        this.currentCompositionId.set(composition.id);
        this.message.set(`Composition « ${composition.name} » enregistrée.`);
      },
      error: (error: HttpErrorResponse) => this.saveFailed(error),
    });
  }

  /** Réenregistre la composition chargée avec les pads et la recette actuels. */
  updateComposition(composition: Composition): void {
    this.saving.set(true);
    this.api.updateComposition(composition.id, composition.name, this.pads(), this.engine.recipe()).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.compositions.update((list) => [saved, ...list.filter((c) => c.id !== saved.id)]);
        this.message.set(`Composition « ${saved.name} » mise à jour.`);
      },
      error: (error: HttpErrorResponse) => this.saveFailed(error),
    });
  }

  /** Recharge la recette exacte et remet les pads de la composition (complétés par les pads par défaut). */
  loadComposition(composition: Composition): void {
    const saved = composition.prompts.slice(0, DEFAULT_PADS.length);
    const filler = DEFAULT_PADS.filter((pad) => !saved.some((s) => s.text === pad.text)).map((pad) => ({ ...pad, weight: 0 }));
    this.pads.set([...saved, ...filler].slice(0, DEFAULT_PADS.length));
    this.engine.load(composition.recipe);
    this.currentCompositionId.set(composition.id);
    this.message.set(`Composition « ${composition.name} » chargée.`);
  }

  removeComposition(composition: Composition): void {
    if (!confirm(`Supprimer la composition « ${composition.name} » ?`)) return;
    this.api.deleteComposition(composition.id).subscribe({
      next: () => {
        this.compositions.update((list) => list.filter((c) => c.id !== composition.id));
        if (this.currentCompositionId() === composition.id) this.currentCompositionId.set(null);
      },
      error: (error: HttpErrorResponse) => {
        // 404 : déjà supprimée ailleurs. On resynchronise la liste avec le serveur.
        if (error.status === 404) this.refreshCompositions();
        this.error.set(error.error?.message ?? 'Suppression impossible');
      },
    });
  }

  private saveFailed(error: HttpErrorResponse): void {
    this.saving.set(false);
    // 404 sur une mise à jour : la composition a été supprimée depuis un autre onglet.
    if (error.status === 404) this.refreshCompositions();
    this.error.set(error.error?.message ?? 'Enregistrement impossible');
  }
}
