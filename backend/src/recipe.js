// Une « recette » décrit entièrement une boucle musicale : tempo, tonalité,
// instruments, motifs rythmiques sur 16 pas, mélodie et effets. Le backend la
// produit (avec Gemini ou avec le générateur local) et le frontend la joue avec Tone.js.
// Ce fichier définit le FORMAT de la recette et sa validation.

export const KEYS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const SCALES = [
  "minor", "major", "dorian", "phrygian", "mixolydian", "lydian",
  "harmonicMinor", "pentatonicMinor", "pentatonicMajor", "blues",
];
export const KITS = ["electro", "808", "acoustic", "lofi", "chip"];
export const BASS_SOUNDS = ["sub", "acid", "pluck", "fm", "square"];
export const CHORD_SOUNDS = ["stab", "pad", "keys", "organ", "pluck", "bell"];
export const LEAD_SOUNDS = ["none", "bell", "pluck", "square", "saw", "flute"];

export const NUMERIC_FIELDS = ["bpm", "density", "brightness", "swing", "delay", "reverb"];
export const MAX_PROMPTS = 8;
export const SILENT = "................";

/** Recette par défaut : une boucle de dub techno. Sert aussi de valeurs de secours. */
export const DEFAULT_RECIPE = Object.freeze({
  name: "Dub techno",
  bpm: 118,
  key: "D",
  scale: "minor",
  density: 0.5,
  brightness: 0.4,
  swing: 0.1,
  delay: 0.6,
  reverb: 0.4,
  // Instruments utilisés (le frontend sait fabriquer chacun de ces sons)
  kit: "electro",
  bassSound: "sub",
  chordSound: "stab",
  leadSound: "bell",
  // 16 caractères = 16 doubles-croches = 1 mesure. "x" = coup joué, "." = silence.
  kick: "x...x...x...x...",
  snare: "....x.......x...",
  hihat: "..x...x...x...x.",
  perc: SILENT,
  chord: "..x.......x..x..",
  // Chiffre = degré joué par la basse, relatif à l'accord en cours.
  bass: "1.....1...5...4.",
  // Chiffre = degré de la gamme joué par la mélodie (8 et 9 = octave au-dessus).
  lead: "........5.....3.",
  // Un accord par mesure (degrés de la gamme) : ici la boucle fait 4 mesures.
  chords: [1, 1, 6, 7],
});

const DRUM_PATTERN = /^[x.]{16}$/;
const BASS_PATTERN = /^[1-7.]{16}$/;
const LEAD_PATTERN = /^[1-9.]{16}$/;

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function pattern(value, regex, fallback) {
  const text = String(value ?? "").toLowerCase();
  return regex.test(text) ? text : fallback;
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function validChords(value) {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 8 &&
    value.every((degree) => Number.isInteger(degree) && degree >= 1 && degree <= 7)
  );
}

/**
 * Transforme n'importe quel objet en recette valide.
 * Une valeur absente ou incorrecte est remplacée par celle de DEFAULT_RECIPE.
 * On ne fait jamais confiance à une donnée externe : ni au client, ni à l'IA.
 */
export function sanitizeRecipe(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_RECIPE;
  return {
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 60) : d.name,
    bpm: Math.round(clamp(r.bpm, 60, 180, d.bpm)),
    key: oneOf(r.key, KEYS, d.key),
    scale: oneOf(r.scale, SCALES, d.scale),
    density: clamp(r.density, 0, 1, d.density),
    brightness: clamp(r.brightness, 0, 1, d.brightness),
    swing: clamp(r.swing, 0, 1, d.swing),
    delay: clamp(r.delay, 0, 1, d.delay),
    reverb: clamp(r.reverb, 0, 1, d.reverb),
    kit: oneOf(r.kit, KITS, d.kit),
    bassSound: oneOf(r.bassSound, BASS_SOUNDS, d.bassSound),
    chordSound: oneOf(r.chordSound, CHORD_SOUNDS, d.chordSound),
    leadSound: oneOf(r.leadSound, LEAD_SOUNDS, d.leadSound),
    kick: pattern(r.kick, DRUM_PATTERN, d.kick),
    snare: pattern(r.snare, DRUM_PATTERN, d.snare),
    hihat: pattern(r.hihat, DRUM_PATTERN, d.hihat),
    perc: pattern(r.perc, DRUM_PATTERN, d.perc),
    chord: pattern(r.chord, DRUM_PATTERN, d.chord),
    bass: pattern(r.bass, BASS_PATTERN, d.bass),
    lead: pattern(r.lead, LEAD_PATTERN, d.lead),
    chords: validChords(r.chords) ? [...r.chords] : [...d.chords],
  };
}

/**
 * Vérifie le corps de POST /api/recipes/generate.
 * Renvoie la liste des styles actifs { text, weight } ou null si la requête est invalide.
 */
export function parsePrompts(body) {
  const list = body?.prompts;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_PROMPTS) return null;
  const prompts = list
    .map((prompt) => ({
      text: String(prompt?.text ?? "").trim().slice(0, 200),
      weight: clamp(prompt?.weight, 0, 1, 0),
    }))
    .filter((prompt) => prompt.text && prompt.weight > 0);
  return prompts.length ? prompts : null;
}

/**
 * Groupes de champs tirés ensemble lors d'un mélange : un motif de mélodie
 * n'a de sens qu'avec le son de mélodie qui va avec, etc.
 */
const BLEND_GROUPS = [
  ["kick"], ["snare"], ["hihat"], ["perc"], ["kit"],
  ["chord", "chordSound"], ["bass", "bassSound"], ["lead", "leadSound"],
  ["scale"], ["chords"],
];

/**
 * Mélange plusieurs recettes selon leurs poids, comme les curseurs de Magenta / Lyria :
 * - les réglages numériques (tempo, effets…) sont une moyenne pondérée ;
 * - pour chaque groupe (kick, basse, mélodie…), on tire au sort la recette d'origine,
 *   avec une probabilité proportionnelle à son poids : à 70 % / 30 %, le kick a
 *   7 chances sur 10 de venir du premier style ;
 * - la tonalité vient du style dominant (le plus gros poids).
 * `random` est une fonction qui renvoie un nombre entre 0 et 1 : on la passe en
 * paramètre pour pouvoir rendre le tirage reproductible (tests, mode live).
 */
export function blendRecipes(parts, random = Math.random) {
  const total = parts.reduce((sum, part) => sum + part.weight, 0);
  const dominant = parts.reduce((best, part) => (part.weight > best.weight ? part : best));

  const weightedPick = () => {
    let ticket = random() * total;
    for (const part of parts) {
      ticket -= part.weight;
      if (ticket < 0) return part.recipe;
    }
    return parts[parts.length - 1].recipe;
  };

  const blended = {
    ...dominant.recipe,
    name: parts.map((part) => part.recipe.name).join(" + "),
  };
  for (const field of NUMERIC_FIELDS) {
    blended[field] = parts.reduce((sum, part) => sum + part.recipe[field] * part.weight, 0) / total;
  }
  for (const group of BLEND_GROUPS) {
    const source = weightedPick();
    for (const field of group) blended[field] = source[field];
  }
  return sanitizeRecipe(blended);
}
