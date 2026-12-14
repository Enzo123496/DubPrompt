// Générateur local : transforme un texte (« techno sombre en la mineur ») en recette,
// sans IA externe. Utilisé quand il n'y a pas de clé Gemini, quand Gemini échoue,
// et pour le mode live (mélange instantané quand on bouge les curseurs).

import { GENRES, MOODS } from "./genres.js";
import { KEYS, SILENT, blendRecipes, sanitizeRecipe } from "./recipe.js";

// ---------------------------------------------------------------------------
// Hasard reproductible
// ---------------------------------------------------------------------------

/**
 * Générateur de nombres pseudo-aléatoires « mulberry32 ».
 * Même graine (seed) → même suite de nombres. Cela permet :
 *  - de recréer exactement la même composition (tests, compositions sauvegardées) ;
 *  - de garder la même composition pendant qu'on bouge les curseurs en mode live.
 */
export function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  return Math.floor(Math.random() * 2 ** 31);
}

/** Empreinte numérique d'un texte : deux styles différents ne partent pas du même hasard. */
export function hash(text) {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 1_000_003;
  return value;
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const between = (rng, [min, max]) => min + rng() * (max - min);

// ---------------------------------------------------------------------------
// Fabrication des motifs
// ---------------------------------------------------------------------------

/** Inverse chaque pas avec une probabilité `amount` : le motif de base varie un peu. */
export function mutatePattern(pattern, rng, amount) {
  if (!pattern.includes("x")) return pattern; // on ne fait pas jouer une piste muette
  return [...pattern].map((cell) => (rng() < amount ? (cell === "x" ? "." : "x") : cell)).join("");
}

/**
 * Mélodie par « marche aléatoire » : on part d'un degré, puis chaque note suivante
 * monte ou descend d'un petit intervalle. Les temps forts (pas pairs) ont plus de notes.
 */
export function melody(rng, density) {
  let degree = 1 + Math.floor(rng() * 5);
  let result = "";
  for (let step = 0; step < 16; step++) {
    const chance = step % 2 === 0 ? density : density / 3;
    if (rng() < chance) {
      result += degree;
      degree = Math.min(9, Math.max(1, degree + pick(rng, [-2, -1, -1, 0, 1, 1, 2])));
    } else {
      result += ".";
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Lecture du texte
// ---------------------------------------------------------------------------

/** Expression régulière d'un mot entier : « rap » ne doit pas correspondre à « rapide ». */
function wordRegex(word, flags = "u") {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\d])${escaped}(?=$|[^\\p{L}\\d])`, flags);
}

function containsWord(text, word) {
  return wordRegex(word).test(text);
}

/** Toutes les paires (mot-clé, genre), les plus longues d'abord. */
const GENRE_WORDS = GENRES.flatMap((genre) => genre.words.map((word) => ({ word, genre }))).sort(
  (a, b) => b.word.length - a.word.length,
);

/**
 * Trouve les genres et ambiances cités dans le texte.
 * Un mot reconnu est retiré du texte : « dub techno » déclenche le genre dubtechno,
 * et pas en plus « dub » et « techno ».
 */
export function analyse(text) {
  let rest = ` ${text.toLowerCase()} `;
  const genres = [];
  for (const { word, genre } of GENRE_WORDS) {
    if (containsWord(rest, word)) {
      if (!genres.includes(genre)) genres.push(genre);
      rest = rest.replace(wordRegex(word, "gu"), "$1 ");
    }
  }
  const moods = MOODS.filter((mood) => mood.words.some((word) => containsWord(rest, word)));
  return { genres, moods };
}

const FRENCH_NOTES = { do: "C", ré: "D", re: "D", mi: "E", fa: "F", sol: "G", la: "A", si: "B" };

/**
 * Repère une tonalité demandée : « en la mineur », « en fa dièse », « in C# minor ».
 * Renvoie { key, scale? } ou null.
 */
export function detectKey(text) {
  const french = text
    .toLowerCase()
    .match(/(?:^|\s)en (do|ré|re|mi|fa|sol|la|si)(?: ?(dièse|diese|#|bémol|bemol|b))?(?: (majeur|mineur))?(?=$|[\s,.!?])/u);
  const english = text.match(/\bin ([A-G])(#|b)?(?: (major|minor))?(?=$|[\s,.!?])/);

  const found = french
    ? { note: FRENCH_NOTES[french[1]], accidental: french[2] ?? "", mode: french[3] ?? "" }
    : english
      ? { note: english[1], accidental: english[2] ?? "", mode: english[3] ?? "" }
      : null;
  if (!found) return null;

  // Dièse = un demi-ton au-dessus, bémol = un demi-ton en dessous.
  const shift = /dièse|diese|#/.test(found.accidental) ? 1 : /bémol|bemol|b/.test(found.accidental) ? -1 : 0;
  const key = KEYS[(KEYS.indexOf(found.note) + shift + 12) % 12];
  const scale = /mineur|minor/.test(found.mode) ? "minor" : /majeur|major/.test(found.mode) ? "major" : undefined;
  return { key, scale };
}

// ---------------------------------------------------------------------------
// Construction de la recette
// ---------------------------------------------------------------------------

/** Tire au sort une recette dans les plages d'un genre. */
export function fromGenre(genre, rng) {
  const leadSound = pick(rng, genre.leadSounds);
  return {
    name: genre.id,
    bpm: between(rng, genre.bpm),
    key: pick(rng, KEYS),
    scale: pick(rng, genre.scales),
    density: between(rng, genre.density),
    brightness: between(rng, genre.brightness),
    swing: between(rng, genre.swing),
    delay: between(rng, genre.delay),
    reverb: between(rng, genre.reverb),
    kit: pick(rng, genre.kits),
    bassSound: pick(rng, genre.bassSounds),
    chordSound: pick(rng, genre.chordSounds),
    leadSound,
    kick: mutatePattern(pick(rng, genre.kick), rng, 0.03),
    snare: mutatePattern(pick(rng, genre.snare), rng, 0.02),
    hihat: mutatePattern(pick(rng, genre.hihat), rng, 0.08),
    perc: mutatePattern(pick(rng, genre.perc), rng, 0.06),
    chord: pick(rng, genre.chord),
    bass: pick(rng, genre.bass),
    lead: leadSound === "none" ? SILENT : melody(rng, genre.leadDensity),
    chords: pick(rng, genre.progressions),
  };
}

function applyMood(recipe, mood, rng) {
  const result = { ...recipe };
  if (mood.scales) result.scale = pick(rng, mood.scales);
  if (mood.bpm) result.bpm *= mood.bpm;
  for (const field of ["density", "brightness", "delay", "reverb"]) {
    if (mood[field]) result[field] += mood[field];
  }
  if (mood.leadSounds) {
    result.leadSound = pick(rng, mood.leadSounds);
    if (result.lead === SILENT) result.lead = melody(rng, 0.2);
  }
  return result;
}

/**
 * Recette pour un seul texte.
 * - genres reconnus → tirage dans ces genres (mélangés s'il y en a plusieurs) ;
 * - aucun genre reconnu → un genre au hasard : n'importe quel texte donne quelque chose ;
 * - puis les ambiances, puis la tonalité (demandée dans le texte, sinon au hasard).
 */
export function recipeFromText(text, seed = 0) {
  const rng = createRng(hash(text.toLowerCase()) + seed);
  const { genres, moods } = analyse(text);
  const chosen = genres.length ? genres : [pick(rng, GENRES)];

  let recipe =
    chosen.length === 1
      ? fromGenre(chosen[0], rng)
      : blendRecipes(chosen.map((genre) => ({ recipe: sanitizeRecipe(fromGenre(genre, rng)), weight: 1 })), rng);

  for (const mood of moods) recipe = applyMood(recipe, mood, rng);

  const requested = detectKey(text);
  recipe.key = requested?.key ?? pick(rng, KEYS);
  if (requested?.scale) recipe.scale = requested.scale;
  recipe.name = text.trim();
  return sanitizeRecipe(recipe);
}

/**
 * Point d'entrée : une recette par style, puis mélange selon les poids.
 * Avec la même graine, bouger un curseur ne change que le mélange, pas les
 * recettes de chaque style : la musique évolue au lieu de tout recommencer.
 */
export function generateLocally(prompts, seed = randomSeed()) {
  const parts = prompts.map((prompt) => ({ recipe: recipeFromText(prompt.text, seed), weight: prompt.weight }));
  return blendRecipes(parts, createRng(seed));
}
