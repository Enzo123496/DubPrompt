import { afterNextRender, Component, DestroyRef, ElementRef, inject, input, viewChild } from '@angular/core';
import { AudioEngineService } from '../../shared/services/audio-engine.service';

const BARS = 48;
/** Le spectre va de -100 dB (silence) à -20 dB (très fort). */
const FLOOR_DB = -100;
const RANGE_DB = 80;

/**
 * Visualiseur audio : barres de spectre (graves à gauche, aigus à droite) et forme d'onde.
 * Il redessine le canvas à chaque image avec requestAnimationFrame, sans passer
 * par Angular : 60 mises à jour par seconde n'ont pas à relancer la détection de changements.
 * Les couleurs sont celles des pads actifs : le visuel change avec le mélange.
 */
@Component({
  selector: 'app-visualizer',
  template: '<canvas #canvas></canvas>',
  styles: `
    :host { display: block; pointer-events: none; }
    canvas { display: block; width: 100%; height: 100%; }
  `,
  host: { 'aria-hidden': 'true' },
})
export class VisualizerComponent {
  /** Couleurs des pads actifs, de gauche à droite. */
  readonly colors = input<string[]>([]);

  private readonly engine = inject(AudioEngineService);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  /** Hauteur affichée de chaque barre (0 à 1) : elle retombe doucement, comme un vrai analyseur. */
  private readonly heights = new Float32Array(BARS);

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      const context = canvas.getContext('2d');
      if (!context) return;

      // Le canvas suit la taille de son conteneur, en pixels réels (écrans Retina).
      const resize = () => {
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.round(canvas.clientWidth * ratio);
        canvas.height = Math.round(canvas.clientHeight * ratio);
      };
      const observer = new ResizeObserver(resize);
      observer.observe(canvas);

      let frame = 0;
      const loop = () => {
        this.draw(context, canvas.width, canvas.height);
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);

      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        observer.disconnect();
      });
    });
  }

  private draw(context: CanvasRenderingContext2D, width: number, height: number): void {
    context.clearRect(0, 0, width, height);
    if (!width || !height) return;

    const gradient = context.createLinearGradient(0, 0, width, 0);
    const colors = this.colors().length ? this.colors() : ['#ff2e88'];
    colors.forEach((color, i) => gradient.addColorStop(colors.length === 1 ? 0 : i / (colors.length - 1), color));

    this.drawSpectrum(context, width, height, gradient);
    this.drawWaveform(context, width, height, gradient);
  }

  /**
   * Les fréquences sont réparties sur une échelle logarithmique, comme l'oreille :
   * autant de barres pour 100→1 000 Hz que pour 1 000→10 000 Hz.
   */
  private drawSpectrum(context: CanvasRenderingContext2D, width: number, height: number, fill: CanvasGradient): void {
    const spectrum = this.engine.spectrum();
    const bins = spectrum ? spectrum.length / 2 : 0; // on garde la moitié basse (jusqu'à ~11 kHz)
    const gap = width / BARS;

    context.fillStyle = fill;
    context.globalAlpha = 0.45;
    for (let i = 0; i < BARS; i++) {
      let target = 0;
      if (spectrum) {
        // Position (non entière) dans le spectre, puis moyenne pondérée des deux cases voisines.
        const position = Math.min(bins - 1, bins ** (i / BARS));
        const low = Math.floor(position);
        const high = Math.min(bins - 1, low + 1);
        const db = spectrum[low] + (spectrum[high] - spectrum[low]) * (position - low);
        // Silence total = -Infinity dB (et donc NaN dans le calcul) : on le traite comme 0.
        if (Number.isFinite(db)) target = Math.min(1, Math.max(0, (db - FLOOR_DB) / RANGE_DB));
      }
      // Montée immédiate, descente progressive.
      this.heights[i] = Math.max(target, this.heights[i] * 0.92);
      const barHeight = this.heights[i] * height * 0.9;
      context.beginPath();
      context.roundRect(i * gap + gap * 0.15, height - barHeight, gap * 0.7, barHeight, [gap * 0.3, gap * 0.3, 0, 0]);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  private drawWaveform(context: CanvasRenderingContext2D, width: number, height: number, stroke: CanvasGradient): void {
    const wave = this.engine.waveform();
    const middle = height / 2;

    context.beginPath();
    if (!wave) {
      context.moveTo(0, middle);
      context.lineTo(width, middle);
    } else {
      for (let i = 0; i < wave.length; i++) {
        const x = (i / (wave.length - 1)) * width;
        const y = middle - Math.max(-1, Math.min(1, wave[i] * 1.6)) * middle * 0.8;
        if (i === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
    }
    context.strokeStyle = stroke;
    context.lineWidth = 2 * (window.devicePixelRatio || 1);
    context.shadowColor = 'rgba(255, 255, 255, 0.35)';
    context.shadowBlur = 12;
    context.stroke();
    context.shadowBlur = 0;
  }
}
