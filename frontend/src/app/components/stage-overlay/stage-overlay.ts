import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, viewChild } from '@angular/core';
import { AudioEngineService } from '../../shared/services/audio-engine.service';
import { drawHands, HandTrackingService } from '../../shared/services/hand-tracking.service';
import { StageModeService } from '../../shared/services/stage-mode.service';

/**
 * Ce qui s'affiche par-dessus les visuels en mode scène :
 * - la webcam en transparence (en miroir), fondue dans l'image en mode « écran » ;
 * - le squelette néon des mains et l'anneau de la pince ;
 * - le HUD : morceau en cours, tempo, gestes actifs, filtre, écho, coupe, sirène, montée.
 * Le HUD se place du côté opposé aux panneaux ouverts (voir StageModeService).
 */
@Component({
  selector: 'app-stage-overlay',
  templateUrl: './stage-overlay.html',
  styleUrl: './stage-overlay.css',
})
export class StageOverlayComponent {
  readonly engine = inject(AudioEngineService);
  readonly tracking = inject(HandTrackingService);
  readonly stageMode = inject(StageModeService);
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly skeleton = viewChild.required<ElementRef<HTMLCanvasElement>>('skeleton');

  readonly beat = computed(() => Math.floor(this.engine.step() / 4));
  readonly filter = computed(() => this.engine.djFilter());
  /** Barre du filtre : part du centre, vers la gauche (étouffé) ou la droite (aigus). */
  readonly filterBar = computed(() => {
    const value = this.filter();
    return { left: 50 + Math.min(0, value) * 50, width: Math.abs(value) * 50 };
  });
  readonly filterLabel = computed(() => {
    const value = this.filter();
    if (value < -0.02) return `Étouffé ${Math.round(-value * 100)} %`;
    if (value > 0.02) return `Aigus ${Math.round(value * 100)} %`;
    return 'Ouvert';
  });
  readonly cut = computed(() => this.engine.kills().kick && this.engine.kills().bass);

  constructor() {
    const destroyRef = inject(DestroyRef);

    // La vidéo affiche le même flux que celui analysé par le suivi des mains.
    effect(() => {
      const video = this.video().nativeElement;
      const stream = this.tracking.stream();
      if (video.srcObject !== stream) {
        video.srcObject = stream;
        if (stream) void video.play().catch(() => undefined);
      }
    });

    afterNextRender(() => {
      let frame = 0;
      const loop = () => {
        this.drawFrame();
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      destroyRef.onDestroy(() => cancelAnimationFrame(frame));
    });
  }

  /** Squelette et anneau de pince, sur un canvas au format de la caméra (aligné avec la vidéo). */
  private drawFrame(): void {
    const canvas = this.skeleton().nativeElement;
    const video = this.video().nativeElement;
    if (!video.videoWidth) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
    if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;

    const state = this.tracking.state();
    const scale = canvas.width / 640;
    drawHands(canvas, this.tracking.hands, state, scale);

    // L'anneau de la pince. Le point est en coordonnées miroir ; le canvas est retourné
    // par le CSS, donc on le remet à l'endroit (1 - x) pour qu'il tombe sous les doigts.
    if (state.grab) {
      const context = canvas.getContext('2d')!;
      const x = (1 - state.grab.x) * canvas.width;
      const y = state.grab.y * canvas.height;
      context.strokeStyle = '#2de2e6';
      context.lineWidth = 3 * scale;
      context.shadowColor = '#2de2e6';
      context.shadowBlur = 20 * scale;
      context.beginPath();
      context.arc(x, y, 26 * scale, 0, Math.PI * 2);
      context.stroke();
      context.shadowBlur = 0;
    }
  }
}
