import { computed, effect, Injectable, signal } from '@angular/core';

const OPACITY_KEY = 'dubprompt.stage.cameraOpacity';

function readOpacity(): number {
  try {
    const saved = localStorage.getItem(OPACITY_KEY);
    return saved !== null && Number.isFinite(Number(saved)) ? Number(saved) : 0.35;
  } catch {
    return 0.35;
  }
}

/** Les sections du site qu'on peut afficher en panneau dans le mode scène. */
export type StagePanel = 'transport' | 'styles' | 'live' | 'sequencer' | 'dj' | 'hands' | 'visuals' | 'isf' | 'compositions';

export const STAGE_PANELS: { id: StagePanel; label: string; icon: string }[] = [
  { id: 'transport', label: 'Lecture et composition', icon: '▶' },
  { id: 'styles', label: 'Styles (pads)', icon: '🎚' },
  { id: 'live', label: 'Réglages en direct', icon: '🎛' },
  { id: 'sequencer', label: 'Séquenceur', icon: '▦' },
  { id: 'dj', label: 'Platine DJ', icon: '💿' },
  { id: 'hands', label: 'Contrôle par les mains', icon: '✋' },
  { id: 'visuals', label: 'Presets MilkDrop', icon: '🌌' },
  { id: 'isf', label: 'Shaders ISF', icon: '✨' },
  { id: 'compositions', label: 'Mes compositions', icon: '💾' },
];

/**
 * Le mode scène : toute l'application passe en plein écran, les visuels (MilkDrop + ISF)
 * deviennent le fond, la webcam et les mains sont posées dessus, et chaque section du site
 * peut être affichée en panneau depuis la barre du haut.
 *
 * Le plein écran doit être demandé pendant le clic ou l'appui sur une touche (règle des
 * navigateurs) : l'application enregistre ici son élément racine, et `enter()` le passe
 * en plein écran tout de suite, sans attendre.
 */
@Injectable({ providedIn: 'root' })
export class StageModeService {
  readonly active = signal(false);
  /** Panneaux affichés, dans l'ordre de la page. */
  readonly open = signal<Set<StagePanel>>(new Set());
  /** Côté de l'écran où s'empilent les panneaux, et leur largeur. */
  readonly side = signal<'right' | 'left'>('right');
  readonly wide = signal(false);
  readonly openCount = computed(() => this.open().size);
  /** Opacité de la webcam par-dessus les visuels (0 = invisible, seules les mains restent). */
  readonly cameraOpacity = signal(readOpacity());

  private root?: HTMLElement;

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(OPACITY_KEY, String(this.cameraOpacity()));
      } catch {
        // stockage indisponible : réglage gardé pour cette visite
      }
    });
    // Échap, ou tout autre sortie du plein écran : on quitte le mode scène.
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement !== this.root) this.active.set(false);
    });
  }

  register(root: HTMLElement): void {
    this.root = root;
  }

  /** L'élément racine du mode scène (là où le fond plein écran est déplacé). */
  get rootElement(): HTMLElement | undefined {
    return this.root;
  }

  async enter(): Promise<void> {
    if (!this.root) return;
    this.active.set(true);
    try {
      await this.root.requestFullscreen();
    } catch {
      this.active.set(false);
    }
  }

  async exit(): Promise<void> {
    this.active.set(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
  }

  isOpen(panel: StagePanel): boolean {
    return this.open().has(panel);
  }

  toggle(panel: StagePanel): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (next.has(panel)) next.delete(panel);
      else next.add(panel);
      return next;
    });
  }

  closeAll(): void {
    this.open.set(new Set());
  }
}
