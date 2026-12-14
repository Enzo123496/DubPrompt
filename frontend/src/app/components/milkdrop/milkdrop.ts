import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { ButterchurnStatic, ButterchurnVisualizer } from 'butterchurn';
import { AudioEngineService } from '../../shared/services/audio-engine.service';
import { mixBytes, toByteSamples } from '../../shared/services/sample-bytes';
import { isStylish, PresetLike } from '../../shared/services/preset-style';
import { IsfChainService } from '../../shared/isf/isf-chain.service';
import { IsfRenderer, RenderStage } from '../../shared/isf/isf-renderer';
import { StageModeService } from '../../shared/services/stage-mode.service';
import { StageOverlayComponent } from '../stage-overlay/stage-overlay';

type Status = 'loading' | 'ready' | 'unsupported' | 'error';
/** Liste affichée : toute la sélection, ou seulement les favoris. */
type ListMode = 'selection' | 'favorites';
type PresetPack = { getPresets(): Record<string, object> };

const FIRST_PRESET = 'Geiss - Spiral Artifact';
const FAVORITES_KEY = 'dubprompt.milkdrop.favorites';
const HIDDEN_KEY = 'dubprompt.milkdrop.hidden';

/** Listes de noms gardées dans le navigateur (favoris, presets masqués). */
function readSet(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? '[]'));
  } catch {
    return new Set();
  }
}
function writeSet(key: string, names: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...names]));
  } catch {
    // stockage indisponible (navigation privée…) : la liste reste pour cette visite
  }
}

/**
 * Les modules butterchurn sont en CommonJS : selon l'outil de build, ce qu'on cherche
 * est sur le module, sur `.default`, ou sur `.default.default`. On descend jusqu'à le trouver.
 */
function unwrap<T>(module: unknown, isWanted: (candidate: any) => boolean): T {
  let candidate: any = module;
  for (let depth = 0; depth < 3 && candidate && !isWanted(candidate); depth++) candidate = candidate.default;
  if (!candidate || !isWanted(candidate)) throw new Error('Module butterchurn inattendu');
  return candidate as T;
}
const isPack = (m: any) => typeof m?.getPresets === 'function';

/**
 * Visuels MilkDrop (butterchurn) : les presets du célèbre plugin de Winamp,
 * recodés en WebGL, qui réagissent à la musique.
 *
 * L'audio : plutôt que de brancher butterchurn sur le contexte audio (Tone.js utilise
 * sa propre surcouche, incompatible), on lui donne à chaque image les 1 024 derniers
 * échantillons de la sortie du moteur. Il voit donc exactement ce qu'on entend,
 * effets DJ et sirènes compris.
 *
 * Les bibliothèques (~2,5 Mo) sont chargées à la demande avec import() :
 * le reste du site n'attend pas après elles.
 *
 * L'image passe ensuite dans la chaîne de shaders ISF (voir IsfRenderer) :
 *   butterchurn dessine sur un canvas caché → la chaîne ISF le reprend → canvas affiché.
 */
@Component({
  selector: 'app-milkdrop',
  imports: [StageOverlayComponent],
  templateUrl: './milkdrop.html',
  styleUrl: './milkdrop.css',
})
export class MilkdropComponent {
  private readonly engine = inject(AudioEngineService);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly chain = inject(IsfChainService);
  readonly stageMode = inject(StageModeService);
  /** Canvas caché où dessine butterchurn. */
  private readonly sourceCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('source');
  /** Canvas affiché : la sortie de la chaîne ISF. */
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  readonly status = signal<Status>('loading');
  readonly names = signal<string[]>([]);
  readonly current = signal('');
  readonly search = signal('');
  readonly favorites = signal<Set<string>>(readSet(FAVORITES_KEY));
  /** Presets masqués avec 🚫 : ils restent dans la liste (barrés) mais ne sortent plus. */
  readonly hidden = signal<Set<string>>(readSet(HIDDEN_KEY));
  readonly mode = signal<ListMode>('selection');
  /** Changement automatique de preset toutes les N secondes (0 = jamais). */
  readonly autoSeconds = signal(0);
  /** Durée du fondu entre deux presets, en secondes. */
  readonly blendSeconds = signal(2.7);
  /** Nouveau preset, sans fondu, à chaque drop du build-up. */
  readonly changeOnDrop = signal(true);
  readonly fullscreen = signal(false);
  /** Le nom du preset s'affiche quelques secondes après chaque changement. */
  readonly showName = signal(false);
  /** Faux si WebGL 2 manque pour la chaîne ISF : on affiche alors MilkDrop directement. */
  readonly isfReady = signal(false);

  /** Liste affichée : selon l'onglet, puis la recherche (sans tenir compte des majuscules). */
  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    const onlyFavorites = this.mode() === 'favorites';
    return this.names().filter(
      (name) => (!onlyFavorites || this.favorites().has(name)) && (!query || name.toLowerCase().includes(query)),
    );
  });
  /** Ce qui peut sortir (suivant, hasard, auto) : la liste affichée sans les presets masqués. */
  private readonly playable = computed(() => {
    const visible = (names: string[]) => names.filter((name) => !this.hidden().has(name));
    const list = visible(this.filtered());
    return list.length ? list : visible(this.names());
  });
  readonly tabs: { mode: ListMode; label: string }[] = [
    { mode: 'selection', label: 'Sélection' },
    { mode: 'favorites', label: '★ Favoris' },
  ];

  tabCount(mode: ListMode): number {
    const names = this.names().filter((name) => mode === 'selection' || this.favorites().has(name));
    return names.filter((name) => !this.hidden().has(name)).length;
  }

  readonly position = computed(() => this.filtered().indexOf(this.current()));

  private visualizer?: ButterchurnVisualizer;
  private readonly presets = new Map<string, object>();
  private visible = false;
  private lastChange = 0;
  private nameTimer?: ReturnType<typeof setTimeout>;
  // Tampons réutilisés à chaque image (voir sample-bytes.ts).
  private readonly left = new Uint8Array(1024);
  private readonly right = new Uint8Array(1024);
  private readonly mono = new Uint8Array(1024);
  private readonly spectrum = new Float32Array(256);
  private isf?: IsfRenderer;
  private startTime = performance.now();
  private lastErrors = '{}';

  /** Les maillons actifs de la chaîne, avec leur shader. */
  private readonly renderStages = computed<RenderStage[]>(() =>
    this.chain.stages().flatMap((stage) => {
      const definition = this.chain.definition(stage.shaderId);
      if (!stage.enabled || !definition) return [];
      return [{ key: stage.id, definition, values: stage.values, intensity: stage.intensity, blend: stage.blend }];
    }),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);

    /*
     * Mode scène : la scène est sortie de la page et placée à la racine de l'application,
     * derrière tout le reste. Laissée dans la colonne des panneaux, elle serait découpée à la
     * taille de cette colonne (qui a sa propre zone de défilement) et cacherait les panneaux.
     * Un repère (commentaire HTML) garde sa place d'origine pour l'y remettre en sortant.
     */
    const placeholder = document.createComment('scène des visuels');
    const restore = () => {
      if (placeholder.parentNode) placeholder.replaceWith(this.stage().nativeElement);
    };
    effect(() => {
      const active = this.stageMode.active();
      const stage = this.stage().nativeElement;
      const root = this.stageMode.rootElement;
      if (active && root && !placeholder.parentNode) {
        stage.replaceWith(placeholder);
        root.prepend(stage);
      } else if (!active) {
        restore();
      }
    });
    // Composant détruit pendant le mode scène : on remet la scène à sa place pour qu'Angular la retire.
    destroyRef.onDestroy(restore);

    // Au drop du build-up : coupe nette vers un preset au hasard.
    effect(() => {
      if (this.engine.dropFlash() && untracked(this.changeOnDrop)) untracked(() => this.random(0));
    });

    afterNextRender(() => {
      const stage = this.stage().nativeElement;
      const canvas = this.canvas().nativeElement;
      const source = this.sourceCanvas().nativeElement;
      try {
        this.isf = new IsfRenderer(canvas);
        this.isfReady.set(true);
      } catch (error) {
        console.error(error);
      }

      // On ne dessine que si les visuels sont à l'écran : la carte graphique se repose sinon.
      const visibility = new IntersectionObserver(([entry]) => (this.visible = entry.isIntersecting));
      visibility.observe(stage);
      const resize = new ResizeObserver(() => this.resize(canvas, source));
      resize.observe(canvas);
      const onFullscreen = () => this.fullscreen.set(document.fullscreenElement === stage);
      document.addEventListener('fullscreenchange', onFullscreen);

      let frame = 0;
      const loop = (now: number) => {
        this.renderFrame(now);
        frame = requestAnimationFrame(loop);
      };

      void this.load(source).finally(() => (frame = requestAnimationFrame(loop)));

      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        visibility.disconnect();
        resize.disconnect();
        document.removeEventListener('fullscreenchange', onFullscreen);
        clearTimeout(this.nameTimer);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Choix des presets
  // ---------------------------------------------------------------------------

  select(name: string, blend = this.blendSeconds()): void {
    const preset = this.presets.get(name);
    if (!preset || !this.visualizer) return;
    this.visualizer.loadPreset(preset, blend);
    this.current.set(name);
    this.lastChange = performance.now();
    this.flashName();
    this.scrollToCurrent();
  }

  /** Preset suivant (+1) ou précédent (-1), en sautant les presets masqués. */
  step(direction: 1 | -1): void {
    const list = this.playable();
    if (!list.length) return;
    const index = list.indexOf(this.current());
    const from = index === -1 && direction === -1 ? 0 : index;
    this.select(list[(from + direction + list.length) % list.length]);
  }

  random(blend = this.blendSeconds()): void {
    const others = this.playable().filter((name) => name !== this.current());
    if (others.length) this.select(others[Math.floor(Math.random() * others.length)], blend);
  }

  toggleFavorite(name: string, event?: Event): void {
    event?.stopPropagation();
    this.favorites.set(this.toggled(this.favorites(), name));
    writeSet(FAVORITES_KEY, this.favorites());
  }

  /** Masque un preset (ou le ré-affiche). Masquer celui qui joue passe au suivant. */
  toggleHidden(name: string, event?: Event): void {
    event?.stopPropagation();
    const wasPlaying = name === this.current() && !this.hidden().has(name);
    this.hidden.set(this.toggled(this.hidden(), name));
    writeSet(HIDDEN_KEY, this.hidden());
    if (wasPlaying) this.step(1);
  }

  private toggled(names: Set<string>, name: string): Set<string> {
    const next = new Set(names);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  }

  async toggleFullscreen(): Promise<void> {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await this.stage().nativeElement.requestFullscreen().catch(() => undefined);
  }

  valueOf(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  /** Noms longs du type « Auteur - Titre » : on sépare les deux pour l'affichage. */
  split(name: string): { author: string; title: string } {
    const index = name.indexOf(' - ');
    return index > 0 ? { author: name.slice(0, index), title: name.slice(index + 3) } : { author: '', title: name };
  }

  // ---------------------------------------------------------------------------
  // Chargement et rendu
  // ---------------------------------------------------------------------------

  private async load(canvas: HTMLCanvasElement): Promise<void> {
    try {
      const [butterchurnModule, supportModule, baseModule] = await Promise.all([
        import('butterchurn'),
        import('butterchurn/lib/isSupported.min.js'),
        import('butterchurn-presets'),
      ]);
      const isSupported = unwrap<() => boolean>(supportModule, (m) => typeof m === 'function');
      if (!isSupported()) {
        this.status.set('unsupported');
        return;
      }

      const butterchurn = unwrap<ButterchurnStatic>(butterchurnModule, (m) => typeof m?.createVisualizer === 'function');
      // Pas de contexte audio (null) : on fournit nous-mêmes les échantillons à chaque image.
      this.visualizer = butterchurn.createVisualizer(null, canvas, {
        width: canvas.width || 800,
        height: canvas.height || 450,
        pixelRatio: 1,
      });
      this.resize(this.canvas().nativeElement, canvas);

      this.addPresets(unwrap<PresetPack>(baseModule, isPack));
      this.status.set('ready');
      const first = this.presets.has(FIRST_PRESET) && !this.hidden().has(FIRST_PRESET) ? FIRST_PRESET : this.playable()[0];
      if (first) this.select(first, 0);

      // Les autres packs arrivent ensuite, sans bloquer l'affichage.
      const extras = await Promise.all([
        import('butterchurn-presets/lib/butterchurnPresetsExtra.min.js'),
        import('butterchurn-presets/lib/butterchurnPresetsExtra2.min.js'),
        import('butterchurn-presets/lib/butterchurnPresetsMD1.min.js'),
      ]);
      extras.forEach((pack) => this.addPresets(unwrap<PresetPack>(pack, isPack)));
    } catch (error) {
      console.error(error);
      if (this.status() === 'loading') this.status.set('error');
    }
  }

  /** On ne garde que les presets simples et sobres (voir preset-style.ts). */
  private addPresets(pack: PresetPack): void {
    for (const [name, preset] of Object.entries(pack.getPresets())) {
      if (isStylish(name, preset as PresetLike)) this.presets.set(name, preset);
    }
    this.names.set([...this.presets.keys()].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })));
  }

  private renderFrame(now: number): void {
    if (!(this.visible || this.fullscreen() || this.stageMode.active())) return;
    const useMilkdrop = !!this.visualizer && (this.chain.source() === 'milkdrop' || !this.isf);
    if (useMilkdrop) this.renderMilkdrop(now);
    if (!this.isf) return;

    // Le spectre du moteur est en décibels : on le ramène de 0 à 1 pour les shaders.
    const decibels = this.engine.spectrum();
    for (let i = 0; i < this.spectrum.length; i++) {
      const db = decibels?.[i] ?? -Infinity;
      this.spectrum[i] = Number.isFinite(db) ? Math.min(1, Math.max(0, (db + 100) / 70)) : 0;
    }
    const errors = this.isf.render(
      useMilkdrop ? this.sourceCanvas().nativeElement : null,
      this.renderStages(),
      { wave: this.engine.waveform(), spectrum: this.spectrum },
      (now - this.startTime) / 1000,
    );
    const serialized = JSON.stringify(errors);
    if (serialized !== this.lastErrors) {
      this.lastErrors = serialized;
      this.chain.errors.set(errors);
    }
  }

  private renderMilkdrop(now: number): void {
    const auto = this.autoSeconds();
    if (auto > 0 && now - this.lastChange > auto * 1000) this.random();

    const samples = this.engine.stereoSamples();
    if (samples) {
      toByteSamples(samples[0], this.left);
      toByteSamples(samples[1], this.right);
      mixBytes(this.left, this.right, this.mono);
    } else {
      this.left.fill(128);
      this.right.fill(128);
      this.mono.fill(128);
    }
    this.visualizer!.render({
      audioLevels: { timeByteArray: this.mono, timeByteArrayL: this.left, timeByteArrayR: this.right },
    });
  }

  /**
   * Taille réelle en pixels, limitée à 1,5× pour garder un bon nombre d'images par seconde.
   * Le canvas de butterchurn (caché) prend la même taille que le canvas affiché.
   */
  private resize(output: HTMLCanvasElement, source: HTMLCanvasElement): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.round(output.clientWidth * ratio));
    const height = Math.max(1, Math.round(output.clientHeight * ratio));
    if (output.width === width && output.height === height && source.width === width && this.visualizer) return;
    output.width = source.width = width;
    output.height = source.height = height;
    this.visualizer?.setRendererSize(width, height);
  }

  private flashName(): void {
    this.showName.set(true);
    clearTimeout(this.nameTimer);
    this.nameTimer = setTimeout(() => this.showName.set(false), 3500);
  }

  /** Fait défiler la liste (et seulement elle, pas la page) jusqu'au preset en cours. */
  private scrollToCurrent(): void {
    setTimeout(() => {
      const list = this.list()?.nativeElement;
      const row = list?.querySelector<HTMLElement>('.current');
      if (!list || !row) return;
      if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2;
      }
    });
  }
}
