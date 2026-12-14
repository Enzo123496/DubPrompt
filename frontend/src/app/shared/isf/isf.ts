// ISF (Interactive Shader Format, https://isf.video) : un shader GLSL précédé d'un en-tête
// JSON qui décrit ses réglages (INPUTS) et ses passes de rendu (PASSES).
// Ce fichier lit cet en-tête et fabrique le shader WebGL complet. Fonctions pures, testables.

export type IsfInputType = 'float' | 'bool' | 'long' | 'color' | 'point2D' | 'image' | 'audio' | 'audioFFT' | 'event';

export interface IsfInput {
  NAME: string;
  TYPE: IsfInputType;
  LABEL?: string;
  DEFAULT?: number | boolean | number[];
  MIN?: number | number[];
  MAX?: number | number[];
  VALUES?: number[];
  LABELS?: string[];
}

export interface IsfPass {
  /** Nom du buffer où la passe dessine. Sans TARGET : c'est la sortie du shader. */
  TARGET?: string;
  /** Le buffer garde son contenu d'une image à l'autre (effets de traînée). */
  PERSISTENT?: boolean;
  FLOAT?: boolean;
}

export interface IsfDefinition {
  id: string;
  name: string;
  description: string;
  credit: string;
  inputs: IsfInput[];
  passes: IsfPass[];
  /** Le code GLSL, sans l'en-tête JSON. */
  code: string;
  /** Le fichier complet, tel quel. */
  source: string;
  /** Un filtre transforme l'image reçue (entrée « inputImage ») ; un générateur crée la sienne. */
  isFilter: boolean;
}

/** Une valeur de réglage : nombre (float, long), booléen, ou tableau (color, point2D). */
export type IsfValue = number | boolean | number[];

const SAMPLER_TYPES: IsfInputType[] = ['image', 'audio', 'audioFFT'];
const UNIFORM_TYPES: Record<string, string> = {
  float: 'float',
  bool: 'bool',
  event: 'bool',
  long: 'int',
  color: 'vec4',
  point2D: 'vec2',
};

/** Lit un fichier ISF. Lève une erreur claire si l'en-tête est absent ou invalide. */
export function parseIsf(source: string, id: string, fallbackName: string): IsfDefinition {
  const header = /^\s*\/\*([\s\S]*?)\*\//.exec(source);
  if (!header) throw new Error('En-tête ISF introuvable : le fichier doit commencer par /*{ … }*/');

  let json: Record<string, unknown>;
  try {
    json = JSON.parse(header[1]);
  } catch {
    throw new Error("L'en-tête ISF n'est pas du JSON valide");
  }

  const inputs = Array.isArray(json['INPUTS']) ? (json['INPUTS'] as IsfInput[]) : [];
  for (const input of inputs) {
    if (typeof input.NAME !== 'string' || !/^[A-Za-z_]\w*$/.test(input.NAME)) throw new Error('Une entrée ISF a un nom invalide');
  }
  const passes = Array.isArray(json['PASSES']) && json['PASSES'].length ? (json['PASSES'] as IsfPass[]) : [{}];

  return {
    id,
    name: typeof json['NAME'] === 'string' ? json['NAME'] : fallbackName,
    description: typeof json['DESCRIPTION'] === 'string' ? json['DESCRIPTION'] : '',
    credit: typeof json['CREDIT'] === 'string' ? json['CREDIT'] : '',
    inputs,
    passes,
    code: source.slice(header[0].length),
    source,
    isFilter: inputs.some((input) => input.NAME === 'inputImage' && input.TYPE === 'image'),
  };
}

/** Valeur de départ d'un réglage : DEFAULT si présent, sinon une valeur neutre. */
export function defaultValue(input: IsfInput): IsfValue | undefined {
  if (input.DEFAULT !== undefined) return input.DEFAULT;
  switch (input.TYPE) {
    case 'float':
      return typeof input.MIN === 'number' && typeof input.MAX === 'number' ? (input.MIN + input.MAX) / 2 : 0.5;
    case 'long':
      return input.VALUES?.[0] ?? 0;
    case 'bool':
    case 'event':
      return false;
    case 'color':
      return [1, 1, 1, 1];
    case 'point2D':
      return [0.5, 0.5];
    default:
      return undefined;
  }
}

/** Les noms de textures lisibles par le shader : entrées image/audio et buffers des passes. */
export function samplerNames(definition: IsfDefinition): string[] {
  const inputs = definition.inputs.filter((input) => SAMPLER_TYPES.includes(input.TYPE)).map((input) => input.NAME);
  const targets = definition.passes.map((pass) => pass.TARGET).filter((name): name is string => !!name);
  return [...new Set([...inputs, ...targets])];
}

export const VERTEX_SHADER = `
attribute vec2 position;
varying vec2 isf_FragNormCoord;
void main() {
  isf_FragNormCoord = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

/**
 * Fabrique le fragment shader WebGL (GLSL ES 1.00, accepté par WebGL 2) :
 * variables globales ISF + déclaration des réglages + code du fichier,
 * dont les fonctions ISF (IMG_PIXEL…) sont traduites en GLSL standard.
 */
export function buildFragmentShader(definition: IsfDefinition): string {
  const samplers = samplerNames(definition);
  const uniforms = definition.inputs
    .filter((input) => UNIFORM_TYPES[input.TYPE])
    .map((input) => `uniform ${UNIFORM_TYPES[input.TYPE]} ${input.NAME};`);
  const textures = samplers.flatMap((name) => [
    `uniform sampler2D ${name};`,
    `uniform vec2 _${name}_imgSize;`,
    `vec4 isf_pixel_${name}(vec2 p) { return texture2D(${name}, p / _${name}_imgSize); }`,
  ]);

  return [
    'precision highp float;',
    'precision highp int;',
    'uniform float TIME;',
    'uniform float TIMEDELTA;',
    'uniform vec2 RENDERSIZE;',
    'uniform int PASSINDEX;',
    'uniform int FRAMEINDEX;',
    'uniform vec4 DATE;',
    'varying vec2 isf_FragNormCoord;',
    '#define vv_FragNormCoord isf_FragNormCoord',
    ...uniforms,
    ...textures,
    translateIsfFunctions(definition.code),
  ].join('\n');
}

/** IMG_PIXEL(img, coord) & co. → appels texture2D, image par image. */
export function translateIsfFunctions(code: string): string {
  return code
    .replace(/(?:IMG_THIS_NORM_PIXEL|IMG_THIS_PIXEL)\s*\(\s*(\w+)\s*\)/g, 'texture2D($1, isf_FragNormCoord)')
    .replace(/IMG_NORM_PIXEL\s*\(\s*(\w+)\s*,/g, 'texture2D($1,')
    .replace(/IMG_PIXEL\s*\(\s*(\w+)\s*,/g, 'isf_pixel_$1(')
    .replace(/IMG_SIZE\s*\(\s*(\w+)\s*\)/g, '_$1_imgSize');
}
