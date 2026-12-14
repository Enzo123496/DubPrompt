import { GoogleGenAI, Type } from "@google/genai";
import { BASS_SOUNDS, CHORD_SOUNDS, KEYS, KITS, LEAD_SOUNDS, SCALES } from "./recipe.js";

// La clé reste dans backend/.env : elle ne doit jamais apparaître dans Angular,
// sinon n'importe quel visiteur pourrait la lire dans le navigateur.
export function hasGemini() {
  return Boolean(process.env.GEMINI_API_KEY);
}

/**
 * Schéma de la réponse attendue. Gemini est obligé de répondre un JSON
 * qui respecte cette forme (« structured output »), au lieu d'un texte libre.
 */
const PATTERN = { type: Type.STRING, description: '16 caractères : "x" = coup, "." = silence' };
const LEVEL = { type: Type.NUMBER, description: "entre 0 et 1" };

const RECIPE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: "titre court et évocateur, en français" },
    bpm: { type: Type.INTEGER, description: "entre 60 et 180" },
    key: { type: Type.STRING, enum: KEYS },
    scale: { type: Type.STRING, enum: SCALES },
    density: LEVEL,
    brightness: LEVEL,
    swing: LEVEL,
    delay: LEVEL,
    reverb: LEVEL,
    kit: { type: Type.STRING, enum: KITS },
    bassSound: { type: Type.STRING, enum: BASS_SOUNDS },
    chordSound: { type: Type.STRING, enum: CHORD_SOUNDS },
    leadSound: { type: Type.STRING, enum: LEAD_SOUNDS },
    kick: PATTERN,
    snare: PATTERN,
    hihat: PATTERN,
    perc: PATTERN,
    chord: PATTERN,
    bass: { type: Type.STRING, description: '16 caractères : chiffre 1 à 7 = note, "." = silence' },
    lead: { type: Type.STRING, description: '16 caractères : chiffre 1 à 9 = note, "." = silence' },
    chords: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: "4 degrés de 1 à 7" },
  },
  required: [
    "name", "bpm", "key", "scale", "density", "brightness", "swing", "delay", "reverb",
    "kit", "bassSound", "chordSound", "leadSound",
    "kick", "snare", "hihat", "perc", "chord", "bass", "lead", "chords",
  ],
};

function buildPrompt(prompts) {
  const styles = prompts
    .map((prompt) => `- "${prompt.text}" (poids ${prompt.weight.toFixed(2)})`)
    .join("\n");

  return `Tu es producteur de musique. Compose une boucle originale qui mélange les styles
suivants ; plus le poids est élevé, plus le style doit s'entendre :
${styles}

Sois créatif : choisis librement la tonalité, la gamme et les instruments qui
correspondent le mieux, et évite les choix les plus banals.

Format :
- Une mesure = 16 pas (doubles-croches). kick, snare, hihat, perc et chord font exactement
  16 caractères : "x" = coup joué, "." = silence. Une piste peut être entièrement silencieuse.
- bass : 16 caractères, chiffre de 1 à 7 = degré joué par la basse, relatif à l'accord en cours
  (1 = fondamentale, 5 = quinte), "." = silence.
- lead : la mélodie, 16 caractères, chiffre de 1 à 9 = degré de la gamme (8 et 9 = octave
  au-dessus), "." = silence. Mettre leadSound à "none" s'il n'y a pas de mélodie.
- chords : 4 degrés de la gamme (1 à 7), un accord par mesure.
- Instruments : kit (batterie) electro, 808, acoustic, lofi ou chip ; bassSound sub, acid,
  pluck, fm ou square ; chordSound stab, pad, keys, organ, pluck ou bell ; leadSound none,
  bell, pluck, square, saw ou flute.
- bpm entre 60 et 180. density (nombre de notes), brightness (son sombre → brillant),
  swing, delay (écho) et reverb (réverbération) entre 0 et 1.`;
}

let client;

/** Demande une recette à Gemini. Le résultat doit encore être validé par sanitizeRecipe. */
export async function generateWithGemini(prompts) {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const response = await client.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    contents: buildPrompt(prompts),
    config: {
      responseMimeType: "application/json",
      responseSchema: RECIPE_SCHEMA,
      temperature: 1.2,
    },
  });
  return JSON.parse(response.text);
}
