import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Composition, GenerateResponse, Health, Recipe, WeightedPrompt } from '../models/recipe.model';

/** Toutes les requêtes HTTP vers le backend passent par ce service. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  health() {
    return this.http.get<Health>('/api/health');
  }

  /**
   * seed : graine du hasard (même graine + mêmes styles = même musique).
   * live : mélange instantané par le générateur local, sans appeler Gemini.
   */
  generate(prompts: WeightedPrompt[], seed: number, live: boolean) {
    return this.http.post<GenerateResponse>('/api/recipes/generate', { prompts, seed, live });
  }

  /** Les compositions de l'utilisateur connecté (le jeton est ajouté par authInterceptor). */
  compositions() {
    return this.http.get<Composition[]>('/api/compositions');
  }

  saveComposition(name: string, prompts: WeightedPrompt[], recipe: Recipe) {
    return this.http.post<Composition>('/api/compositions', { name, prompts, recipe });
  }

  updateComposition(id: string, name: string, prompts: WeightedPrompt[], recipe: Recipe) {
    return this.http.put<Composition>(`/api/compositions/${id}`, { name, prompts, recipe });
  }

  deleteComposition(id: string) {
    return this.http.delete<void>(`/api/compositions/${id}`);
  }
}
