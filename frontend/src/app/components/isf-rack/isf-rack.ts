import { Component, computed, inject, signal } from '@angular/core';
import { IsfDefinition, IsfInput, IsfValue } from '../../shared/isf/isf';
import { ChainSource, IsfChainService, IsfStage } from '../../shared/isf/isf-chain.service';
import { BlendMode } from '../../shared/isf/isf-renderer';
import { KnobComponent } from '../knob/knob';

/**
 * Le panneau des shaders ISF : la bibliothèque (à gauche) et la chaîne (à droite).
 * Chaque maillon a son intensité, son mode de fusion, et des réglages générés
 * automatiquement à partir des INPUTS de son fichier ISF.
 */
@Component({
  selector: 'app-isf-rack',
  imports: [KnobComponent],
  templateUrl: './isf-rack.html',
  styleUrl: './isf-rack.css',
})
export class IsfRackComponent {
  readonly chain = inject(IsfChainService);

  readonly generators = computed(() => this.chain.library().filter((d) => !d.isFilter && !d.id.startsWith('import:')));
  readonly filters = computed(() => this.chain.library().filter((d) => d.isFilter && !d.id.startsWith('import:')));
  readonly imported = computed(() => this.chain.library().filter((d) => d.id.startsWith('import:')));
  readonly importMessage = signal('');

  readonly blends: { value: BlendMode; label: string }[] = [
    { value: 'mix', label: 'Mélange' },
    { value: 'add', label: 'Addition' },
    { value: 'screen', label: 'Écran' },
  ];

  definition(stage: IsfStage): IsfDefinition | undefined {
    return this.chain.definition(stage.shaderId);
  }

  /** Les réglages à afficher : tout sauf les textures (image, son), fournies par la chaîne. */
  controls(definition: IsfDefinition | undefined): IsfInput[] {
    return (definition?.inputs ?? []).filter((input) => !['image', 'audio', 'audioFFT'].includes(input.TYPE));
  }

  /** Le shader réagit-il au son ? (pour le petit badge ♫) */
  listens(definition: IsfDefinition): boolean {
    return definition.inputs.some((input) => input.TYPE === 'audio' || input.TYPE === 'audioFFT');
  }

  setSource(event: Event): void {
    this.chain.source.set((event.target as HTMLSelectElement).value as ChainSource);
  }

  setBlend(stage: IsfStage, event: Event): void {
    this.chain.update(stage.id, { blend: (event.target as HTMLSelectElement).value as BlendMode });
  }

  // ---------- Réglages ----------

  number(stage: IsfStage, input: IsfInput, index = 0): number {
    const value = stage.values[input.NAME];
    return Array.isArray(value) ? (value[index] ?? 0) : Number(value ?? 0);
  }

  min(input: IsfInput, index = 0): number {
    const min = input.MIN;
    return Array.isArray(min) ? (min[index] ?? 0) : (min ?? 0);
  }

  max(input: IsfInput, index = 0): number {
    const max = input.MAX;
    return Array.isArray(max) ? (max[index] ?? 1) : (max ?? 1);
  }

  step(input: IsfInput): number {
    return (this.max(input) - this.min(input)) / 200;
  }

  /** Affichage d'un nombre : 2 ou 3 chiffres significatifs selon sa taille. */
  format(value: number): string {
    return Math.abs(value) >= 10 ? value.toFixed(0) : Math.abs(value) >= 1 ? value.toFixed(2) : value.toFixed(3);
  }

  setNumber(stage: IsfStage, input: IsfInput, event: Event): void {
    this.chain.setValue(stage.id, input.NAME, Number((event.target as HTMLInputElement).value));
  }

  setPoint(stage: IsfStage, input: IsfInput, index: number, event: Event): void {
    const point = [this.number(stage, input, 0), this.number(stage, input, 1)];
    point[index] = Number((event.target as HTMLInputElement).value);
    this.chain.setValue(stage.id, input.NAME, point);
  }

  setBool(stage: IsfStage, input: IsfInput, event: Event): void {
    this.chain.setValue(stage.id, input.NAME, (event.target as HTMLInputElement).checked);
  }

  options(input: IsfInput): { value: number; label: string }[] {
    const values = input.VALUES ?? [];
    return values.map((value, i) => ({ value, label: input.LABELS?.[i] ?? String(value) }));
  }

  /** Couleur ISF [r, g, b, a] de 0 à 1 ↔ couleur HTML « #rrggbb ». */
  hex(stage: IsfStage, input: IsfInput): string {
    const value = stage.values[input.NAME];
    const rgb = Array.isArray(value) ? value.slice(0, 3) : [1, 1, 1];
    return '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
  }

  setColor(stage: IsfStage, input: IsfInput, event: Event): void {
    const hex = (event.target as HTMLInputElement).value;
    const previous = stage.values[input.NAME];
    const alpha = Array.isArray(previous) ? (previous[3] ?? 1) : 1;
    const rgb = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
    this.chain.setValue(stage.id, input.NAME, [...rgb, alpha] as IsfValue);
  }

  // ---------- Import de fichiers ISF ----------

  async importFiles(event: Event): Promise<void> {
    const field = event.target as HTMLInputElement;
    const files = [...(field.files ?? [])];
    const imported: string[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        const definition = this.chain.import(await file.text(), file.name);
        imported.push(definition.name);
      } catch (error) {
        failed.push(`${file.name} : ${(error as Error).message}`);
      }
    }
    field.value = ''; // permet de ré-importer le même fichier
    const parts = [];
    if (imported.length) parts.push(`Importé : ${imported.join(', ')}.`);
    if (failed.length) parts.push(`Refusé : ${failed.join(' · ')}`);
    this.importMessage.set(parts.join(' '));
  }
}
