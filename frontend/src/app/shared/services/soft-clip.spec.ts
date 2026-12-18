import { describe, expect, it } from 'vitest';
import { softClip, softClipCurve } from './soft-clip';

describe('softClip', () => {
  it('laisse le son intact sous le coude', () => {
    for (const x of [-0.8, -0.3, 0, 0.5, 0.8]) expect(softClip(x)).toBe(x);
  });

  it('ne dépasse jamais 1, même pour un pic énorme', () => {
    for (const x of [0.9, 1, 1.4, 2]) {
      expect(softClip(x)).toBeLessThan(1);
      expect(softClip(-x)).toBeGreaterThan(-1);
    }
    expect(softClip(10)).toBeLessThanOrEqual(1);
  });

  it('reste croissant et symétrique', () => {
    expect(softClip(1.4)).toBeGreaterThan(softClip(1));
    expect(softClip(-1.4)).toBeCloseTo(-softClip(1.4));
  });

  it('la courbe du WaveShaper couvre les pics jusqu à 2', () => {
    expect(softClipCurve(0.35)).toBeCloseTo(0.7); // 0,7 réel : intact
    expect(softClipCurve(0.7)).toBeLessThan(1); // 1,4 réel : arrondi sous 1
  });
});
