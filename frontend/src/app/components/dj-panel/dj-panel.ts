import { Component, inject } from '@angular/core';
import { capturePointer } from '../../shared/services/hand-pointer';
import { AudioEngineService } from '../../shared/services/audio-engine.service';
import { KillGroup } from '../../shared/services/performance';
import { SirenType } from '../../shared/services/sirens';
import { KnobComponent } from '../knob/knob';
import { XyPadComponent, XyPosition } from '../xy-pad/xy-pad';

/** Les gestes « à maintenir » : actifs tant qu'on appuie. */
type HoldAction = 'echo' | 'siren' | `roll-${number}`;

/**
 * Le panneau DJ : effets de performance joués en direct.
 * Contrairement aux autres panneaux, il parle directement au moteur audio :
 * une dizaine de gestes à transmettre, tous propres au moteur, ce serait autant
 * d'outputs à relayer par AppComponent sans rien y ajouter.
 */
@Component({
  selector: 'app-dj-panel',
  imports: [KnobComponent, XyPadComponent],
  templateUrl: './dj-panel.html',
  styleUrl: './dj-panel.css',
})
export class DjPanelComponent {
  readonly engine = inject(AudioEngineService);

  readonly killGroups: { group: KillGroup; label: string }[] = [
    { group: 'kick', label: 'Kick' },
    { group: 'drums', label: 'Percus' },
    { group: 'bass', label: 'Basse' },
    { group: 'chords', label: 'Accords' },
    { group: 'lead', label: 'Mélodie' },
  ];

  /** Longueurs de loop roll, en pas (16 pas = une mesure). */
  readonly rolls = [
    { steps: 8, label: '1/2' },
    { steps: 4, label: '1/4' },
    { steps: 2, label: '1/8' },
    { steps: 1, label: '1/16' },
  ];

  readonly sirenTypes: { value: SirenType; label: string }[] = [
    { value: 'festival', label: '🔊 Festival' },
    { value: 'dub', label: 'Dub' },
  ];

  /** Valeur du filtre avant de toucher le pad XY : on y revient au relâchement. */
  private filterBeforeXy?: number;

  rollAction(steps: number): HoldAction {
    return `roll-${steps}`;
  }

  filterLabel(): string {
    const value = this.engine.djFilter();
    if (value < -0.02) return `Passe-bas ${Math.round(-value * 100)} %`;
    if (value > 0.02) return `Passe-haut ${Math.round(value * 100)} %`;
    return 'Ouvert';
  }

  // ---------- Pad XY : X = filtre DJ, Y = echo throw ----------

  onXy({ x, y }: XyPosition): void {
    this.filterBeforeXy ??= this.engine.djFilter();
    this.engine.setDjFilter(x);
    this.engine.echoThrow(y);
  }

  onXyRelease(): void {
    this.engine.setDjFilter(this.filterBeforeXy ?? 0);
    this.filterBeforeXy = undefined;
    this.engine.echoThrow(null);
  }

  // ---------- Boutons à maintenir (souris, doigt, ou Espace / Entrée) ----------

  press(action: HoldAction): void {
    if (action === 'echo') this.engine.echoThrow(1);
    else if (action === 'siren') this.engine.sirenStart();
    else this.engine.setRoll(Number(action.slice(5)));
  }

  release(action: HoldAction): void {
    if (action === 'echo') {
      if (this.engine.throwing()) this.engine.echoThrow(null);
    } else if (action === 'siren') {
      this.engine.sirenStop();
    } else if (this.engine.roll() === Number(action.slice(5))) {
      this.engine.setRoll(null);
    }
  }

  onPointerDown(event: PointerEvent, action: HoldAction): void {
    capturePointer(event);
    this.press(action);
  }

  onKeydown(event: KeyboardEvent, action: HoldAction): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) this.press(action);
  }

  onKeyup(event: KeyboardEvent, action: HoldAction): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    this.release(action);
  }
}
