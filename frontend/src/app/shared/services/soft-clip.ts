/**
 * Écrêtage doux de la sortie. Windows et Android coupent net tout ce qui dépasse 1,
 * ce qui s'entend comme un grésillement (le Mac baisse le volume avant de couper,
 * d'où un son propre seulement sur Mac). Ici, le son reste intact jusqu'au coude,
 * puis s'arrondit en douceur sans jamais atteindre 1.
 */
export function softClip(x: number, knee = 0.8): number {
  const a = Math.abs(x);
  if (a <= knee) return x;
  return Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
}

/**
 * Courbe pour un Tone.WaveShaper précédé d'un gain de 0,5 : l'entrée du WaveShaper
 * (de -1 à 1) représente un signal réel de -2 à 2, donc les pics jusqu'à 2 sont arrondis.
 */
export const SOFT_CLIP_HEADROOM = 2;
export function softClipCurve(x: number): number {
  return softClip(x * SOFT_CLIP_HEADROOM);
}
