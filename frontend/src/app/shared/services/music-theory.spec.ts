import { chordFrequencies, degreeToMidi, midiToFrequency } from './music-theory';

describe('music-theory', () => {
  it('le la 440 Hz est la note MIDI 69', () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBe(880); // une octave au-dessus = fréquence doublée
  });

  it('convertit un degré de gamme en note MIDI', () => {
    expect(degreeToMidi('C', 'major', 1, 4)).toBe(60); // do central
    expect(degreeToMidi('C', 'major', 3, 4)).toBe(64); // mi
    expect(degreeToMidi('C', 'minor', 3, 4)).toBe(63); // mi bémol en mineur
    expect(degreeToMidi('D', 'minor', 1, 4)).toBe(62); // ré
  });

  it('passe à l’octave supérieure après le 7e degré', () => {
    expect(degreeToMidi('C', 'major', 8, 4)).toBe(72);
  });

  it('gère les gammes de 5 notes (pentatoniques)', () => {
    expect(degreeToMidi('A', 'pentatonicMinor', 2, 3)).toBe(60); // la → do
    expect(degreeToMidi('A', 'pentatonicMinor', 6, 3)).toBe(69); // 6e degré = la à l'octave
  });

  it('construit un accord de 4 notes', () => {
    const chord = chordFrequencies('C', 'major', 1, 4); // do - mi - sol - si
    expect(chord.map((f) => Math.round(f))).toEqual([262, 330, 392, 494]);
  });
});
