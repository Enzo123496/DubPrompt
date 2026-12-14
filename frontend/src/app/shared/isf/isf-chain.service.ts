import { computed, effect, Injectable, signal } from '@angular/core';
import { defaultValue, IsfDefinition, IsfValue, parseIsf } from './isf';
import { EXAMPLE_CHAIN, ISF_LIBRARY } from './isf-library';
import { BlendMode } from './isf-renderer';

/** Un maillon de la chaîne : un shader, son intensité, son mode de fusion et ses réglages. */
export interface IsfStage {
  id: string;
  shaderId: string;
  enabled: boolean;
  intensity: number;
  blend: BlendMode;
  values: Record<string, IsfValue>;
}

/** Ce qui entre dans la chaîne : l'image de MilkDrop, ou un fond noir (pour les générateurs seuls). */
export type ChainSource = 'milkdrop' | 'black';

const CHAIN_KEY = 'dubprompt.isf.chain';
const IMPORTED_KEY = 'dubprompt.isf.imported';

function load<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // stockage indisponible : l'état reste valable pour cette visite
  }
}

let nextId = Date.now();
const newId = () => `stage-${(nextId++).toString(36)}`;

/**
 * L'état de la chaîne de shaders ISF, partagé entre le panneau de réglages (IsfRack)
 * et le rendu (MilkdropComponent, qui lit la chaîne à chaque image).
 * Tout est gardé dans le navigateur : la chaîne, et les shaders importés.
 */
@Injectable({ providedIn: 'root' })
export class IsfChainService {
  /** Sources des shaders importés par l'utilisateur, par identifiant. */
  private readonly imported = signal<Record<string, string>>(load(IMPORTED_KEY, {}));

  /** Tous les shaders disponibles : la bibliothèque, puis les imports. */
  readonly library = computed<IsfDefinition[]>(() => {
    const builtIn = Object.entries(ISF_LIBRARY).map(([id, source]) => parseIsf(source, id, id));
    const imported = Object.entries(this.imported()).flatMap(([id, source]) => {
      try {
        return [parseIsf(source, id, id.replace(/^import:/, ''))];
      } catch {
        return [];
      }
    });
    return [...builtIn, ...imported];
  });

  readonly stages = signal<IsfStage[]>(load<IsfStage[]>(CHAIN_KEY, []));
  readonly source = signal<ChainSource>(load<ChainSource>(`${CHAIN_KEY}.source`, 'milkdrop'));
  /** Erreurs de compilation, par maillon (remplies par le rendu). */
  readonly errors = signal<Record<string, string>>({});

  constructor() {
    effect(() => save(CHAIN_KEY, this.stages()));
    effect(() => save(`${CHAIN_KEY}.source`, this.source()));
    effect(() => save(IMPORTED_KEY, this.imported()));
  }

  definition(shaderId: string): IsfDefinition | undefined {
    return this.library().find((definition) => definition.id === shaderId);
  }

  add(shaderId: string, changes: Partial<IsfStage> = {}): void {
    const definition = this.definition(shaderId);
    if (!definition) return;
    const values: Record<string, IsfValue> = {};
    for (const input of definition.inputs) {
      const value = defaultValue(input);
      if (value !== undefined) values[input.NAME] = value;
    }
    // Un générateur s'ajoute par-dessus l'image (addition) ; un filtre la remplace (mélange).
    const blend: BlendMode = definition.isFilter ? 'mix' : 'add';
    this.stages.update((stages) => [...stages, { id: newId(), shaderId, enabled: true, intensity: 1, blend, values, ...changes }]);
  }

  remove(id: string): void {
    this.stages.update((stages) => stages.filter((stage) => stage.id !== id));
  }

  /** Déplace un maillon vers le haut (-1) ou le bas (+1) de la chaîne. */
  move(id: string, direction: -1 | 1): void {
    this.stages.update((stages) => {
      const index = stages.findIndex((stage) => stage.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= stages.length) return stages;
      const next = [...stages];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  update(id: string, changes: Partial<IsfStage>): void {
    this.stages.update((stages) => stages.map((stage) => (stage.id === id ? { ...stage, ...changes } : stage)));
  }

  setValue(id: string, name: string, value: IsfValue): void {
    this.stages.update((stages) =>
      stages.map((stage) => (stage.id === id ? { ...stage, values: { ...stage.values, [name]: value } } : stage)),
    );
  }

  clear(): void {
    this.stages.set([]);
  }

  /** Remplace la chaîne par l'exemple : ondes et cercles sur fond noir, traînées, halo. */
  loadExample(): void {
    this.stages.set([]);
    this.source.set('black');
    for (const { shader, intensity, blend } of EXAMPLE_CHAIN) this.add(shader, { intensity, blend });
  }

  /** Importe un fichier ISF (.fs). Lève une erreur lisible si le fichier n'est pas un ISF valide. */
  import(source: string, fileName: string): IsfDefinition {
    const name = fileName.replace(/\.(fs|frag|glsl|txt)$/i, '');
    const id = `import:${name}`;
    const definition = parseIsf(source, id, name);
    this.imported.update((imported) => ({ ...imported, [id]: source }));
    return definition;
  }

  /** Supprime un shader importé, et les maillons qui l'utilisaient. */
  forget(shaderId: string): void {
    this.imported.update(({ [shaderId]: _removed, ...rest }) => rest);
    this.stages.update((stages) => stages.filter((stage) => stage.shaderId !== shaderId));
  }
}
