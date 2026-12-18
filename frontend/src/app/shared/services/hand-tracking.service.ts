import { inject, Injectable, signal } from '@angular/core';
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { AudioEngineService } from './audio-engine.service';
import { classify, HandActions, HandMapper, HandState, pinchPoint, Point } from './hand-gestures';
import { amplify, cameraToScreen, HandPointer } from './hand-pointer';

/**
 * Gain du curseur : les mouvements de la main sont agrandis de 30 % autour du centre,
 * pour atteindre la barre du haut et les bords sans sortir la main du cadre de la caméra.
 */
const CURSOR_GAIN = 1.3;
import { StageModeService } from './stage-mode.service';

export type TrackingStatus = 'off' | 'loading' | 'on' | 'error';
export type Gesture = 'grab' | 'cut' | 'siren' | 'build';

/** Le modèle de détection des mains (~7,8 Mo), hébergé par Google, chargé à la première activation. */
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/**
 * Les fichiers WebAssembly de MediaPipe : copiés dans le site au build (angular.json),
 * sinon (serveur lancé avant cette configuration, par exemple) pris sur le CDN jsDelivr.
 * La version doit rester celle de @mediapipe/tasks-vision dans package.json.
 */
const LOCAL_WASM = 'mediapipe/wasm';
const CDN_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';

/** Les os de la main : paires de points à relier pour dessiner le squelette. */
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const EMPTY: HandState = { hands: 0, grab: null, cut: false, siren: false, build: false };

/** Le curseur « main » du mode scène, en pixels d'écran. */
export interface HandCursor {
  x: number;
  y: number;
  /** Pince fermée sur un élément de l'interface. */
  pressed: boolean;
  /** La main survole un panneau ou la barre du haut. */
  overUi: boolean;
  /** Clic par maintien en cours dans la barre du haut (0 à 1). */
  dwell: number;
}

/**
 * Le suivi des mains à la webcam (MediaPipe HandLandmarker), partagé par le panneau
 * « Contrôle par les mains » et le mode scène plein écran : une seule caméra, un seul suivi.
 *
 * À chaque image de la caméra, HandLandmarker renvoie 21 points par main (jusqu'à 2 mains).
 * HandMapper (hand-gestures.ts) en déduit des gestes et pilote le moteur audio.
 * Tout tourne dans le navigateur : l'image de la caméra ne quitte jamais l'ordinateur.
 */
@Injectable({ providedIn: 'root' })
export class HandTrackingService {
  private readonly engine = inject(AudioEngineService);
  private readonly stageMode = inject(StageModeService);

  readonly status = signal<TrackingStatus>('off');
  readonly message = signal('');
  readonly state = signal<HandState>(EMPTY);
  /** Gestes activés (on peut en couper un s'il se déclenche par erreur). */
  readonly enabled = signal<Record<Gesture, boolean>>({ grab: true, cut: true, siren: true, build: true });
  /** Le flux de la caméra, pour l'afficher dans autant de <video> qu'on veut. */
  readonly stream = signal<MediaStream | null>(null);
  /** Les mains de la dernière image analysée (lues à chaque image par les dessins). */
  hands: Point[][] = [];
  /** Le curseur « main », seulement en mode scène. */
  readonly cursor = signal<HandCursor | null>(null);
  private readonly pointer = new HandPointer();
  /** À qui appartient la pince en cours : l'interface (clic, glissement) ou les effets (pad XY). */
  private pinchOwner: 'ui' | 'effects' | null = null;
  private pointerPinching = false;
  private smoothed: { x: number; y: number } | null = null;

  /** Vidéo invisible, utilisée seulement pour l'analyse. */
  private readonly video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
  private landmarker?: HandLandmarker;
  private frame = 0;
  private lastVideoTime = -1;
  /** Valeur du filtre DJ avant la pince : on y revient au relâchement. */
  private filterBefore = 0;
  private grabbing = false;
  /** État des kills avant le poing : on le rétablit en rouvrant la main. */
  private killsBefore = { kick: false, bass: false };

  private readonly actions: HandActions = {
    xy: (x, y) => {
      if (!this.grabbing) {
        this.filterBefore = this.engine.djFilter();
        this.grabbing = true;
      }
      this.engine.setDjFilter(x);
      this.engine.echoThrow(y);
    },
    xyRelease: () => {
      this.grabbing = false;
      this.engine.setDjFilter(this.filterBefore);
      this.engine.echoThrow(null);
    },
    cutStart: () => {
      const kills = this.engine.kills();
      this.killsBefore = { kick: kills.kick, bass: kills.bass };
      this.engine.setKill('kick', true);
      this.engine.setKill('bass', true);
    },
    cutEnd: () => {
      this.engine.setKill('kick', this.killsBefore.kick);
      this.engine.setKill('bass', this.killsBefore.bass);
    },
    sirenStart: () => this.engine.sirenStart(),
    sirenStop: () => this.engine.sirenStop(),
    // Comme la touche B, mais sans annuler une montée déjà lancée.
    buildUp: () => {
      if (this.engine.build() === 'idle') this.engine.toggleBuild();
    },
  };
  private readonly mapper = new HandMapper(this.actions);

  async toggle(): Promise<void> {
    if (this.status() === 'on' || this.status() === 'loading') this.stop();
    else await this.start();
  }

  toggleGesture(gesture: Gesture): void {
    this.enabled.update((enabled) => ({ ...enabled, [gesture]: !enabled[gesture] }));
  }

  async start(): Promise<void> {
    if (this.status() === 'on' || this.status() === 'loading') return;
    this.status.set('loading');
    this.message.set('');
    try {
      // La caméra d'abord : si l'utilisateur refuse, inutile de charger le modèle.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      });
      this.stream.set(stream);
      this.video.srcObject = stream;
      await this.video.play();

      this.landmarker ??= await this.createLandmarker();
      if (this.status() !== 'loading') return; // arrêté pendant le chargement
      this.status.set('on');
      this.frame = requestAnimationFrame(() => this.loop());
    } catch (error) {
      this.stop();
      this.status.set('error');
      console.error('Suivi des mains :', error);
      this.message.set(this.describe(error));
    }
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.mapper.releaseAll();
    this.grabbing = false;
    this.stream()?.getTracks().forEach((track) => track.stop());
    this.stream.set(null);
    this.video.srcObject = null;
    this.lastVideoTime = -1;
    this.hands = [];
    this.releasePointer();
    this.state.set(EMPTY);
    if (this.status() !== 'error') this.status.set('off');
  }

  /** Charge MediaPipe à la demande (import dynamique), sur la carte graphique si possible. */
  private async createLandmarker(): Promise<HandLandmarker> {
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const local = new URL(LOCAL_WASM, document.baseURI).href;
    const hasLocal = await fetch(`${local}/vision_wasm_internal.js`, { method: 'HEAD' })
      .then((response) => response.ok && !response.headers.get('content-type')?.includes('text/html'))
      .catch(() => false);
    const files = await FilesetResolver.forVisionTasks(hasLocal ? local : CDN_WASM);
    const options = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO' as const,
      numHands: 2,
    });
    try {
      return await HandLandmarker.createFromOptions(files, options('GPU'));
    } catch {
      return await HandLandmarker.createFromOptions(files, options('CPU'));
    }
  }

  private loop(): void {
    // On n'analyse que les nouvelles images de la caméra (elle tourne souvent à 30 i/s).
    if (this.landmarker && this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      const result = this.landmarker.detectForVideo(this.video, performance.now());
      this.hands = result.landmarks as Point[][];
      this.updatePointer();
      // Pendant une pince sur l'interface, la pince ne pilote pas les effets.
      const enabled = this.enabled();
      const state = this.mapper.update(this.hands, { ...enabled, grab: enabled.grab && this.pinchOwner !== 'ui' });
      // On ne prévient Angular que si l'affichage change (le point de pince bouge, un geste démarre…).
      const previous = this.state();
      if (state.hands !== previous.hands || state.cut !== previous.cut || state.siren !== previous.siren || state.build !== previous.build || state.grab || previous.grab) {
        this.state.set(state);
      }
    }
    this.frame = requestAnimationFrame(() => this.loop());
  }

  /**
   * Le curseur « main » du mode scène. Il suit le point de pince (entre le pouce et l'index)
   * de la première main. Une pince qui commence au-dessus d'un panneau ou de la barre du haut
   * clique, glisse ou règle un curseur ; une pince qui commence ailleurs pilote les effets.
   */
  private updatePointer(): void {
    const hand = this.hands[0];
    // Deux mains (ou sirène en cours) : c'est le geste de la sirène, pas un pointage.
    // Sans ça, lever les mains faisait cliquer des boutons de la barre du haut.
    const sirenGesture = this.hands.length >= 2 || this.state().siren;
    if (!this.stageMode.active() || !hand || sirenGesture || !this.video.videoWidth) {
      this.releasePointer();
      return;
    }

    // Position à l'écran (vidéo affichée en plein écran, en miroir), lissée contre les tremblements.
    const screen = { width: window.innerWidth, height: window.innerHeight };
    const onVideo = cameraToScreen(
      { x: 1 - pinchPoint(hand).x, y: pinchPoint(hand).y },
      { width: this.video.videoWidth, height: this.video.videoHeight },
      screen,
    );
    const target = amplify(onVideo, screen, CURSOR_GAIN);
    this.smoothed = this.smoothed
      ? { x: this.smoothed.x + (target.x - this.smoothed.x) * 0.5, y: this.smoothed.y + (target.y - this.smoothed.y) * 0.5 }
      : target;
    const { x, y } = this.smoothed;

    const pinching = classify(hand, this.pointerPinching) === 'pinch';
    if (pinching && !this.pointerPinching) {
      // L'interface a la priorité dès qu'un élément est surligné (même par l'aimant).
      this.pinchOwner = this.pointer.hasTarget() || this.pointer.isOverUi(x, y) ? 'ui' : 'effects';
      if (this.pinchOwner === 'ui') this.pointer.press(x, y);
    } else if (pinching && this.pinchOwner === 'ui') {
      this.pointer.move(x, y);
    } else if (!pinching && this.pointerPinching) {
      if (this.pinchOwner === 'ui') this.pointer.release(x, y);
      this.pinchOwner = null;
    }
    if (!pinching) this.pointer.hover(x, y);
    else this.pointer.resetDwell();
    const dwell = pinching ? 0 : this.pointer.dwell(performance.now());
    this.pointerPinching = pinching;

    const overUi = this.pinchOwner === 'ui' || this.pointer.hasTarget() || this.pointer.isOverUi(x, y);
    this.cursor.set({ x, y, pressed: this.pinchOwner === 'ui', overUi, dwell });
  }

  private releasePointer(): void {
    if (this.pinchOwner === 'ui' || this.cursor()) this.pointer.cancel();
    this.pinchOwner = null;
    this.pointerPinching = false;
    this.smoothed = null;
    if (this.cursor()) this.cursor.set(null);
  }

  /**
   * Message lisible. MediaPipe ne lève pas toujours une Error : parfois un texte,
   * parfois un événement (échec de chargement d'un script). On gère les trois cas.
   */
  private describe(error: unknown): string {
    const name = error instanceof Error ? error.name : '';
    if (name === 'NotAllowedError') return "Accès à la caméra refusé. Autorisez-le dans la barre d'adresse du navigateur, puis réessayez.";
    if (name === 'NotFoundError') return 'Aucune caméra trouvée.';
    if (name === 'NotReadableError') return 'La caméra est déjà utilisée par une autre application.';

    let detail: string;
    if (error instanceof Error) detail = error.message;
    else if (typeof error === 'string') detail = error;
    else if (error instanceof Event) detail = `échec de chargement (${error.type}) : vérifiez la connexion internet`;
    else detail = 'erreur inconnue (voir la console du navigateur)';
    return `Impossible de démarrer le suivi des mains : ${detail}`;
  }
}

/**
 * Dessine le squelette des mains sur un canvas qui a le format de la vidéo (coordonnées 0 à 1).
 * La couleur suit le geste en cours. `scale` grossit les traits (plein écran).
 */
export function drawHands(canvas: HTMLCanvasElement, hands: Point[][], state: HandState, scale = 1): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  if (!hands.length) return;

  const color = state.cut ? '#ff4d5e' : state.siren ? '#ffa63d' : state.grab ? '#2de2e6' : '#ff2e88';
  context.lineWidth = 3 * scale;
  context.lineCap = 'round';
  context.strokeStyle = color;
  context.fillStyle = '#ffffff';
  context.shadowColor = color;
  context.shadowBlur = 14 * scale;
  for (const hand of hands) {
    context.beginPath();
    for (const [a, b] of BONES) {
      context.moveTo(hand[a].x * width, hand[a].y * height);
      context.lineTo(hand[b].x * width, hand[b].y * height);
    }
    context.stroke();
    for (const point of hand) {
      context.beginPath();
      context.arc(point.x * width, point.y * height, 3.5 * scale, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.shadowBlur = 0;
}
