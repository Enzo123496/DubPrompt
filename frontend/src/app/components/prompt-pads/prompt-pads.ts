import { Component, model, output } from '@angular/core';
import { PAD_COLORS, WeightedPrompt } from '../../shared/models/recipe.model';

/**
 * Grille de 8 pads façon Magenta RT / PromptDJ : chaque pad est un style
 * (texte modifiable) avec un curseur de poids. Le mélange des pads actifs
 * donne la musique.
 * `pads` est un model() : le parent et ce composant partagent la même liste.
 */
@Component({
  selector: 'app-prompt-pads',
  templateUrl: './prompt-pads.html',
  styleUrl: './prompt-pads.css',
})
export class PromptPadsComponent {
  readonly pads = model.required<WeightedPrompt[]>();
  /** Émis quand le mélange change (poids, texte validé, solo…) : sert au mode live. */
  readonly mixChange = output<void>();

  readonly colors = PAD_COLORS;

  setWeight(index: number, weight: number): void {
    this.updatePad(index, { weight });
    this.mixChange.emit();
  }

  /** Pendant la frappe : on met à jour le texte sans relancer la musique. */
  setText(index: number, text: string): void {
    this.updatePad(index, { text });
  }

  /** Texte validé (Entrée ou sortie du champ) : si le pad est actif, le mélange change. */
  commitText(index: number): void {
    if (this.pads()[index].weight > 0) this.mixChange.emit();
  }

  /** Solo : ce pad à 100 %, tous les autres à 0. */
  solo(index: number): void {
    this.pads.update((pads) => pads.map((pad, i) => ({ ...pad, weight: i === index ? 1 : 0 })));
    this.mixChange.emit();
  }

  /** Surprise : 2 ou 3 pads au hasard avec des poids au hasard. */
  surprise(): void {
    const count = 2 + Math.floor(Math.random() * 2);
    const chosen = new Set<number>();
    while (chosen.size < count) chosen.add(Math.floor(Math.random() * this.pads().length));
    this.pads.update((pads) =>
      pads.map((pad, i) => ({ ...pad, weight: chosen.has(i) ? Math.round((0.3 + Math.random() * 0.7) * 20) / 20 : 0 })),
    );
    this.mixChange.emit();
  }

  valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  private updatePad(index: number, changes: Partial<WeightedPrompt>): void {
    this.pads.update((pads) => pads.map((pad, i) => (i === index ? { ...pad, ...changes } : pad)));
  }
}
