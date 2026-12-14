import test from "node:test";
import assert from "node:assert/strict";
import { GENRES } from "../src/genres.js";
import { analyse, detectKey, generateLocally, recipeFromText } from "../src/generator.js";
import { sanitizeRecipe } from "../src/recipe.js";

test("tous les motifs des genres sont valides", () => {
  for (const genre of GENRES) {
    for (const field of ["kick", "snare", "hihat", "perc", "chord"]) {
      for (const pattern of genre[field]) {
        assert.match(pattern, /^[x.]{16}$/, `${genre.id}.${field} : « ${pattern} »`);
      }
    }
    for (const pattern of genre.bass) {
      assert.match(pattern, /^[1-7.]{16}$/, `${genre.id}.bass : « ${pattern} »`);
    }
  }
});

test("analyse reconnaît genres et ambiances, avec des mots entiers", () => {
  const { genres, moods } = analyse("Dub techno sombre");
  assert.deepEqual(genres.map((genre) => genre.id), ["dubtechno"]); // pas aussi « dub » et « techno »
  assert.equal(moods.length, 1);
  assert.equal(analyse("musique rapide").genres.length, 0); // « rap » n'est pas dans « rapide »
});

test("detectKey lit une tonalité en français ou en anglais", () => {
  assert.deepEqual(detectKey("jazz en la mineur"), { key: "A", scale: "minor" });
  assert.deepEqual(detectKey("techno en fa dièse"), { key: "F#", scale: undefined });
  assert.deepEqual(detectKey("house en si bémol majeur"), { key: "A#", scale: "major" });
  assert.deepEqual(detectKey("trap in C# minor"), { key: "C#", scale: "minor" });
  assert.equal(detectKey("ambient spatial"), null);
});

test("la tonalité demandée est respectée", () => {
  const recipe = recipeFromText("reggae en sol majeur", 42);
  assert.equal(recipe.key, "G");
  assert.equal(recipe.scale, "major");
});

test("même graine = même musique, graine différente = autre musique", () => {
  const prompts = [{ text: "afrobeat", weight: 1 }];
  assert.deepEqual(generateLocally(prompts, 7), generateLocally(prompts, 7));

  const variations = new Set();
  const keys = new Set();
  for (let seed = 0; seed < 20; seed++) {
    const recipe = generateLocally(prompts, seed);
    variations.add(JSON.stringify(recipe));
    keys.add(recipe.key);
  }
  assert.equal(variations.size, 20);
  assert.ok(keys.size >= 6, `seulement ${keys.size} tonalités différentes`);
});

test("un texte inconnu donne quand même une recette valide", () => {
  const recipe = recipeFromText("musique pour un mariage sur la lune", 3);
  assert.deepEqual(recipe, sanitizeRecipe(recipe));
  assert.equal(recipe.name, "musique pour un mariage sur la lune");
});

test("chaque genre produit ses propres instruments", () => {
  const chip = recipeFromText("chiptune", 1);
  assert.equal(chip.kit, "chip");
  assert.equal(chip.leadSound, "square");
  const lofi = recipeFromText("lofi", 1);
  assert.equal(lofi.kit, "lofi");
  assert.equal(lofi.chordSound, "keys");
});
