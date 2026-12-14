import { Component, computed, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Composition } from '../../shared/models/recipe.model';

/**
 * Les compositions de l'utilisateur connecté : enregistrer la musique en cours,
 * mettre à jour celle qu'on a chargée, recharger ou supprimer.
 * Composant d'affichage : c'est AppComponent qui appelle l'API.
 */
@Component({
  selector: 'app-compositions',
  imports: [DatePipe],
  templateUrl: './compositions.html',
  styleUrl: './compositions.css',
})
export class CompositionsComponent {
  readonly compositions = input.required<Composition[]>();
  /** Identifiant de la composition chargée (celle que « Mettre à jour » réenregistre). */
  readonly currentId = input<string | null>(null);
  readonly busy = input(false);
  readonly save = output<string>();
  readonly update = output<Composition>();
  readonly load = output<Composition>();
  readonly remove = output<Composition>();

  readonly name = signal('');
  readonly current = computed(() => this.compositions().find((c) => c.id === this.currentId()) ?? null);

  submit(): void {
    const name = this.name().trim();
    if (!name) return;
    this.save.emit(name);
    this.name.set('');
  }

  setName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }
}
