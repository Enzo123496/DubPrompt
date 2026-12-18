// Reconnaissance de gestes à partir des 21 points d'une main donnés par MediaPipe HandLandmarker,
// puis traduction en commandes pour la platine DJ. Fonctions pures : testables sans caméra.
//
// Les 21 points (coordonnées de 0 à 1 dans l'image, y vers le bas) :
//   0 poignet · pouce 1-4 · index 5-8 · majeur 9-12 · annulaire 13-16 · auriculaire 17-20
//   (pour chaque doigt : base, 2 articulations, bout)

export interface Point {
  x: number;
  y: number;
}

export type HandPose = 'pinch' | 'fist' | 'open' | 'other';

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const MIDDLE_BASE = 9;
/** Bout et articulation du milieu (PIP) de l'index, du majeur, de l'annulaire et de l'auriculaire. */
const FINGERS = [
  { tip: 8, joint: 6 },
  { tip: 12, joint: 10 },
  { tip: 16, joint: 14 },
  { tip: 20, joint: 18 },
];

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Taille de la main (poignet → base du majeur) : toutes les mesures y sont rapportées. */
export function handSize(hand: Point[]): number {
  return distance(hand[WRIST], hand[MIDDLE_BASE]) || 1e-6;
}

/** Un doigt est tendu si son bout est nettement plus loin du poignet que son articulation. */
export function extendedFingers(hand: Point[]): number {
  return FINGERS.filter(({ tip, joint }) => distance(hand[WRIST], hand[tip]) > distance(hand[WRIST], hand[joint]) * 1.1).length;
}

/** Écart pouce-index, rapporté à la taille de la main (≈ 0 quand on pince). */
export function pinchRatio(hand: Point[]): number {
  return distance(hand[THUMB_TIP], hand[INDEX_TIP]) / handSize(hand);
}

/**
 * La pose de la main. Le seuil de la pince a une « hystérésis » : on entre dans la pince
 * sous 0,35 mais on n'en sort qu'au-dessus de 0,55, pour qu'elle ne clignote pas
 * quand les doigts tremblent autour du seuil.
 */
export function classify(hand: Point[], wasPinching = false): HandPose {
  const extended = extendedFingers(hand);
  if (extended === 0) return 'fist';
  if (pinchRatio(hand) < (wasPinching ? 0.55 : 0.35)) return 'pinch';
  if (extended === 4) return 'open';
  return 'other';
}

/** Hauteur du poignet (0 = haut de l'image) pour lancer la sirène, puis pour la garder. */
const RAISED_ENTER = 0.55;
const RAISED_EXIT = 0.65;

/**
 * Une main est levée si son poignet est dans la moitié haute de l'image et si elle pointe
 * vers le haut (base du majeur au-dessus du poignet). Plus besoin de monter les mains au
 * point qu'elles sortent du cadre, là où MediaPipe les perd. Hystérésis : une fois la sirène
 * lancée, la limite descend un peu, pour qu'elle ne s'arrête pas si les bras fléchissent.
 */
export function isRaised(hand: Point[], wasRaised = false): boolean {
  return hand[WRIST].y < (wasRaised ? RAISED_EXIT : RAISED_ENTER) && hand[MIDDLE_BASE].y < hand[WRIST].y;
}

/**
 * Le point de pince (entre le pouce et l'index), en coordonnées « miroir » :
 * l'image de la webcam est affichée comme dans un miroir, donc la gauche de l'écran
 * est la gauche de l'utilisateur.
 */
export function pinchPoint(hand: Point[]): Point {
  const thumb = hand[THUMB_TIP];
  const index = hand[INDEX_TIP];
  return { x: 1 - (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 };
}

/** Ce que les gestes peuvent commander (fourni par le composant, branché sur le moteur). */
export interface HandActions {
  /** Pad XY : x de -1 à 1 (filtre), y de 0 à 1 (écho). */
  xy(x: number, y: number): void;
  xyRelease(): void;
  cutStart(): void;
  cutEnd(): void;
  sirenStart(): void;
  sirenStop(): void;
}

/** Ce que le panneau affiche : quel geste est actif, et où est le point de pince. */
export interface HandState {
  hands: number;
  grab: Point | null;
  cut: boolean;
  siren: boolean;
}

/** Nombre d'images consécutives pour valider un geste (anti-faux départs, ~0,1 s). */
const CONFIRM_FRAMES = 4;

/**
 * Sirène : bras en l'air, MediaPipe perd souvent une main pendant une image. On regarde donc
 * les 8 dernières images : il en faut 5 avec les deux mains levées pour lancer la sirène,
 * et 8 de suite sans elles pour l'arrêter.
 */
const SIREN_WINDOW = 8;
const SIREN_START_FRAMES = 5;
const SIREN_STOP_FRAMES = 8;

/**
 * Traduit les mains détectées, image après image, en commandes :
 * - pince + déplacement → pad XY (gauche/droite = filtre, haut/bas = écho) ;
 * - poing fermé → coupe kick et basse tant qu'il reste fermé (on rouvre la main = drop) ;
 * - deux mains levées (moitié haute de l'image, doigts vers le haut) → sirène.
 * Le poing et la sirène doivent tenir quelques images avant de partir (et avant de s'arrêter).
 * La position de la pince est lissée pour que les réglages ne tremblent pas.
 */
export class HandMapper {
  private pinching: boolean[] = [];
  private grab: Point | null = null;
  private fistFrames = 0;
  private noFistFrames = 0;
  private cut = false;
  /** Les dernières images : true quand les deux mains étaient levées. */
  private sirenHistory: boolean[] = [];
  private noSirenFrames = 0;
  private siren = false;

  constructor(
    private readonly actions: HandActions,
    /** Lissage de la pince : 0 = figé, 1 = aucun lissage. */
    private readonly smoothing = 0.35,
  ) {}

  update(hands: Point[][], enabled = { grab: true, cut: true, siren: true }): HandState {
    const poses = hands.map((hand, i) => classify(hand, this.pinching[i] ?? false));
    this.pinching = poses.map((pose) => pose === 'pinch');

    // Pince → pad XY
    const pinchIndex = enabled.grab ? poses.indexOf('pinch') : -1;
    if (pinchIndex >= 0) {
      const target = pinchPoint(hands[pinchIndex]);
      this.grab = this.grab
        ? { x: this.grab.x + (target.x - this.grab.x) * this.smoothing, y: this.grab.y + (target.y - this.grab.y) * this.smoothing }
        : target;
      this.actions.xy(this.grab.x * 2 - 1, Math.min(1, Math.max(0, 1 - this.grab.y)));
    } else if (this.grab) {
      this.grab = null;
      this.actions.xyRelease();
    }

    // Poing → coupe
    const fist = enabled.cut && poses.includes('fist');
    this.fistFrames = fist ? this.fistFrames + 1 : 0;
    this.noFistFrames = fist ? 0 : this.noFistFrames + 1;
    if (!this.cut && this.fistFrames >= CONFIRM_FRAMES) {
      this.cut = true;
      this.actions.cutStart();
    } else if (this.cut && this.noFistFrames >= CONFIRM_FRAMES) {
      this.cut = false;
      this.actions.cutEnd();
    }

    // Deux mains levées → sirène (tolère les images où MediaPipe perd une main)
    const raised = enabled.siren && hands.length >= 2 && hands.slice(0, 2).every((hand) => isRaised(hand, this.siren));
    this.sirenHistory = [...this.sirenHistory, raised].slice(-SIREN_WINDOW);
    this.noSirenFrames = raised ? 0 : this.noSirenFrames + 1;
    const raisedFrames = this.sirenHistory.filter(Boolean).length;
    if (!this.siren && raisedFrames >= SIREN_START_FRAMES) {
      this.siren = true;
      this.actions.sirenStart();
    } else if (this.siren && this.noSirenFrames >= SIREN_STOP_FRAMES) {
      this.siren = false;
      this.actions.sirenStop();
    }

    return { hands: hands.length, grab: this.grab, cut: this.cut, siren: this.siren };
  }

  /** Arrêt de la caméra : on relâche tout ce qui était tenu. */
  releaseAll(): void {
    if (this.grab) this.actions.xyRelease();
    if (this.cut) this.actions.cutEnd();
    if (this.siren) this.actions.sirenStop();
    this.grab = null;
    this.cut = this.siren = false;
    this.fistFrames = this.noSirenFrames = 0;
    this.sirenHistory = [];
  }
}
