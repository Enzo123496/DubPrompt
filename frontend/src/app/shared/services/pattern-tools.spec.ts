import { DEFAULT_RECIPE } from '../models/recipe.model';
import { evolve, mutateMelody, mutatePattern } from './pattern-tools';

/** Hasard « truqué » : renvoie les valeurs données, dans l'ordre, en boucle. */
function fakeRandom(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

describe('pattern-tools', () => {
  it('mutatePattern inverse les pas tirés sous le seuil', () => {
    // Pas pairs : tirage 0 < 0,5 → inversé. Pas impairs : 0,9 ≥ 0,5 → inchangé.
    expect(mutatePattern('xx..xx..xx..xx..', 0.5, fakeRandom(0, 0.9))).toBe('.xx..xx..xx..xx.');
  });

  it('mutatePattern ne touche pas une piste vide', () => {
    expect(mutatePattern('................', 1)).toBe('................');
  });

  it('mutateMelody garde 16 pas et des degrés valides', () => {
    for (let i = 0; i < 50; i++) {
      expect(mutateMelody('1...3...5...8...')).toMatch(/^[1-9.]{16}$/);
    }
  });

  it('evolve ne change qu’une seule piste', () => {
    const evolved = evolve(DEFAULT_RECIPE, fakeRandom(0, 0)); // choix 0 = charley, tout inversé
    expect(evolved.hihat).not.toBe(DEFAULT_RECIPE.hihat);
    expect(evolved.kick).toBe(DEFAULT_RECIPE.kick);
    expect(evolved.lead).toBe(DEFAULT_RECIPE.lead);
  });
});
