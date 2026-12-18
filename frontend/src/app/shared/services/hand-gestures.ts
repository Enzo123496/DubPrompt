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

export type HandPose = 'pinch' | 'fist' | 'open' | 'shaka' | 'point' | 'other';

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const INDEX_BASE = 5;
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
function isExtended(hand: Point[], { tip, joint }: { tip: number; joint: number }): boolean {
  return distance(hand[WRIST], hand[tip]) > distance(hand[WRIST], hand[joint]) * 1.1;
}

export function extendedFingers(hand: Point[]): number {
  return FINGERS.filter((finger) => isExtended(hand, finger)).length;
}

/** Le pouce est écarté si son bout est loin de la base de l'index (rapporté à la taille de la main). */
export function thumbOut(hand: Point[]): boolean {
  return distance(hand[THUMB_TIP], hand[INDEX_BASE]) / handSize(hand) > 0.6;
}

/** Le signe 🤙 (façon Griezmann) : pouce et auriculaire levés, index, majeur et annulaire repliés. */
export function isShaka(hand: Point[]): boolean {
  const [index, middle, ring, pinky] = FINGERS.map((finger) => isExtended(hand, finger));
  return pinky && !index && !middle && !ring && thumbOut(hand);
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
/**
 * L'index pointé vers le haut ☝️ : index tendu, majeur, annulaire et auriculaire repliés,
 * et le bout de l'index au-dessus de sa base (y vers le bas dans l'image). Le pouce est libre.
 */
export function isPointingUp(hand: Point[]): boolean {
  const [index, middle, ring, pinky] = FINGERS.map((finger) => isExtended(hand, finger));
  return index && !middle && !ring && !pinky && hand[INDEX_TIP].y < hand[INDEX_BASE].y;
}

export function classify(hand: Point[], wasPinching = false): HandPose {
  const extended = extendedFingers(hand);
  if (extended === 0) return 'fist';
  if (pinchRatio(hand) < (wasPinching ? 0.55 : 0.35)) return 'pinch';
  if (extended === 4) return 'open';
  if (isShaka(hand)) return 'shaka';
  if (isPointingUp(hand)) return 'point';
  return 'other';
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
  /** Signe 🤙 fait : la montée démarre et tient tant qu'on garde le signe. */
  buildStart(): void;
  /** Signe 🤙 défait (ou main sortie de l'image) : c'est le drop. */
  buildEnd(): void;
}

/** Ce que le panneau affiche : quel geste est actif, et où est le point de pince. */
export interface HandState {
  hands: number;
  grab: Point | null;
  cut: boolean;
  siren: boolean;
  /** Le signe 🤙 est tenu (la montée a été lancée). */
  build: boolean;
}

/** Nombre d'images consécutives pour valider un geste (anti-faux départs, ~0,1 s). */
const CONFIRM_FRAMES = 4;

/**
 * Sirène : deux mains à l'image, chacune l'index pointé vers le haut ☝️☝️. MediaPipe perd
 * parfois une main pendant une image : on regarde donc les 6 dernières images, il en faut 3
 * avec le geste pour lancer la sirène (~0,1 s), et 8 de suite sans lui pour l'arrêter.
 */
const SIREN_WINDOW = 6;
const SIREN_START_FRAMES = 3;
const SIREN_STOP_FRAMES = 8;

/**
 * Traduit les mains détectées, image après image, en commandes :
 * - pince + déplacement → pad XY (gauche/droite = filtre, haut/bas = écho) ;
 * - poing fermé → coupe kick et basse tant qu'il reste fermé (on rouvre la main = drop) ;
 * - les deux index pointés vers le haut ☝️☝️ → sirène ;
 * - signe 🤙 (pouce et auriculaire levés) → montée tenue ; on enlève la main → drop.
 * Le poing et la sirène doivent tenir quelques images avant de partir (et avant de s'arrêter).
 * La position de la pince est lissée pour que les réglages ne tremblent pas.
 */
export class HandMapper {
  private pinching: boolean[] = [];
  private grab: Point | null = null;
  private fistFrames = 0;
  private noFistFrames = 0;
  private cut = false;
  /** Les dernières images : true quand les deux index pointaient vers le haut. */
  private sirenHistory: boolean[] = [];
  private noSirenFrames = 0;
  private siren = false;
  private shakaFrames = 0;
  private noShakaFrames = 0;
  /** Vrai dès que le signe 🤙 a lancé la montée, jusqu'à ce que la main le défasse. */
  private shaka = false;

  constructor(
    private readonly actions: HandActions,
    /** Lissage de la pince : 0 = figé, 1 = aucun lissage. */
    private readonly smoothing = 0.35,
  ) {}

  update(hands: Point[][], enabled = { grab: true, cut: true, siren: true, build: true }): HandState {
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

    // Les deux index vers le haut → sirène (tolère les images où MediaPipe perd une main)
    const bothPointing = enabled.siren && poses.length >= 2 && poses[0] === 'point' && poses[1] === 'point';
    this.sirenHistory = [...this.sirenHistory, bothPointing].slice(-SIREN_WINDOW);
    this.noSirenFrames = bothPointing ? 0 : this.noSirenFrames + 1;
    const pointingFrames = this.sirenHistory.filter(Boolean).length;
    if (!this.siren && pointingFrames >= SIREN_START_FRAMES) {
      this.siren = true;
      this.actions.sirenStart();
    } else if (this.siren && this.noSirenFrames >= SIREN_STOP_FRAMES) {
      this.siren = false;
      this.actions.sirenStop();
    }

    // Signe 🤙 → la montée démarre et tient ; signe défait ou main partie → drop.
    const shaka = enabled.build && poses.includes('shaka');
    this.shakaFrames = shaka ? this.shakaFrames + 1 : 0;
    this.noShakaFrames = shaka ? 0 : this.noShakaFrames + 1;
    if (!this.shaka && this.shakaFrames >= CONFIRM_FRAMES) {
      this.shaka = true;
      this.actions.buildStart();
    } else if (this.shaka && this.noShakaFrames >= CONFIRM_FRAMES) {
      this.shaka = false;
      this.actions.buildEnd();
    }

    return { hands: hands.length, grab: this.grab, cut: this.cut, siren: this.siren, build: this.shaka };
  }

  /** Arrêt de la caméra : on relâche tout ce qui était tenu. */
  releaseAll(): void {
    if (this.grab) this.actions.xyRelease();
    if (this.cut) this.actions.cutEnd();
    if (this.siren) this.actions.sirenStop();
    if (this.shaka) this.actions.buildEnd();
    this.grab = null;
    this.cut = this.siren = this.shaka = false;
    this.shakaFrames = this.noShakaFrames = 0;
    this.fistFrames = this.noSirenFrames = 0;
    this.sirenHistory = [];
  }
}
