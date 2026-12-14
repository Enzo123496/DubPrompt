import { Component, output, signal } from '@angular/core';
import { capturePointer } from '../../shared/services/hand-pointer';

/** Position sur le pad : x de -1 (gauche) à 1 (droite), y de 0 (bas) à 1 (haut). */
export interface XyPosition {
  x: number;
  y: number;
}

/**
 * Pad XY façon Kaoss Pad : on pose le doigt (ou la souris) et on glisse.
 * Il émet la position tant qu'on appuie, puis `release` quand on lâche :
 * le parent décide de ce que pilotent X et Y.
 */
@Component({
  selector: 'app-xy-pad',
  templateUrl: './xy-pad.html',
  styleUrl: './xy-pad.css',
})
export class XyPadComponent {
  readonly move = output<XyPosition>();
  readonly release = output<void>();

  /** Position affichée, en pourcentage du pad (null = personne ne touche). */
  readonly dot = signal<{ left: number; top: number } | null>(null);

  onPointerDown(event: PointerEvent): void {
    capturePointer(event);
    this.update(event);
  }

  onPointerMove(event: PointerEvent): void {
    if (this.dot()) this.update(event);
  }

  onPointerUp(): void {
    if (!this.dot()) return;
    this.dot.set(null);
    this.release.emit();
  }

  private update(event: PointerEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const left = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const top = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    this.dot.set({ left: left * 100, top: top * 100 });
    this.move.emit({ x: left * 2 - 1, y: 1 - top });
  }
}
