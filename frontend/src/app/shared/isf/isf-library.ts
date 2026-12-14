// Bibliothèque de shaders ISF écrits pour DubPrompt. Ce sont de vrais fichiers ISF :
// ils fonctionnent aussi dans les logiciels VJ compatibles (VDMX, Resolume, Millumin…).
// Les entrées « audio » (forme d'onde) et « audioFFT » (spectre) reçoivent le son du moteur.

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p *= 2.0;
    amplitude *= 0.5;
  }
  return value;
}`;

export const ISF_LIBRARY: Record<string, string> = {
  // -------------------------------------------------------------------------
  // Générateurs : ils créent leur propre image (à poser sur MilkDrop ou sur du noir)
  // -------------------------------------------------------------------------
  waves: `/*{
  "NAME": "Ondes",
  "DESCRIPTION": "Des lignes lumineuses qui ondulent avec la forme d'onde de la musique.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Générateur"],
  "INPUTS": [
    { "NAME": "waveImage", "TYPE": "audio" },
    { "NAME": "lineColor", "LABEL": "Couleur", "TYPE": "color", "DEFAULT": [0.18, 0.89, 0.9, 1.0] },
    { "NAME": "lines", "LABEL": "Lignes", "TYPE": "float", "DEFAULT": 3.0, "MIN": 1.0, "MAX": 8.0 },
    { "NAME": "amplitude", "LABEL": "Amplitude", "TYPE": "float", "DEFAULT": 0.25, "MIN": 0.0, "MAX": 0.5 },
    { "NAME": "thickness", "LABEL": "Épaisseur", "TYPE": "float", "DEFAULT": 0.004, "MIN": 0.001, "MAX": 0.02 },
    { "NAME": "spread", "LABEL": "Écart", "TYPE": "float", "DEFAULT": 0.12, "MIN": 0.0, "MAX": 0.3 }
  ]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  float light = 0.0;
  for (int i = 0; i < 8; i++) {
    if (float(i) >= lines) break;
    float offset = (float(i) - (lines - 1.0) * 0.5) * spread;
    float level = IMG_NORM_PIXEL(waveImage, vec2(fract(uv.x + float(i) * 0.13), 0.5)).r - 0.5;
    float y = 0.5 + offset + level * amplitude * 2.0;
    float dist = abs(uv.y - y);
    light += thickness / (dist + thickness * 0.5) * (1.0 - float(i) * 0.06);
  }
  light = clamp(light * 0.5, 0.0, 1.5);
  gl_FragColor = vec4(lineColor.rgb * light, clamp(light, 0.0, 1.0));
}`,

  rings: `/*{
  "NAME": "Cercles",
  "DESCRIPTION": "Des anneaux qui partent du centre et s'épaississent sur les basses.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Générateur"],
  "INPUTS": [
    { "NAME": "fftImage", "TYPE": "audioFFT" },
    { "NAME": "ringColor", "LABEL": "Couleur", "TYPE": "color", "DEFAULT": [1.0, 0.18, 0.53, 1.0] },
    { "NAME": "count", "LABEL": "Anneaux", "TYPE": "float", "DEFAULT": 6.0, "MIN": 2.0, "MAX": 14.0 },
    { "NAME": "speed", "LABEL": "Vitesse", "TYPE": "float", "DEFAULT": 0.3, "MIN": 0.0, "MAX": 2.0 },
    { "NAME": "thickness", "LABEL": "Épaisseur", "TYPE": "float", "DEFAULT": 0.004, "MIN": 0.001, "MAX": 0.02 }
  ]
}*/
void main() {
  vec2 p = (isf_FragNormCoord - 0.5) * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  float radius = length(p);
  float bass = IMG_NORM_PIXEL(fftImage, vec2(0.02, 0.5)).r;
  float width = thickness * (1.0 + bass * 3.0);
  float dist = abs(fract(radius * count - TIME * speed + 0.5) - 0.5) / count;
  float light = width / (dist + width * 0.5) * 0.4;
  light *= smoothstep(0.9, 0.05, radius);
  gl_FragColor = vec4(ringColor.rgb * light, clamp(light, 0.0, 1.0));
}`,

  fire: `/*{
  "NAME": "Feu",
  "DESCRIPTION": "Des flammes qui montent du bas de l'écran et grandissent avec les basses.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Générateur"],
  "INPUTS": [
    { "NAME": "fftImage", "TYPE": "audioFFT" },
    { "NAME": "flameHeight", "LABEL": "Hauteur", "TYPE": "float", "DEFAULT": 0.55, "MIN": 0.2, "MAX": 1.0 },
    { "NAME": "speed", "LABEL": "Vitesse", "TYPE": "float", "DEFAULT": 1.0, "MIN": 0.0, "MAX": 3.0 },
    { "NAME": "bassReact", "LABEL": "Réaction aux basses", "TYPE": "float", "DEFAULT": 0.6, "MIN": 0.0, "MAX": 1.5 }
  ]
}*/
${NOISE}
void main() {
  vec2 uv = isf_FragNormCoord;
  float bass = IMG_NORM_PIXEL(fftImage, vec2(0.02, 0.5)).r;
  vec2 q = vec2(uv.x * 3.0 * RENDERSIZE.x / RENDERSIZE.y, uv.y * 2.0 - TIME * speed);
  float n = fbm(q + fbm(q));
  float height = flameHeight * (0.8 + bass * bassReact);
  float flame = clamp((height - uv.y) / height + n - 0.55, 0.0, 1.0);
  flame = pow(flame, 1.5);
  vec3 color = mix(vec3(0.6, 0.05, 0.0), vec3(1.0, 0.55, 0.05), smoothstep(0.2, 0.6, flame));
  color = mix(color, vec3(1.0, 0.95, 0.7), smoothstep(0.75, 1.0, flame));
  gl_FragColor = vec4(color * flame, flame);
}`,

  ice: `/*{
  "NAME": "Glace",
  "DESCRIPTION": "Des cristaux de glace dont les arêtes brillent avec les aigus.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Générateur"],
  "INPUTS": [
    { "NAME": "fftImage", "TYPE": "audioFFT" },
    { "NAME": "tint", "LABEL": "Couleur", "TYPE": "color", "DEFAULT": [0.55, 0.85, 1.0, 1.0] },
    { "NAME": "cells", "LABEL": "Taille des cristaux", "TYPE": "float", "DEFAULT": 6.0, "MIN": 2.0, "MAX": 16.0 },
    { "NAME": "drift", "LABEL": "Mouvement", "TYPE": "float", "DEFAULT": 0.3, "MIN": 0.0, "MAX": 1.5 }
  ]
}*/
vec2 hash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}
void main() {
  vec2 uv = isf_FragNormCoord * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0) * cells;
  vec2 cell = floor(uv);
  vec2 local = fract(uv);
  float nearest = 8.0;
  float second = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 point = 0.5 + 0.4 * sin(TIME * drift + 6.2831 * hash2(cell + offset));
      float dist = length(offset + point - local);
      if (dist < nearest) {
        second = nearest;
        nearest = dist;
      } else if (dist < second) {
        second = dist;
      }
    }
  }
  float treble = IMG_NORM_PIXEL(fftImage, vec2(0.5, 0.5)).r;
  float edge = 1.0 - smoothstep(0.0, 0.07, second - nearest);
  float shine = 0.12 + 0.3 * (1.0 - nearest);
  vec3 color = tint.rgb * (shine + edge * (0.6 + treble * 1.5));
  gl_FragColor = vec4(color, clamp(edge + shine * 0.6, 0.0, 1.0));
}`,

  lasers: `/*{
  "NAME": "Lasers",
  "DESCRIPTION": "Des faisceaux qui balayent la scène depuis le bas, plus forts sur les médiums.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Générateur"],
  "INPUTS": [
    { "NAME": "fftImage", "TYPE": "audioFFT" },
    { "NAME": "beamColor", "LABEL": "Couleur", "TYPE": "color", "DEFAULT": [0.2, 1.0, 0.4, 1.0] },
    { "NAME": "beams", "LABEL": "Faisceaux", "TYPE": "float", "DEFAULT": 5.0, "MIN": 1.0, "MAX": 12.0 },
    { "NAME": "speed", "LABEL": "Vitesse", "TYPE": "float", "DEFAULT": 0.4, "MIN": 0.0, "MAX": 2.0 }
  ]
}*/
void main() {
  vec2 p = isf_FragNormCoord - vec2(0.5, 0.0);
  p.x *= RENDERSIZE.x / RENDERSIZE.y;
  float angle = atan(p.x, p.y);
  float mid = IMG_NORM_PIXEL(fftImage, vec2(0.15, 0.5)).r;
  float light = 0.0;
  for (int i = 0; i < 12; i++) {
    if (float(i) >= beams) break;
    float slot = float(i) / max(beams - 1.0, 1.0) - 0.5;
    float beamAngle = slot * 1.6 + sin(TIME * speed + float(i) * 1.7) * 0.35;
    light += 0.004 / (abs(angle - beamAngle) + 0.004);
  }
  light *= smoothstep(1.3, 0.0, length(p)) * (0.4 + mid);
  gl_FragColor = vec4(beamColor.rgb * light, clamp(light, 0.0, 1.0));
}`,

  // -------------------------------------------------------------------------
  // Filtres : ils transforment l'image qui arrive dans la chaîne (inputImage)
  // -------------------------------------------------------------------------
  bloom: `/*{
  "NAME": "Halo",
  "DESCRIPTION": "Fait rayonner les parties lumineuses de l'image (bloom).",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "threshold", "LABEL": "Seuil", "TYPE": "float", "DEFAULT": 0.55, "MIN": 0.0, "MAX": 1.0 },
    { "NAME": "radius", "LABEL": "Rayon", "TYPE": "float", "DEFAULT": 0.006, "MIN": 0.001, "MAX": 0.02 },
    { "NAME": "strength", "LABEL": "Force", "TYPE": "float", "DEFAULT": 2.5, "MIN": 0.0, "MAX": 6.0 }
  ]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  vec4 base = IMG_NORM_PIXEL(inputImage, uv);
  vec2 aspect = vec2(RENDERSIZE.y / RENDERSIZE.x, 1.0);
  vec3 glow = vec3(0.0);
  for (int x = -3; x <= 3; x++) {
    for (int y = -3; y <= 3; y++) {
      vec3 color = IMG_NORM_PIXEL(inputImage, uv + vec2(float(x), float(y)) * radius * aspect).rgb;
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      glow += color * smoothstep(threshold, 1.0, luma);
    }
  }
  gl_FragColor = vec4(base.rgb + glow / 49.0 * strength, 1.0);
}`,

  rgbSplit: `/*{
  "NAME": "Décalage RVB",
  "DESCRIPTION": "Sépare le rouge et le bleu, comme une vieille caméra. L'écart grandit sur les basses.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "fftImage", "TYPE": "audioFFT" },
    { "NAME": "amount", "LABEL": "Écart", "TYPE": "float", "DEFAULT": 0.004, "MIN": 0.0, "MAX": 0.03 },
    { "NAME": "bassReact", "LABEL": "Réaction aux basses", "TYPE": "float", "DEFAULT": 1.5, "MIN": 0.0, "MAX": 4.0 }
  ]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  float bass = IMG_NORM_PIXEL(fftImage, vec2(0.02, 0.5)).r;
  vec2 offset = vec2(amount * (1.0 + bass * bassReact), 0.0);
  float red = IMG_NORM_PIXEL(inputImage, uv + offset).r;
  float green = IMG_NORM_PIXEL(inputImage, uv).g;
  float blue = IMG_NORM_PIXEL(inputImage, uv - offset).b;
  gl_FragColor = vec4(red, green, blue, 1.0);
}`,

  trails: `/*{
  "NAME": "Traînées",
  "DESCRIPTION": "Chaque image laisse une trace qui s'efface doucement, avec un léger zoom.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "persistence", "LABEL": "Durée", "TYPE": "float", "DEFAULT": 0.88, "MIN": 0.0, "MAX": 0.98 },
    { "NAME": "zoom", "LABEL": "Zoom", "TYPE": "float", "DEFAULT": 1.006, "MIN": 0.98, "MAX": 1.03 }
  ],
  "PASSES": [
    { "TARGET": "trail", "PERSISTENT": true },
    {}
  ]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  if (PASSINDEX == 0) {
    vec4 previous = IMG_NORM_PIXEL(trail, (uv - 0.5) / zoom + 0.5) * persistence;
    gl_FragColor = max(previous, IMG_NORM_PIXEL(inputImage, uv));
  } else {
    gl_FragColor = IMG_NORM_PIXEL(trail, uv);
  }
}`,

  crt: `/*{
  "NAME": "Écran CRT",
  "DESCRIPTION": "Lignes de balayage et écran bombé, façon vieille télé.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "lineCount", "LABEL": "Lignes", "TYPE": "float", "DEFAULT": 280.0, "MIN": 80.0, "MAX": 800.0 },
    { "NAME": "darkness", "LABEL": "Noirceur des lignes", "TYPE": "float", "DEFAULT": 0.35, "MIN": 0.0, "MAX": 1.0 },
    { "NAME": "curvature", "LABEL": "Courbure", "TYPE": "float", "DEFAULT": 0.08, "MIN": 0.0, "MAX": 0.3 }
  ]
}*/
void main() {
  vec2 centered = isf_FragNormCoord - 0.5;
  vec2 uv = 0.5 + centered * (1.0 + curvature * dot(centered, centered));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec3 color = IMG_NORM_PIXEL(inputImage, uv).rgb;
  float scan = 0.5 + 0.5 * sin(uv.y * lineCount * 6.2831);
  color *= 1.0 - darkness * (1.0 - scan);
  color *= 1.0 - 0.6 * dot(centered, centered);
  gl_FragColor = vec4(color, 1.0);
}`,

  pixelate: `/*{
  "NAME": "Pixels",
  "DESCRIPTION": "Gros pixels, façon jeu vidéo rétro.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "pixelSize", "LABEL": "Taille", "TYPE": "float", "DEFAULT": 10.0, "MIN": 2.0, "MAX": 48.0 }
  ]
}*/
void main() {
  vec2 cell = pixelSize / RENDERSIZE;
  vec2 uv = (floor(isf_FragNormCoord / cell) + 0.5) * cell;
  gl_FragColor = vec4(IMG_NORM_PIXEL(inputImage, uv).rgb, 1.0);
}`,

  mirror: `/*{
  "NAME": "Miroir",
  "DESCRIPTION": "Reflète une moitié de l'image sur l'autre.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "mirrorMode", "LABEL": "Sens", "TYPE": "long", "DEFAULT": 0, "VALUES": [0, 1, 2], "LABELS": ["Gauche ↔ droite", "Haut ↕ bas", "Quatre coins"] }
  ]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  if (mirrorMode == 0 || mirrorMode == 2) uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x;
  if (mirrorMode == 1 || mirrorMode == 2) uv.y = uv.y > 0.5 ? 1.0 - uv.y : uv.y;
  gl_FragColor = vec4(IMG_NORM_PIXEL(inputImage, uv).rgb, 1.0);
}`,

  duotone: `/*{
  "NAME": "Bichromie",
  "DESCRIPTION": "Ramène l'image à deux couleurs : une pour les ombres, une pour les lumières.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "shadowColor", "LABEL": "Ombres", "TYPE": "color", "DEFAULT": [0.05, 0.02, 0.15, 1.0] },
    { "NAME": "lightColor", "LABEL": "Lumières", "TYPE": "color", "DEFAULT": [1.0, 0.4, 0.6, 1.0] },
    { "NAME": "contrast", "LABEL": "Contraste", "TYPE": "float", "DEFAULT": 1.3, "MIN": 0.5, "MAX": 3.0 }
  ]
}*/
void main() {
  vec3 color = IMG_THIS_PIXEL(inputImage).rgb;
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  luma = clamp((luma - 0.5) * contrast + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(mix(shadowColor.rgb, lightColor.rgb, luma), 1.0);
}`,

  edges: `/*{
  "NAME": "Contours néon",
  "DESCRIPTION": "Ne garde que les contours, dessinés en lumière néon.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "edgeColor", "LABEL": "Couleur", "TYPE": "color", "DEFAULT": [0.18, 0.89, 0.9, 1.0] },
    { "NAME": "strength", "LABEL": "Force", "TYPE": "float", "DEFAULT": 2.5, "MIN": 0.0, "MAX": 6.0 },
    { "NAME": "keepImage", "LABEL": "Image d'origine", "TYPE": "float", "DEFAULT": 0.2, "MIN": 0.0, "MAX": 1.0 }
  ]
}*/
float luma(vec2 uv) { return dot(IMG_NORM_PIXEL(inputImage, uv).rgb, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 uv = isf_FragNormCoord;
  vec2 px = 1.0 / RENDERSIZE;
  float gx = luma(uv + vec2(px.x, 0.0)) - luma(uv - vec2(px.x, 0.0));
  float gy = luma(uv + vec2(0.0, px.y)) - luma(uv - vec2(0.0, px.y));
  float edge = clamp(length(vec2(gx, gy)) * strength * 4.0, 0.0, 1.0);
  vec3 base = IMG_NORM_PIXEL(inputImage, uv).rgb * keepImage;
  gl_FragColor = vec4(base + edgeColor.rgb * edge, 1.0);
}`,

  vignette: `/*{
  "NAME": "Vignette",
  "DESCRIPTION": "Assombrit les bords pour concentrer le regard au centre.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "size", "LABEL": "Taille", "TYPE": "float", "DEFAULT": 0.75, "MIN": 0.2, "MAX": 1.5 },
    { "NAME": "softness", "LABEL": "Douceur", "TYPE": "float", "DEFAULT": 0.45, "MIN": 0.05, "MAX": 1.0 }
  ]
}*/
void main() {
  vec2 centered = (isf_FragNormCoord - 0.5) * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);
  float shade = smoothstep(size, size - softness, length(centered));
  gl_FragColor = vec4(IMG_THIS_PIXEL(inputImage).rgb * shade, 1.0);
}`,

  glitch: `/*{
  "NAME": "Glitch",
  "DESCRIPTION": "Des bandes de l'image se décalent sur les coups de basse.",
  "CREDIT": "DubPrompt",
  "ISFVSN": "2",
  "CATEGORIES": ["Filtre"],
  "INPUTS": [
    { "NAME": "inputImage", "TYPE": "image" },
    { "NAME": "fftImage", "TYPE": "audioFFT" },
    { "NAME": "strength", "LABEL": "Force", "TYPE": "float", "DEFAULT": 0.5, "MIN": 0.0, "MAX": 1.0 },
    { "NAME": "bands", "LABEL": "Bandes", "TYPE": "float", "DEFAULT": 14.0, "MIN": 4.0, "MAX": 40.0 }
  ]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  float bass = IMG_NORM_PIXEL(fftImage, vec2(0.02, 0.5)).r;
  float row = floor(uv.y * bands);
  float random = fract(sin(row * 91.7 + floor(TIME * 10.0) * 13.1) * 43758.5453);
  float glitchOn = step(1.0 - bass * strength, random);
  uv.x = fract(uv.x + (random - 0.5) * 0.15 * strength * glitchOn);
  vec3 color = IMG_NORM_PIXEL(inputImage, uv).rgb;
  color.r = IMG_NORM_PIXEL(inputImage, uv + vec2(0.01 * glitchOn, 0.0)).r;
  gl_FragColor = vec4(color, 1.0);
}`,
};

/** Chaîne d'exemple : des ondes sur fond noir, avec un halo et des traînées. */
export const EXAMPLE_CHAIN: { shader: string; intensity: number; blend: 'mix' | 'add' | 'screen' }[] = [
  { shader: 'waves', intensity: 1, blend: 'add' },
  { shader: 'rings', intensity: 0.6, blend: 'add' },
  { shader: 'trails', intensity: 0.8, blend: 'mix' },
  { shader: 'bloom', intensity: 0.7, blend: 'mix' },
];
