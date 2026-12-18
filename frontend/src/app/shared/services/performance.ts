// Calculs des effets DJ qui touchent au rythme. Ce sont des fonctions pures,
// sans Tone.js : elles se testent sans son.

/** Les groupes de pistes qu'on peut couper (« kill ») en direct. */
export type KillGroup = 'kick' | 'drums' | 'bass' | 'chords' | 'lead';
export type Kills = Record<KillGroup, boolean>;
export const NO_KILLS: Kills = { kick: false, drums: false, bass: false, chords: false, lead: false };

/** Un loop roll en cours : la boucle répète `length` pas à partir du pas `start`. */
export interface Roll {
  start: number;
  length: number;
}

/**
 * Début d'un loop roll : on se cale sur la case de la grille où l'on se trouve
 * (pour un roll de 4 pas lancé au pas 6, la répétition commence au pas 4).
 */
export function startRoll(stepIndex: number, length: number): Roll {
  return { start: Math.floor(stepIndex / length) * length, length };
}

/**
 * Le pas réellement joué. Sans roll, c'est le pas en cours.
 * Avec un roll, on tourne en rond dans les `length` pas, mais le compteur réel continue :
 * au relâchement, la musique reprend là où elle serait si on n'avait rien touché
 * (le mode « slip » des platines DJ).
 */
export function playedIndex(stepIndex: number, roll?: Roll): number {
  if (!roll) return stepIndex;
  return roll.start + ((stepIndex - roll.start) % roll.length);
}

/** Durée d'une montée (build-up), en pas : 4 mesures de 16 pas. */
export const BUILD_STEPS = 64;

/**
 * Ce que fait la montée à un pas donné :
 * - 'wait' : elle n'a pas encore commencé (on attend le début de la mesure) ;
 * - 'rise' : elle monte (ou reste au sommet de la tension) ;
 * - 'drop' : c'est le drop.
 * Montée normale (touche B) : drop automatique après 4 mesures.
 * Montée tenue (signe 🤙) : elle reste en tension tant qu'on tient, et ne lâche le drop
 * qu'au relâchement, au pas suivant.
 */
export function buildPhase(position: number, held: boolean, dropRequested: boolean): 'wait' | 'rise' | 'drop' {
  if (position < 0) return 'wait';
  if (held) return dropRequested ? 'drop' : 'rise';
  return position >= BUILD_STEPS ? 'drop' : 'rise';
}

export interface BuildStep {
  /** Vélocité de la caisse claire à ce pas, ou null s'il n'y en a pas. */
  snare: number | null;
  /** Dernière mesure de la montée : kick et basse se taisent pour créer la tension. */
  tension: boolean;
  /** Avancement de 0 à 1. */
  progress: number;
}

/**
 * Ce que joue la montée au pas `position` (0 à 63).
 * La caisse claire accélère : noires, puis croches, puis doubles-croches,
 * de plus en plus fort.
 */
export function buildStep(position: number): BuildStep {
  const bar = Math.floor(position / 16);
  const interval = [4, 2, 1, 1][bar] ?? 1;
  const progress = position / BUILD_STEPS;
  return {
    snare: position % interval === 0 ? 0.35 + progress * 0.65 : null,
    tension: bar === 3,
    progress,
  };
}
