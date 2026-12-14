/**
 * Convertit des échantillons audio (-1 à 1) en octets (0 à 255, 128 = silence) :
 * c'est le format qu'attend butterchurn (celui de AnalyserNode.getByteTimeDomainData).
 * `target` est réutilisé à chaque image pour ne pas créer de tableau 60 fois par seconde.
 */
export function toByteSamples(samples: Float32Array, target: Uint8Array): Uint8Array {
  for (let i = 0; i < target.length; i++) {
    const value = samples[i] ?? 0;
    target[i] = Math.max(0, Math.min(255, Math.round(value * 128 + 128)));
  }
  return target;
}

/** Moyenne des canaux gauche et droit (déjà en octets), pour le signal mono. */
export function mixBytes(left: Uint8Array, right: Uint8Array, target: Uint8Array): Uint8Array {
  for (let i = 0; i < target.length; i++) target[i] = (left[i] + right[i]) >> 1;
  return target;
}
