import { buildFragmentShader, defaultValue, parseIsf, samplerNames, translateIsfFunctions } from './isf';

const FILTER = `/*{
  "DESCRIPTION": "Inverse les couleurs",
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "amount", "TYPE": "float", "DEFAULT": 0.5, "MIN": 0, "MAX": 1 },
    { "NAME": "mode", "TYPE": "long", "VALUES": [0, 1], "LABELS": ["A", "B"] }
  ],
  "PASSES": [{ "TARGET": "buffer", "PERSISTENT": true }, {}]
}*/
void main() { gl_FragColor = IMG_THIS_PIXEL(inputImage); }`;

describe('isf', () => {
  it("lit l'en-tête : entrées, passes, filtre ou générateur", () => {
    const definition = parseIsf(FILTER, 'test', 'Inversion');
    expect(definition.name).toBe('Inversion');
    expect(definition.description).toBe('Inverse les couleurs');
    expect(definition.inputs.map((input) => input.NAME)).toEqual(['inputImage', 'amount', 'mode']);
    expect(definition.passes).toEqual([{ TARGET: 'buffer', PERSISTENT: true }, {}]);
    expect(definition.isFilter).toBe(true);
    expect(definition.code.trim().startsWith('void main()')).toBe(true);
  });

  it('refuse un fichier sans en-tête ou au JSON cassé', () => {
    expect(() => parseIsf('void main() {}', 'x', 'x')).toThrow(/En-tête ISF introuvable/);
    expect(() => parseIsf('/*{ "INPUTS": [ }*/ void main() {}', 'x', 'x')).toThrow(/JSON/);
  });

  it('donne une valeur de départ à chaque réglage', () => {
    const definition = parseIsf(FILTER, 'test', 'x');
    expect(defaultValue(definition.inputs[1])).toBe(0.5);
    expect(defaultValue(definition.inputs[2])).toBe(0);
    expect(defaultValue({ NAME: 'c', TYPE: 'color' })).toEqual([1, 1, 1, 1]);
  });

  it('traduit les fonctions ISF en GLSL', () => {
    expect(translateIsfFunctions('IMG_THIS_PIXEL(inputImage)')).toBe('texture2D(inputImage, isf_FragNormCoord)');
    expect(translateIsfFunctions('IMG_NORM_PIXEL(inputImage, uv)')).toBe('texture2D(inputImage, uv)');
    expect(translateIsfFunctions('IMG_PIXEL(buffer, gl_FragCoord.xy)')).toBe('isf_pixel_buffer( gl_FragCoord.xy)');
    expect(translateIsfFunctions('IMG_SIZE(inputImage)')).toBe('_inputImage_imgSize');
  });

  it('déclare les réglages et les textures (entrées et buffers des passes)', () => {
    const definition = parseIsf(FILTER, 'test', 'x');
    expect(samplerNames(definition)).toEqual(['inputImage', 'buffer']);
    const shader = buildFragmentShader(definition);
    expect(shader).toContain('uniform float amount;');
    expect(shader).toContain('uniform int mode;');
    expect(shader).toContain('uniform sampler2D buffer;');
    expect(shader).toContain('uniform vec2 _inputImage_imgSize;');
    expect(shader).not.toContain('IMG_');
  });
});
