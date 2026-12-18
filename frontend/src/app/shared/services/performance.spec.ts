import { BUILD_STEPS, buildPhase, buildStep, playedIndex, startRoll } from './performance';

describe('performance', () => {
  it('cale le loop roll sur la grille', () => {
    expect(startRoll(6, 4)).toEqual({ start: 4, length: 4 });
    expect(startRoll(6, 1)).toEqual({ start: 6, length: 1 });
  });

  it('répète les mêmes pas pendant le roll, puis reprend au bon endroit', () => {
    const roll = startRoll(6, 4);
    expect([6, 7, 8, 9, 10].map((i) => playedIndex(i, roll))).toEqual([6, 7, 4, 5, 6]);
    expect(playedIndex(11)).toBe(11); // roll relâché : on n'a pas pris de retard
  });

  it('fait accélérer la caisse claire pendant la montée', () => {
    const hits = (bar: number) =>
      Array.from({ length: 16 }, (_, i) => buildStep(bar * 16 + i)).filter((s) => s.snare !== null).length;
    expect([0, 1, 2, 3].map(hits)).toEqual([4, 8, 16, 16]);
  });

  it('monte en volume et coupe kick et basse sur la dernière mesure', () => {
    expect(buildStep(0).snare!).toBeLessThan(buildStep(60).snare!);
    expect(buildStep(47).tension).toBe(false);
    expect(buildStep(48).tension).toBe(true);
  });

  it('montée normale (touche B) : drop automatique après 4 mesures', () => {
    expect(buildPhase(-3, false, false)).toBe('wait');
    expect(buildPhase(0, false, false)).toBe('rise');
    expect(buildPhase(BUILD_STEPS - 1, false, false)).toBe('rise');
    expect(buildPhase(BUILD_STEPS, false, false)).toBe('drop');
  });

  it('montée tenue (signe 🤙) : pas de drop tant qu on tient, drop dès qu on lâche', () => {
    expect(buildPhase(BUILD_STEPS * 3, true, false)).toBe('rise'); // tenue bien au-delà des 4 mesures
    expect(buildPhase(10, true, true)).toBe('drop'); // relâchée tôt : drop tout de suite
    expect(buildPhase(BUILD_STEPS + 5, true, true)).toBe('drop');
  });
});
