import { afterNextRender, Component, DestroyRef, effect, ElementRef, inject, viewChild } from '@angular/core';
import { AudioEngineService } from '../../shared/services/audio-engine.service';
import { drawHands, HandTrackingService } from '../../shared/services/hand-tracking.service';
import { StageModeService } from '../../shared/services/stage-mode.service';

/**
 * Le panneau « Contrôle par les mains » : aperçu de la webcam avec le squelette des mains,
 * liste des gestes, et entrée dans le mode scène plein écran.
 * Le suivi lui-même (caméra, MediaPipe, gestes) est dans HandTrackingService,
 * partagé avec le mode scène.
 */
@Component({
  selector: 'app-hand-control',
  templateUrl: './hand-control.html',
  styleUrl: './hand-control.css',
})
export class HandControlComponent {
  readonly engine = inject(AudioEngineService);
  readonly tracking = inject(HandTrackingService);
  private readonly stageMode = inject(StageModeService);
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  private readonly overlay = viewChild.required<ElementRef<HTMLCanvasElement>>('overlay');

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Le panneau disparaît (changement de page…) : on coupe la caméra.
    destroyRef.onDestroy(() => this.tracking.stop());

    // L'aperçu affiche le flux de la caméra du suivi des mains.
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
        const canvas = this.overlay().nativeElement;
        const video = this.video().nativeElement;
        if (video.videoWidth) {
          if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
          if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
          drawHands(canvas, this.tracking.hands, this.tracking.state(), canvas.width / 640);
        } else {
          canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
        }
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      destroyRef.onDestroy(() => cancelAnimationFrame(frame));
    });
  }

  /**
   * Mode scène : le plein écran est demandé tout de suite (pendant le clic, sinon le
   * navigateur refuse), puis la caméra démarre si elle était éteinte.
   */
  enterStage(): void {
    void this.stageMode.enter();
    void this.tracking.start();
  }
}
