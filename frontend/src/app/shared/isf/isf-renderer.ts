import { buildFragmentShader, defaultValue, IsfDefinition, IsfValue, samplerNames, VERTEX_SHADER } from './isf';

/** Comment le résultat d'un shader se pose sur l'image précédente. */
export type BlendMode = 'mix' | 'add' | 'screen';
const BLEND_CODES: Record<BlendMode, number> = { mix: 0, add: 1, screen: 2 };

/** Un maillon de la chaîne, tel que le moteur de rendu en a besoin. */
export interface RenderStage {
  key: string;
  definition: IsfDefinition;
  values: Record<string, IsfValue>;
  /** Intensité de 0 (invisible) à 1 (pleine force). */
  intensity: number;
  blend: BlendMode;
}

/** Le son de l'instant : forme d'onde (-1 à 1) et spectre (0 à 1, des graves aux aigus). */
export interface AudioFrame {
  wave: Float32Array | null;
  spectrum: Float32Array | null;
}

interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

interface Program {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
}

/** Buffers d'une passe : `read` est lu par le shader, `write` reçoit le dessin. */
interface PassBuffer {
  read: Target;
  write: Target;
}

const QUAD = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
const AUDIO_SIZE = 256;

/** Pose `layer` sur `base` avec l'intensité et le mode choisis. */
const COMPOSITE_SHADER = `
precision highp float;
varying vec2 isf_FragNormCoord;
uniform sampler2D base;
uniform sampler2D layer;
uniform float amount;
uniform int mode;
void main() {
  vec4 a = texture2D(base, isf_FragNormCoord);
  vec4 b = texture2D(layer, isf_FragNormCoord);
  float k = amount * b.a;
  vec3 color;
  if (mode == 0) color = mix(a.rgb, b.rgb, k);
  else if (mode == 1) color = a.rgb + b.rgb * k;
  else color = 1.0 - (1.0 - a.rgb) * (1.0 - b.rgb * k);
  gl_FragColor = vec4(color, 1.0);
}`;

const COPY_SHADER = `
precision highp float;
varying vec2 isf_FragNormCoord;
uniform sampler2D image;
void main() { gl_FragColor = vec4(texture2D(image, isf_FragNormCoord).rgb, 1.0); }`;

/**
 * Le moteur de rendu de la chaîne ISF (WebGL 2) :
 *
 *   image source (MilkDrop ou noir) → shader 1 → fusion → shader 2 → fusion → … → écran
 *
 * Chaque shader dessine dans un buffer hors écran ; une passe de « fusion » le pose ensuite
 * sur l'image précédente, avec son intensité (0 à 1) et son mode (mélange, addition, écran).
 * Les shaders sont compilés une seule fois et gardés en cache.
 */
export class IsfRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs = new Map<string, Program | { error: string }>();
  private readonly passBuffers = new Map<string, Map<string, PassBuffer>>();
  private readonly quad: WebGLBuffer;
  private readonly composite: Program;
  private readonly copy: Program;
  private readonly floatTargets: boolean;
  private readonly source: WebGLTexture;
  private readonly black: WebGLTexture;
  private readonly waveTexture: WebGLTexture;
  private readonly spectrumTexture: WebGLTexture;
  private readonly audioBytes = new Uint8Array(AUDIO_SIZE * 4);
  private chain: Target[] = [];
  private stageOutput?: Target;
  private width = 0;
  private height = 0;
  private frame = 0;
  private lastTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL 2 indisponible');
    this.gl = gl;
    this.floatTargets = !!gl.getExtension('EXT_color_buffer_float');

    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);

    this.composite = this.compile(COMPOSITE_SHADER) as Program;
    this.copy = this.compile(COPY_SHADER) as Program;
    this.source = this.createTexture();
    this.black = this.createTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.waveTexture = this.createTexture(null, AUDIO_SIZE, 1);
    this.spectrumTexture = this.createTexture(null, AUDIO_SIZE, 1);
  }

  /**
   * Dessine une image. `sourceImage` est le canvas de MilkDrop (null = fond noir).
   * Renvoie les erreurs de compilation, par maillon.
   */
  render(sourceImage: TexImageSource | null, stages: RenderStage[], audio: AudioFrame, time: number): Record<string, string> {
    const gl = this.gl;
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    if (width !== this.width || height !== this.height) this.resize(width, height);

    const delta = this.frame === 0 ? 0 : time - this.lastTime;
    this.lastTime = time;
    this.uploadAudio(audio);

    let current = this.black;
    if (sourceImage) {
      gl.bindTexture(gl.TEXTURE_2D, this.source);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // le haut du canvas en haut de la texture
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceImage);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      current = this.source;
    }

    const errors: Record<string, string> = {};
    let next = 0;
    for (const stage of stages) {
      if (stage.intensity <= 0) continue;
      const program = this.programFor(stage.definition);
      if ('error' in program) {
        errors[stage.key] = program.error;
        continue;
      }
      this.renderStage(stage, program, current, time, delta);
      // Fusion : image précédente + résultat du shader → buffer suivant de la chaîne.
      const output = this.chain[next];
      this.draw(this.composite, output, (use) => {
        use.texture('base', current, 0);
        use.texture('layer', this.stageOutput!.texture, 1);
        use.float('amount', Math.min(1, stage.intensity));
        use.int('mode', BLEND_CODES[stage.blend]);
      });
      current = output.texture;
      next = 1 - next;
    }

    this.draw(this.copy, null, (use) => use.texture('image', current, 0));
    this.frame++;
    this.forgetRemovedStages(stages);
    return errors;
  }

  // ---------------------------------------------------------------------------
  // Un shader ISF : ses passes, ses réglages, ses textures
  // ---------------------------------------------------------------------------

  private renderStage(stage: RenderStage, program: Program, inputImage: WebGLTexture, time: number, delta: number): void {
    const { definition } = stage;
    const buffers = this.buffersFor(stage);
    const date = new Date();

    definition.passes.forEach((pass, index) => {
      const target = pass.TARGET ? buffers.get(pass.TARGET)!.write : this.stageOutput!;
      this.draw(program, target, (use) => {
        use.float('TIME', time);
        use.float('TIMEDELTA', delta);
        use.vec2('RENDERSIZE', [target.width, target.height]);
        use.int('PASSINDEX', index);
        use.int('FRAMEINDEX', this.frame);
        use.vec4('DATE', [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds()]);

        for (const inputDef of definition.inputs) {
          const value = stage.values[inputDef.NAME] ?? defaultValue(inputDef);
          if (inputDef.TYPE === 'float') use.float(inputDef.NAME, Number(value));
          else if (inputDef.TYPE === 'long') use.int(inputDef.NAME, Math.round(Number(value)));
          else if (inputDef.TYPE === 'bool' || inputDef.TYPE === 'event') use.int(inputDef.NAME, value ? 1 : 0);
          else if (inputDef.TYPE === 'color') use.vec4(inputDef.NAME, value as number[]);
          else if (inputDef.TYPE === 'point2D') use.vec2(inputDef.NAME, value as number[]);
        }

        samplerNames(definition).forEach((name, unit) => {
          const input = definition.inputs.find((candidate) => candidate.NAME === name);
          let texture = this.black;
          let size: [number, number] = [this.width, this.height];
          if (buffers.has(name)) {
            const buffer = buffers.get(name)!;
            texture = buffer.read.texture;
            size = [buffer.read.width, buffer.read.height];
          } else if (name === 'inputImage') {
            texture = inputImage;
          } else if (input?.TYPE === 'audio') {
            texture = this.waveTexture;
            size = [AUDIO_SIZE, 1];
          } else if (input?.TYPE === 'audioFFT') {
            texture = this.spectrumTexture;
            size = [AUDIO_SIZE, 1];
          }
          use.texture(name, texture, unit);
          use.vec2(`_${name}_imgSize`, size);
        });
      });

      // La passe vient d'écrire dans son buffer : il devient celui que les passes suivantes lisent.
      if (pass.TARGET) {
        const buffer = buffers.get(pass.TARGET)!;
        [buffer.read, buffer.write] = [buffer.write, buffer.read];
      }
    });
  }

  /**
   * Les buffers nommés d'un maillon. Chacun est doublé (lecture / écriture) : une passe
   * peut ainsi relire son propre résultat de l'image précédente (buffers PERSISTENT).
   */
  private buffersFor(stage: RenderStage): Map<string, PassBuffer> {
    let buffers = this.passBuffers.get(stage.key);
    if (!buffers) {
      buffers = new Map();
      for (const pass of stage.definition.passes) {
        if (!pass.TARGET || buffers.has(pass.TARGET)) continue;
        const float = !!pass.FLOAT && this.floatTargets;
        buffers.set(pass.TARGET, {
          read: this.createTarget(this.width, this.height, float),
          write: this.createTarget(this.width, this.height, float),
        });
      }
      this.passBuffers.set(stage.key, buffers);
    }
    return buffers;
  }

  private forgetRemovedStages(stages: RenderStage[]): void {
    const keys = new Set(stages.map((stage) => stage.key));
    for (const [key, buffers] of this.passBuffers) {
      if (keys.has(key)) continue;
      buffers.forEach((buffer) => [buffer.read, buffer.write].forEach((target) => this.deleteTarget(target)));
      this.passBuffers.delete(key);
    }
  }

  // ---------------------------------------------------------------------------
  // Outils WebGL
  // ---------------------------------------------------------------------------

  private programFor(definition: IsfDefinition): Program | { error: string } {
    let program = this.programs.get(definition.source);
    if (!program) {
      program = this.compile(buildFragmentShader(definition));
      this.programs.set(definition.source, program);
    }
    return program;
  }

  private compile(fragmentSource: string): Program | { error: string } {
    const gl = this.gl;
    const shader = (type: number, source: string) => {
      const created = gl.createShader(type)!;
      gl.shaderSource(created, source);
      gl.compileShader(created);
      if (!gl.getShaderParameter(created, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(created) ?? 'erreur inconnue';
        gl.deleteShader(created);
        throw new Error(log);
      }
      return created;
    };
    try {
      const program = gl.createProgram()!;
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX_SHADER));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragmentSource));
      gl.bindAttribLocation(program, 0, 'position');
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'erreur de liaison');
      return { program, uniforms: new Map() };
    } catch (error) {
      return { error: (error as Error).message.trim() };
    }
  }

  /** Dessine un rectangle plein écran avec `program`, dans `target` (null = l'écran). */
  private draw(program: Program, target: Target | null, setUniforms: (use: UniformSetter) => void): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.width ?? gl.drawingBufferWidth, target?.height ?? gl.drawingBufferHeight);
    gl.useProgram(program.program);
    setUniforms(new UniformSetter(gl, program));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Forme d'onde et spectre → deux textures de 256 × 1 pixels (0,5 = silence pour l'onde). */
  private uploadAudio({ wave, spectrum }: AudioFrame): void {
    const upload = (texture: WebGLTexture, values: Float32Array | null, toByte: (value: number) => number) => {
      for (let i = 0; i < AUDIO_SIZE; i++) {
        const value = values ? values[Math.floor((i / AUDIO_SIZE) * values.length)] : NaN;
        const byte = Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(toByte(value)))) : toByte(0);
        this.audioBytes[i * 4] = this.audioBytes[i * 4 + 1] = this.audioBytes[i * 4 + 2] = byte;
        this.audioBytes[i * 4 + 3] = 255;
      }
      this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
      this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, 0, 0, AUDIO_SIZE, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, this.audioBytes);
    };
    upload(this.waveTexture, wave, (value) => (value * 0.5 + 0.5) * 255);
    upload(this.spectrumTexture, spectrum, (value) => value * 255);
  }

  private resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    [...this.chain, this.stageOutput].forEach((target) => target && this.deleteTarget(target));
    this.chain = [this.createTarget(width, height, false), this.createTarget(width, height, false)];
    this.stageOutput = this.createTarget(width, height, false);
    // Les buffers des passes sont recréés à la bonne taille au prochain rendu.
    this.forgetRemovedStages([]);
  }

  private createTexture(data: Uint8Array | null = null, width = 1, height = 1, float = false): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private createTarget(width: number, height: number, float: boolean): Target {
    const gl = this.gl;
    const texture = this.createTexture(null, width, height, float);
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, framebuffer, width, height };
  }

  private deleteTarget(target: Target): void {
    this.gl.deleteTexture(target.texture);
    this.gl.deleteFramebuffer(target.framebuffer);
  }
}

/** Petit utilitaire pour remplir les variables (uniforms) d'un shader par leur nom. */
class UniformSetter {
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly program: Program,
  ) {}

  float(name: string, value: number): void {
    const location = this.location(name);
    if (location) this.gl.uniform1f(location, value);
  }

  int(name: string, value: number): void {
    const location = this.location(name);
    if (location) this.gl.uniform1i(location, value);
  }

  vec2(name: string, value: number[]): void {
    const location = this.location(name);
    if (location) this.gl.uniform2f(location, value[0] ?? 0, value[1] ?? 0);
  }

  vec4(name: string, value: number[]): void {
    const location = this.location(name);
    if (location) this.gl.uniform4f(location, value[0] ?? 0, value[1] ?? 0, value[2] ?? 0, value[3] ?? 1);
  }

  texture(name: string, texture: WebGLTexture, unit: number): void {
    const location = this.location(name);
    if (!location) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.uniform1i(location, unit);
  }

  private location(name: string): WebGLUniformLocation | null {
    if (!this.program.uniforms.has(name)) {
      this.program.uniforms.set(name, this.gl.getUniformLocation(this.program.program, name));
    }
    return this.program.uniforms.get(name)!;
  }
}
