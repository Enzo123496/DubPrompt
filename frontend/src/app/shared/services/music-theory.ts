import { Scale } from '../models/recipe.model';

// Un peu de solfège sous forme de fonctions pures (faciles à tester).
// MIDI numérote les notes : 60 = do central (C4), +1 = un demi-ton, +12 = une octave.

export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * Écart en demi-tons entre la tonique et chaque degré de la gamme.
 * Les gammes pentatoniques ont 5 notes, la gamme blues 6, les autres 7.
 */
export const SCALE_INTERVALS: Record<Scale, number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  pentatonicMinor: [0, 3, 5, 7, 10],
  pentatonicMajor: [0, 2, 4, 7, 9],
  blues: [0, 3, 5, 6, 7, 10],
};

/**
 * Degré de la gamme → numéro MIDI.
 * Un degré qui dépasse la taille de la gamme continue à l'octave supérieure
 * (en gamme à 7 notes, le degré 8 = le degré 1 une octave plus haut).
 */
export function degreeToMidi(key: string, scale: Scale, degree: number, octave: number): number {
  const intervals = SCALE_INTERVALS[scale];
  const index = degree - 1;
  const interval = intervals[index % intervals.length];
  const octaveShift = Math.floor(index / intervals.length);
  return 12 * (octave + 1) + KEYS.indexOf(key) + interval + 12 * octaveShift;
}

/** Numéro MIDI → fréquence en hertz (le la 440 Hz est la note MIDI 69). */
export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function degreeFrequency(key: string, scale: Scale, degree: number, octave: number): number {
  return midiToFrequency(degreeToMidi(key, scale, degree, octave));
}

/** Accord à 4 sons (septième) : on empile une note sur deux de la gamme. */
export function chordFrequencies(key: string, scale: Scale, degree: number, octave: number): number[] {
  return [0, 2, 4, 6].map((offset) => degreeFrequency(key, scale, degree + offset, octave));
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function romanNumeral(degree: number): string {
  return ROMAN[degree - 1] ?? '?';
}
