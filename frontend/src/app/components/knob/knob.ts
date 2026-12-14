import { Component, computed, input, output } from '@angular/core';
import { capturePointer } from '../../shared/services/hand-pointer';

/** Rayon de l'arc dessiné et longueur des 270° parcourus par le bouton. */
const RADIUS = 26;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SWEEP = CIRCUMFERENCE * 0.75;

/**
 * Bouton rotatif façon console de mixage.
 * - souris / doigt : on glisse vers le haut pour monter, vers le bas pour descendre ;
 * - molette : petits pas ;
 * - clavier : flèches (Maj = pas ×10), Début / Fin.
 * Il se comporte comme un curseur pour les lecteurs d'écran (role="slider").
 */
@Component({
  selector: 'app-knob',
  templateUrl: './knob.html',
  styleUrl: './knob.css',
})
export class KnobComponent {
  readonly value = input.required<number>();
  readonly label = input.required<string>();
  /** Texte affiché sous le bouton (ex. « 118 BPM »). */
  readonly display = input('');
  readonly min = input(0);
  readonly max = input(1);
  readonly step = input(0.01);
  /** Bouton bipolaire (ex. filtre DJ) : l'arc part du centre, à gauche ou à droite. */
  readonly bipolar = input(false);
  /** Valeur remise par un double-clic (null = pas de remise à zéro). */
  readonly resetValue = input<number | null>(null);
  readonly valueChange = output<number>();

  readonly radius = RADIUS;
  readonly sweep = SWEEP;
  readonly circumference = CIRCUMFERENCE;

  /** Position de 0 (minimum) à 1 (maximum). */
  readonly ratio = computed(() => (this.value() - this.min()) / (this.max() - this.min()));
  /** Angle de l'aiguille : de -135° à +135°. */
  readonly angle = computed(() => -135 + this.ratio() * 270);
  /**
   * Arc coloré, avec stroke-dasharray : « trait, espace, trait, espace… ».
   * Bipolaire : un trait vide, un espace jusqu'au début de l'arc, puis l'arc lui-même.
   */
  readonly arc = computed(() => {
    const ratio = this.ratio();
    if (!this.bipolar()) return `${ratio * SWEEP} ${CIRCUMFERENCE}`;
    const start = Math.min(ratio, 0.5) * SWEEP;
    const length = Math.abs(ratio - 0.5) * SWEEP;
    return `0 ${start} ${length} ${CIRCUMFERENCE}`;
  });

  private drag?: { y: number; value: number };

  onPointerDown(event: PointerEvent): void {
    capturePointer(event);
    this.drag = { y: event.clientY, value: this.value() };
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.drag) return;
    // 160 px de glissement = toute la course du bouton.
    const delta = ((this.drag.y - event.clientY) / 160) * (this.max() - this.min());
    this.set(this.drag.value + delta);
  }

  onPointerUp(): void {
    this.drag = undefined;
  }

  onDoubleClick(): void {
    const reset = this.resetValue();
    if (reset !== null) this.set(reset);
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.set(this.value() + (event.deltaY < 0 ? 1 : -1) * this.step() * this.coarse());
  }

  onKeydown(event: KeyboardEvent): void {
    const step = this.step() * (event.shiftKey ? 10 : 1);
    const moves: Record<string, number> = {
      ArrowUp: this.value() + step,
      ArrowRight: this.value() + step,
      ArrowDown: this.value() - step,
      ArrowLeft: this.value() - step,
      PageUp: this.value() + this.step() * 10,
      PageDown: this.value() - this.step() * 10,
      Home: this.min(),
      End: this.max(),
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    this.set(moves[event.key]);
  }

  /** Un cran de molette = 1 % de la course (au moins un pas). */
  private coarse(): number {
    return Math.max(1, Math.round((this.max() - this.min()) / this.step() / 100));
  }

  private set(raw: number): void {
    const stepped = Math.round(raw / this.step()) * this.step();
    const value = Number(Math.min(this.max(), Math.max(this.min(), stepped)).toFixed(4));
    if (value !== this.value()) this.valueChange.emit(value);
  }
}
