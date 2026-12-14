/**
 * Tri des presets MilkDrop : on ne garde que des visuels simples et sobres
 * (cercles, lignes, ondes, étoiles, tunnels, feu, glace…) avec des couleurs calmes,
 * et on écarte tout ce qui est psychédélique.
 *
 * On ne peut pas « regarder » un preset, mais ses paramètres disent beaucoup :
 * - solarize, invert, brighten, red_blue : couleurs inversées ou flashs ;
 * - echo_alpha + echo_orient : l'image recopiée en miroir sur elle-même (kaléidoscope).
 *   Seulement sans shader de composition : quand il y en a un, butterchurn ignore ce réglage ;
 * - warp : déformation « liquide » de toute l'image ;
 * - zoom et rot forts : l'image fonce ou tourne en permanence (le tournis) ;
 * - shader de composition qui fait tourner les teintes (« hue », « rainbow ») : arc-en-ciel ;
 * - équations qui font varier les couleurs avec le temps ou le son : couleurs qui clignotent ;
 * - longueur totale du code (shaders + équations) : un preset court dessine des motifs simples.
 *   Les presets dont le nom annonce un motif sobre (feu, glace, étoiles, lignes…) ont droit
 *   à un peu plus de code ;
 * - le nom : thèmes « trip », organiques ou criards, et mashups.
 */

/** Ce qu'on lit d'un preset butterchurn. */
export interface PresetLike {
  baseVals: Record<string, number | undefined>;
  warp?: string;
  comp?: string;
  frame_eqs_str?: string;
  pixel_eqs_str?: string;
  shapes?: { frame_eqs_str?: string }[];
  waves?: { frame_eqs_str?: string; point_eqs_str?: string }[];
}

/** Thèmes « trip », organiques ou criards, repérés dans le nom. */
const TRIPPY_NAME =
  /trip|acid|lsd|drug|shroom|psych|mucus|sperm|vomit|melt|insan|madness|chaos|stoned|epilep|pharma|jelly|smashing|pox|liquid|goo|slime|blob|hallucin|fever|toxic|alien|worm|organic|flesh|bleed|mash|saturation|soma|rainbo|disco|colorful|kali|brain|skin|reaction diffusion|ooz|seething|contortion|distort|disorient|feedback|fractal|mutant|bubonic|clot|unholy|asylum|inhuman|peakin|executed|kaleid|caleid|nightmare|schizo|cancer|explosive minds|fingerbang/i;

/** Motifs sobres annoncés par le nom. */
const SIMPLE_THEME =
  /fire|flame|ice\b|frost|crystal|glow|star|circle|ring|line|wave|tunnel|sphere|spark|laser|sun|moon|light|snow|neon|ember|cold|blue|spiral|space/i;

/** Affectation d'une couleur (wave_r, ob_g, b2…) qui dépend du temps ou du son. */
const ANIMATED_COLOR = /\b(?:wave_|ob_|ib_|mv_)?[rgb]2?\s*=[^;]*(?:time|bass|treb|mid|rand)/gi;

/** Longueur maximale du code d'un preset (en caractères), et avec un nom au motif sobre. */
const MAX_CODE = 3500;
const MAX_CODE_SIMPLE_THEME = 9000;

export function isStylish(name: string, preset: PresetLike): boolean {
  if (TRIPPY_NAME.test(name)) return false;

  const value = (key: string, fallback = 0) => preset.baseVals[key] ?? fallback;
  const comp = preset.comp ?? '';
  if (value('solarize') > 0 || value('invert') > 0 || value('brighten') > 0 || value('red_blue') > 0) return false;
  if (!comp && value('echo_alpha') > 0.3 && value('echo_orient') > 0) return false;
  if (value('warp', 1) > 0.6) return false;
  if (Math.abs(value('zoom', 1) - 1) > 0.06 || Math.abs(value('rot')) > 0.05) return false;
  if (/hue|rainbow/i.test(comp)) return false;

  const equations = [
    preset.frame_eqs_str,
    preset.pixel_eqs_str,
    ...(preset.shapes ?? []).map((shape) => shape.frame_eqs_str),
    ...(preset.waves ?? []).flatMap((wave) => [wave.frame_eqs_str, wave.point_eqs_str]),
  ].join(';');
  if ((equations.match(ANIMATED_COLOR) ?? []).length > 3) return false;

  const code = (preset.warp ?? '').length + comp.length + equations.length;
  return code <= (SIMPLE_THEME.test(name) ? MAX_CODE_SIMPLE_THEME : MAX_CODE);
}
