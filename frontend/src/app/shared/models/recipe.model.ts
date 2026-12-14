export type Scale =
  | 'minor'
  | 'major'
  | 'dorian'
  | 'phrygian'
  | 'mixolydian'
  | 'lydian'
  | 'harmonicMinor'
  | 'pentatonicMinor'
  | 'pentatonicMajor'
  | 'blues';
export type Kit = 'electro' | '808' | 'acoustic' | 'lofi' | 'chip';
export type BassSound = 'sub' | 'acid' | 'pluck' | 'fm' | 'square';
export type ChordSound = 'stab' | 'pad' | 'keys' | 'organ' | 'pluck' | 'bell';
export type LeadSound = 'none' | 'bell' | 'pluck' | 'square' | 'saw' | 'flute';

/** Les pistes dont le motif est une suite de "x" (coup) et de "." (silence). */
export type PatternTrack = 'kick' | 'snare' | 'hihat' | 'perc' | 'chord';

/** Les réglages numériques modifiables en direct. */
export type NumericField = 'bpm' | 'density' | 'brightness' | 'swing' | 'delay' | 'reverb';

/** Description complète d'une boucle. Même format que backend/src/recipe.js. */
export interface Recipe {
  name: string;
  bpm: number;
  key: string;
  scale: Scale;
  density: number;
  brightness: number;
  swing: number;
  delay: number;
  reverb: number;
  kit: Kit;
  bassSound: BassSound;
  chordSound: ChordSound;
  leadSound: LeadSound;
  kick: string;
  snare: string;
  hihat: string;
  perc: string;
  chord: string;
  bass: string;
  lead: string;
  chords: number[];
}

/** Un style tapé par l'utilisateur, avec son poids (0 à 1). */
export interface WeightedPrompt {
  text: string;
  weight: number;
}

export interface GenerateResponse {
  recipe: Recipe;
  source: 'gemini' | 'local';
  seed: number;
  warning?: string;
}

/** Une composition sauvegardée dans MongoDB par son auteur. */
export interface Composition {
  id: string;
  ownerId: string;
  name: string;
  prompts: WeightedPrompt[];
  recipe: Recipe;
  createdAt: string;
  updatedAt: string;
}

export interface Health {
  status: string;
  ai: 'gemini' | 'local';
  db: boolean;
}

/** Boucle jouée avant la première génération (identique à DEFAULT_RECIPE du backend). */
export const DEFAULT_RECIPE: Recipe = {
  name: 'Dub techno',
  bpm: 118,
  key: 'D',
  scale: 'minor',
  density: 0.5,
  brightness: 0.4,
  swing: 0.1,
  delay: 0.6,
  reverb: 0.4,
  kit: 'electro',
  bassSound: 'sub',
  chordSound: 'stab',
  leadSound: 'bell',
  kick: 'x...x...x...x...',
  snare: '....x.......x...',
  hihat: '..x...x...x...x.',
  perc: '................',
  chord: '..x.......x..x..',
  bass: '1.....1...5...4.',
  lead: '........5.....3.',
  chords: [1, 1, 6, 7],
};

/** Les 8 pads de départ, façon Magenta : un seul est actif. */
export const DEFAULT_PADS: WeightedPrompt[] = [
  { text: 'Dub techno', weight: 1 },
  { text: 'Reggae roots', weight: 0 },
  { text: 'Jazz lo-fi', weight: 0 },
  { text: 'Ambient spatial', weight: 0 },
  { text: 'Synthwave', weight: 0 },
  { text: 'Afrobeat', weight: 0 },
  { text: 'Drum and bass', weight: 0 },
  { text: 'Chiptune joyeux', weight: 0 },
];

/** Couleur de chaque pad : reprise par les orbes, le fond de page et le visualiseur. */
export const PAD_COLORS = ['#ff2e88', '#ffa63d', '#2de2e6', '#9b5cff', '#ffd23f', '#ff5f6d', '#3dffb5', '#c86bff'];

// Libellés affichés dans les menus déroulants.
export const SCALE_LABELS: Record<Scale, string> = {
  minor: 'Mineur',
  major: 'Majeur',
  dorian: 'Dorien',
  phrygian: 'Phrygien',
  mixolydian: 'Mixolydien',
  lydian: 'Lydien',
  harmonicMinor: 'Mineur harmonique',
  pentatonicMinor: 'Pentatonique mineure',
  pentatonicMajor: 'Pentatonique majeure',
  blues: 'Blues',
};
export const KIT_LABELS: Record<Kit, string> = {
  electro: 'Électro',
  '808': 'Trap 808',
  acoustic: 'Acoustique',
  lofi: 'Lo-fi',
  chip: '8-bit',
};
export const BASS_LABELS: Record<BassSound, string> = {
  sub: 'Sub',
  acid: 'Acid',
  pluck: 'Pincée',
  fm: 'FM',
  square: 'Carrée',
};
export const CHORD_LABELS: Record<ChordSound, string> = {
  stab: 'Stab dub',
  pad: 'Nappe',
  keys: 'Piano électrique',
  organ: 'Orgue',
  pluck: 'Pizzicato',
  bell: 'Cloches',
};
export const LEAD_LABELS: Record<LeadSound, string> = {
  none: 'Aucune',
  bell: 'Cloche',
  pluck: 'Pincée',
  square: '8-bit',
  saw: 'Synthé lead',
  flute: 'Flûte',
};
