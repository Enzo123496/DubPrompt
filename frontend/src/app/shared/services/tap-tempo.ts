/**
 * Tap tempo : on tape en rythme, le tempo est la moyenne des intervalles entre les tapes.
 * Une pause de plus de 2 secondes recommence la mesure.
 */
export class TapTempo {
  private taps: number[] = [];

  constructor(
    private readonly min = 60,
    private readonly max = 180,
  ) {}

  /** Enregistre une tape à l'instant `now` (en ms). Renvoie le tempo dès la 2e tape, sinon null. */
  tap(now: number): number | null {
    const last = this.taps.at(-1);
    if (last === undefined || now - last > 2000) this.taps = [];
    this.taps = [...this.taps, now].slice(-6); // les 6 dernières tapes suffisent

    if (this.taps.length < 2) return null;
    const average = (this.taps.at(-1)! - this.taps[0]) / (this.taps.length - 1);
    return Math.min(this.max, Math.max(this.min, Math.round(60000 / average)));
  }
}
