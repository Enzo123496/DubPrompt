import { TapTempo } from './tap-tempo';

describe('TapTempo', () => {
  it('attend deux tapes avant de donner un tempo', () => {
    const tapper = new TapTempo();
    expect(tapper.tap(0)).toBeNull();
    expect(tapper.tap(500)).toBe(120);
  });

  it('fait la moyenne des intervalles', () => {
    const tapper = new TapTempo();
    [0, 480, 1020].forEach((t) => tapper.tap(t));
    expect(tapper.tap(1500)).toBe(120); // tapes irrégulières, mais 500 ms en moyenne
  });

  it('recommence après une pause de plus de 2 secondes', () => {
    const tapper = new TapTempo();
    tapper.tap(0);
    tapper.tap(1000);
    expect(tapper.tap(5000)).toBeNull();
    expect(tapper.tap(5400)).toBe(150);
  });

  it('reste entre le tempo minimum et maximum', () => {
    const tapper = new TapTempo();
    tapper.tap(0);
    expect(tapper.tap(100)).toBe(180);
    tapper.tap(10000);
    expect(tapper.tap(11900)).toBe(60);
  });
});
