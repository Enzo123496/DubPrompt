import { mixBytes, toByteSamples } from './sample-bytes';

describe('sample-bytes', () => {
  it('convertit -1 / 0 / 1 en 0 / 128 / 255, en écrêtant ce qui dépasse', () => {
    const bytes = toByteSamples(new Float32Array([-1, 0, 1, 2, -3]), new Uint8Array(5));
    expect([...bytes]).toEqual([0, 128, 255, 255, 0]);
  });

  it('complète par du silence si les échantillons manquent', () => {
    expect([...toByteSamples(new Float32Array([0.5]), new Uint8Array(3))]).toEqual([192, 128, 128]);
  });

  it('mélange gauche et droite en mono', () => {
    const mono = mixBytes(new Uint8Array([0, 200]), new Uint8Array([255, 100]), new Uint8Array(2));
    expect([...mono]).toEqual([127, 150]);
  });
});
