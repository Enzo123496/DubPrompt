import { Component, input, output } from '@angular/core';
import { PatternTrack, Recipe } from '../../shared/models/recipe.model';
import { romanNumeral } from '../../shared/services/music-theory';

/** Séquenceur 16 pas : affiche la recette, le pas en cours, et permet de modifier les rythmes. */
@Component({
  selector: 'app-step-grid',
  templateUrl: './step-grid.html',
  styleUrl: './step-grid.css',
})
export class StepGridComponent {
  readonly recipe = input.required<Recipe>();
  readonly step = input(-1);
  readonly bar = input(0);
  readonly stepToggle = output<{ track: PatternTrack; index: number }>();

  /** Pistes rythmiques : cliquables. */
  readonly rows: { track: PatternTrack; label: string }[] = [
    { track: 'kick', label: 'Kick' },
    { track: 'snare', label: 'Caisse' },
    { track: 'hihat', label: 'Charley' },
    { track: 'perc', label: 'Percu' },
    { track: 'chord', label: 'Accord' },
  ];

  /** Pistes mélodiques : affichent le degré joué (non cliquables). */
  readonly melodicRows: { track: 'bass' | 'lead'; label: string }[] = [
    { track: 'bass', label: 'Basse' },
    { track: 'lead', label: 'Mélodie' },
  ];

  readonly roman = romanNumeral;

  cells(pattern: string): string[] {
    return pattern.split('');
  }
}
