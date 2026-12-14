import { isStylish, PresetLike } from './preset-style';

const calm: PresetLike = { baseVals: { warp: 0.01, zoom: 1, rot: 0, echo_alpha: 0 } };
const tweak = (changes: Record<string, number>): PresetLike => ({ baseVals: { ...calm.baseVals, ...changes } });

describe('preset-style', () => {
  it('garde un preset calme et court', () => {
    expect(isStylish('Rovastar - Hyperspace', calm)).toBe(true);
  });

  it('écarte les couleurs inversées, la déformation, le zoom et la rotation forts', () => {
    expect(isStylish('x', tweak({ invert: 1 }))).toBe(false);
    expect(isStylish('x', tweak({ warp: 2 }))).toBe(false);
    expect(isStylish('x', tweak({ zoom: 1.2 }))).toBe(false);
    expect(isStylish('x', tweak({ rot: 0.3 }))).toBe(false);
  });

  it("n'écarte le miroir que sans shader de composition (sinon butterchurn l'ignore)", () => {
    const mirror = tweak({ echo_alpha: 0.5, echo_orient: 3 });
    expect(isStylish('x', mirror)).toBe(false);
    expect(isStylish('x', { ...mirror, comp: 'ret = texture(sampler_main, uv).xyz;' })).toBe(true);
  });

  it('écarte les arcs-en-ciel et les couleurs qui varient sans arrêt', () => {
    expect(isStylish('x', { ...calm, comp: 'ret = hue_shader * 2;' })).toBe(false);
    const blinking = 'wave_r = sin(time); wave_g = cos(time); wave_b = bass; ob_r = treb;';
    expect(isStylish('x', { ...calm, frame_eqs_str: blinking })).toBe(false);
  });

  it('écarte les presets trop chargés, avec plus de marge pour un motif sobre', () => {
    const long = { ...calm, comp: 'x'.repeat(5000) };
    expect(isStylish('Geiss - untitled', long)).toBe(false);
    expect(isStylish('martin - ice flames', long)).toBe(true);
  });

  it('écarte les thèmes « trip » dans le nom', () => {
    expect(isStylish('Martin - acid wiring', calm)).toBe(false);
  });
});
