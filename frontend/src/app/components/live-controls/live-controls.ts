import { Component, input, output } from '@angular/core';
import {
  BASS_LABELS,
  CHORD_LABELS,
  KIT_LABELS,
  LEAD_LABELS,
  NumericField,
  Recipe,
  SCALE_LABELS,
} from '../../shared/models/recipe.model';
import { KEYS } from '../../shared/services/music-theory';
import { KnobComponent } from '../knob/knob';

interface Slider {
  field: NumericField;
  label: string;
  min: number;
  max: number;
  step: number;
}

/** Un menu déroulant : le champ de la recette et ses choix (valeur → libellé). */
interface Choice {
  field: 'key' | 'scale' | 'kit' | 'bassSound' | 'chordSound' | 'leadSound';
  label: string;
  options: { value: string; label: string }[];
}

const toOptions = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

/** Les réglages qui modifient la musique en direct (comme les contrôles de Lyria RealTime). */
@Component({
  selector: 'app-live-controls',
  imports: [KnobComponent],
  templateUrl: './live-controls.html',
  styleUrl: './live-controls.css',
})
export class LiveControlsComponent {
  readonly recipe = input.required<Recipe>();
  readonly paramChange = output<Partial<Recipe>>();
  /** Bouton « Tap » : le parent calcule le tempo (la touche T fait la même chose). */
  readonly tap = output<void>();

  readonly choices: Choice[] = [
    { field: 'key', label: 'Tonalité', options: KEYS.map((key) => ({ value: key, label: key })) },
    { field: 'scale', label: 'Gamme', options: toOptions(SCALE_LABELS) },
    { field: 'kit', label: 'Batterie', options: toOptions(KIT_LABELS) },
    { field: 'bassSound', label: 'Basse', options: toOptions(BASS_LABELS) },
    { field: 'chordSound', label: 'Accords', options: toOptions(CHORD_LABELS) },
    { field: 'leadSound', label: 'Mélodie', options: toOptions(LEAD_LABELS) },
  ];

  readonly sliders: Slider[] = [
    { field: 'bpm', label: 'Tempo', min: 60, max: 180, step: 1 },
    { field: 'density', label: 'Densité', min: 0, max: 1, step: 0.01 },
    { field: 'brightness', label: 'Brillance', min: 0, max: 1, step: 0.01 },
    { field: 'swing', label: 'Swing', min: 0, max: 1, step: 0.01 },
    { field: 'delay', label: 'Écho', min: 0, max: 1, step: 0.01 },
    { field: 'reverb', label: 'Réverb', min: 0, max: 1, step: 0.01 },
  ];

  display(field: NumericField): string {
    const value = this.recipe()[field];
    return field === 'bpm' ? `${Math.round(value)} BPM` : `${Math.round(value * 100)} %`;
  }

  setNumber(field: NumericField, value: number): void {
    this.paramChange.emit({ [field]: value });
  }

  setChoice(field: Choice['field'], event: Event): void {
    // Les valeurs proposées viennent des listes ci-dessus : elles sont valides.
    this.paramChange.emit({ [field]: (event.target as HTMLSelectElement).value } as Partial<Recipe>);
  }
}
