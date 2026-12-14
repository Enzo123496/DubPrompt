import { afterNextRender, Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { AudioEngineService } from '../../shared/services/audio-engine.service';

/**
 * Vu-mètre stéréo à LED : deux colonnes (gauche, droite) qui s'allument du vert au rouge.
 * Un petit trait garde le niveau maximum récent (« peak hold ») pendant une seconde.
 * Comme le visualiseur, il est mis à jour à chaque image en modifiant directement
 * des variables CSS, sans passer par Angular.
 */
@Component({
  selector: 'app-vu-meter',
  template: `
    <div class="channel" style="--level: var(--l, 0); --peak: var(--pl, 0)"><span class="peak"></span></div>
    <div class="channel" style="--level: var(--r, 0); --peak: var(--pr, 0)"><span class="peak"></span></div>
  `,
  styleUrl: './vu-meter.css',
  host: { role: 'img', 'aria-label': 'Vu-mètre gauche et droite' },
})
export class VuMeterComponent {
  private readonly engine = inject(AudioEngineService);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    const peaks = [0, 0];
    const peakTimes = [0, 0];

    afterNextRender(() => {
      let frame = 0;
      const loop = (now: number) => {
        this.engine.levels().forEach((level, i) => {
          // Le pic tient une seconde, puis redescend doucement.
          if (level >= peaks[i]) {
            peaks[i] = level;
            peakTimes[i] = now;
          } else if (now - peakTimes[i] > 1000) {
            peaks[i] = Math.max(level, peaks[i] - 0.01);
          }
          const side = i === 0 ? 'l' : 'r';
          host.style.setProperty(`--${side}`, level.toFixed(3));
          host.style.setProperty(`--p${side}`, peaks[i].toFixed(3));
        });
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      destroyRef.onDestroy(() => cancelAnimationFrame(frame));
    });
  }
}
