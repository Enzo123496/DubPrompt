import { PatternTrack, Recipe } from '../models/recipe.model';

// Petites mutations pour faire « vivre » la boucle, comme l'autopilote d'Endless Dub.
// `random` est passé en paramètre pour pouvoir tester avec un hasard contrôlé.

/** Inverse chaque pas avec une probabilité `amount`. Une piste vide reste vide. */
export function mutatePattern(pattern: string, amount: number, random: () => number = Math.random): string {
  if (!pattern.includes('x')) return pattern;
  return [...pattern].map((cell) => (random() < amount ? (cell === 'x' ? '.' : 'x') : cell)).join('');
}

/** Change 3 notes de la mélodie au hasard (ajoute, retire ou décale d'un degré). */
export function mutateMelody(lead: string, random: () => number = Math.random): string {
  if (!/[1-9]/.test(lead)) return lead;
  const cells = [...lead];
  for (let i = 0; i < 3; i++) {
    const index = Math.floor(random() * 16);
    const cell = cells[index];
    if (cell === '.') {
      cells[index] = String(1 + Math.floor(random() * 8));
    } else if (random() < 0.3) {
      cells[index] = '.';
    } else {
      const moved = Number(cell) + (random() < 0.5 ? -1 : 1);
      cells[index] = String(Math.min(9, Math.max(1, moved)));
    }
  }
  return cells.join('');
}

const EVOLVING_TRACKS: { track: PatternTrack; amount: number }[] = [
  { track: 'hihat', amount: 0.12 },
  { track: 'perc', amount: 0.1 },
  { track: 'snare', amount: 0.04 },
  { track: 'chord', amount: 0.08 },
];

/** Une petite évolution : une seule piste change, pour que la boucle reste reconnaissable. */
export function evolve(recipe: Recipe, random: () => number = Math.random): Recipe {
  const choice = Math.floor(random() * (EVOLVING_TRACKS.length + 1));
  if (choice === EVOLVING_TRACKS.length) {
    return { ...recipe, lead: mutateMelody(recipe.lead, random) };
  }
  const { track, amount } = EVOLVING_TRACKS[choice];
  return { ...recipe, [track]: mutatePattern(recipe[track], amount, random) };
}
