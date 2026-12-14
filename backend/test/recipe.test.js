import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_RECIPE, blendRecipes, parsePrompts, sanitizeRecipe } from "../src/recipe.js";

test("sanitizeRecipe remplace les valeurs invalides par les valeurs par défaut", () => {
  const recipe = sanitizeRecipe({
    bpm: 999,
    key: "H",
    scale: "inconnue",
    density: -3,
    kit: "guitare",
    kick: "x.x",
    bass: "1234567.1234567.",
    lead: "9.8.7...........",
    chords: [1, 9],
  });
  assert.equal(recipe.bpm, 180); // borné à 180
  assert.equal(recipe.key, DEFAULT_RECIPE.key);
  assert.equal(recipe.scale, DEFAULT_RECIPE.scale);
  assert.equal(recipe.density, 0);
  assert.equal(recipe.kit, DEFAULT_RECIPE.kit);
  assert.equal(recipe.kick, DEFAULT_RECIPE.kick); // pas 16 caractères
  assert.equal(recipe.bass, "1234567.1234567."); // valide, conservé
  assert.equal(recipe.lead, "9.8.7..........."); // valide, conservé
  assert.deepEqual(recipe.chords, DEFAULT_RECIPE.chords); // 9 n'est pas un degré
});

test("sanitizeRecipe accepte des motifs en majuscules", () => {
  assert.equal(sanitizeRecipe({ kick: "X...X...X...X..." }).kick, "x...x...x...x...");
});

test("parsePrompts garde les styles actifs et refuse plus de 8 styles", () => {
  assert.deepEqual(
    parsePrompts({ prompts: [{ text: " dub ", weight: 0.5 }, { text: "", weight: 1 }, { text: "jazz", weight: 0 }] }),
    [{ text: "dub", weight: 0.5 }],
  );
  assert.equal(parsePrompts({ prompts: [] }), null);
  assert.equal(parsePrompts({ prompts: Array(9).fill({ text: "a", weight: 1 }) }), null);
  assert.equal(parsePrompts({ prompts: [{ text: "dub", weight: 0 }] }), null);
});

test("blendRecipes fait une moyenne pondérée des réglages", () => {
  const slow = { ...DEFAULT_RECIPE, name: "lent", bpm: 60 };
  const fast = { ...DEFAULT_RECIPE, name: "rapide", bpm: 160 };
  const blended = blendRecipes([
    { recipe: slow, weight: 0.75 },
    { recipe: fast, weight: 0.25 },
  ]);
  assert.equal(blended.bpm, 85); // 60 × 0,75 + 160 × 0,25
  assert.equal(blended.name, "lent + rapide");
});

test("blendRecipes tire chaque piste selon les poids", () => {
  const a = { ...DEFAULT_RECIPE, kick: "x...............", kit: "808" };
  const b = { ...DEFAULT_RECIPE, kick: "x.x.x.x.x.x.x.x.", kit: "chip" };
  const parts = [
    { recipe: a, weight: 0.75 },
    { recipe: b, weight: 0.25 },
  ];
  // Tirage à 0 → toujours la 1re recette ; tirage à 0,9 → toujours la 2de (0,9 > 0,75).
  assert.equal(blendRecipes(parts, () => 0).kick, a.kick);
  assert.equal(blendRecipes(parts, () => 0.9).kit, "chip");
});
