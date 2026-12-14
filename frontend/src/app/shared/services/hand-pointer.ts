// Le curseur « main » du mode scène : la pince devient un clic, un glissement ou un réglage
// de curseur sur les éléments de la page. Les navigateurs n'exécutent pas les actions par
// défaut des événements simulés (un <input type=range> ne bouge pas tout seul) : on traite
// donc chaque type d'élément à la main.

/** Les éléments avec lesquels la main peut interagir. */
const INTERACTIVE = 'button, input, select, label, a, [role="slider"], app-xy-pad .pad';

/** Les zones d'interface du mode scène (panneaux, barre du haut) : ailleurs, la pince pilote les effets. */
export const STAGE_UI = '[data-stage-ui]';
/** Le fond plein écran (les visuels) : il est rangé dans un panneau, mais ce n'est pas de l'interface. */
const STAGE_BACKGROUND = '[data-stage-bg]';

/**
 * L'élément d'interface sous le point (x, y), ou null au-dessus du fond.
 * Le fond est dans la carte « Visuels » : un élément ne compte comme interface
 * que si sa zone d'interface la plus proche est à l'intérieur du fond (les boutons
 * de la scène), ou s'il n'est pas dans le fond du tout.
 */
function uiElementAt(x: number, y: number): Element | null {
  const element = document.elementFromPoint(x, y);
  const ui = element?.closest(STAGE_UI);
  if (!element || !ui) return null;
  const background = element.closest(STAGE_BACKGROUND);
  return !background || background.contains(ui) ? element : null;
}

/** Identifiant des événements simulés (différent de la souris et des doigts réels). */
const POINTER_ID = 4242;

/**
 * Où apparaît un point de la caméra (coordonnées 0 à 1) sur un écran de `width` × `height`,
 * quand la vidéo est affichée en `object-fit: cover` et en miroir.
 * Avec « cover », la vidéo est agrandie jusqu'à remplir l'écran et les bords qui dépassent sont coupés.
 */
export function cameraToScreen(
  point: { x: number; y: number },
  video: { width: number; height: number },
  screen: { width: number; height: number },
): { x: number; y: number } {
  const scale = Math.max(screen.width / video.width, screen.height / video.height);
  const offsetX = (screen.width - video.width * scale) / 2;
  const offsetY = (screen.height - video.height * scale) / 2;
  return { x: offsetX + (1 - point.x) * video.width * scale, y: offsetY + point.y * video.height * scale };
}

/** Valeur d'un curseur (range) quand on le saisit à l'abscisse `x`, arrondie à son pas. */
export function rangeValueAt(x: number, left: number, width: number, min: number, max: number, step: number): number {
  const ratio = Math.min(1, Math.max(0, (x - left) / (width || 1)));
  const raw = min + ratio * (max - min);
  const stepped = step > 0 ? Math.round((raw - min) / step) * step + min : raw;
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(6));
}

/**
 * Agrandit les mouvements de la main autour du centre de l'écran (`gain` > 1) :
 * on atteint les bords (la barre du haut…) sans sortir la main du cadre de la caméra,
 * là où la détection marche moins bien. Le résultat reste dans l'écran.
 */
export function amplify(point: { x: number; y: number }, screen: { width: number; height: number }, gain: number): { x: number; y: number } {
  const clamp = (value: number, max: number) => Math.min(max - 2, Math.max(2, value));
  return {
    x: clamp(screen.width / 2 + (point.x - screen.width / 2) * gain, screen.width),
    y: clamp(screen.height / 2 + (point.y - screen.height / 2) * gain, screen.height),
  };
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Distance d'un point à un rectangle (0 s'il est dedans). */
export function distanceToBox(x: number, y: number, box: Box): number {
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return Math.hypot(dx, dy);
}

/** L'indice du rectangle le plus proche à moins de `radius` pixels, ou -1 (« aimant » du curseur). */
export function nearestBox(x: number, y: number, boxes: Box[], radius: number): number {
  let best = -1;
  let bestDistance = radius;
  boxes.forEach((box, index) => {
    const distance = distanceToBox(x, y, box);
    if (distance <= bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

/** Portée de l'aimant : plus grande dans la barre du haut, où les boutons sont serrés. */
const MAGNET = 28;
const MAGNET_NAV = 56;
/** Au-delà de ce déplacement pendant la pince, on considère qu'on a glissé, pas cliqué. */
const CLICK_TOLERANCE = 90;
/** Clic par maintien dans la barre du haut : temps à rester sur un bouton. */
export const DWELL_MS = 700;

/** Avancement du clic par maintien (0 à 1) après `elapsed` ms sur le même bouton. */
export function dwellProgress(elapsed: number, duration = DWELL_MS): number {
  return Math.min(1, Math.max(0, elapsed / duration));
}

export class HandPointer {
  private pressed?: { target: Element; clickable: Element | null; range: HTMLInputElement | null; x: number; y: number };
  private hovered: Element | null = null;
  /** Clic par maintien : depuis quand le bouton est survolé, et s'il a déjà été cliqué. */
  private hoverSince = 0;
  private dwellFired = false;

  /** Le point (x, y) de l'écran est-il sur un panneau ou la barre du mode scène ? */
  isOverUi(x: number, y: number): boolean {
    return !!uiElementAt(x, y);
  }

  /** Un élément est-il surligné (donc prêt à être saisi par la pince) ? */
  hasTarget(): boolean {
    return !!this.hovered?.isConnected;
  }

  /**
   * Survol : on surligne l'élément que la main va attraper.
   * Si la main n'est pas pile sur un élément, un « aimant » choisit le plus proche
   * (plus loin dans la barre du haut). L'élément surligné reste choisi tant que la main
   * reste près de lui : il ne clignote pas d'un bouton à l'autre.
   */
  hover(x: number, y: number): void {
    const clickable = this.targetAt(x, y);
    if (clickable === this.hovered) return;
    this.hovered?.classList.remove('hand-hover');
    clickable?.classList.add('hand-hover');
    this.hovered = clickable;
    this.resetDwell();
  }

  /**
   * Clic par maintien, seulement dans la barre du haut (et son menu déroulant) :
   * rester sur un bouton DWELL_MS ms le clique, sans pincer. Un seul clic par survol :
   * il faut quitter le bouton pour le recliquer. Renvoie l'avancement (0 à 1) pour l'anneau.
   */
  dwell(now: number): number {
    const target = this.hovered;
    const eligible =
      target?.isConnected &&
      target instanceof HTMLButtonElement &&
      !target.disabled &&
      !!target.closest('[data-stage-nav]') &&
      !target.hasAttribute('data-no-dwell');
    if (!eligible) {
      return 0;
    }
    if (this.dwellFired) return 0;
    if (!this.hoverSince) this.hoverSince = now;
    const progress = dwellProgress(now - this.hoverSince);
    if (progress >= 1) {
      this.dwellFired = true;
      target.click();
      return 0;
    }
    return progress;
  }

  /** La pince (ou un changement de cible) remet le compte à zéro. */
  resetDwell(): void {
    this.hoverSince = 0;
    this.dwellFired = false;
  }

  /** La pince saisit l'élément surligné (celui choisi juste avant de fermer les doigts). */
  press(x: number, y: number): void {
    const target = this.hovered ?? this.targetAt(x, y) ?? document.elementFromPoint(x, y);
    if (!target) return;
    const clickable = target.closest(INTERACTIVE);
    const range = clickable instanceof HTMLInputElement && clickable.type === 'range' ? clickable : null;
    this.pressed = { target, clickable, range, x, y };
    clickable?.classList.add('hand-press');

    if (range) {
      this.setRange(range, x);
      return;
    }
    if (clickable instanceof HTMLInputElement && clickable.type === 'text') clickable.focus();
    this.dispatch(target, 'pointerdown', x, y);
    this.dispatch(target, 'mousedown', x, y);
  }

  /** La main bouge, pince fermée : glissement (bouton rotatif, pad XY, curseur…). */
  move(x: number, y: number): void {
    if (!this.pressed) return;
    if (this.pressed.range) this.setRange(this.pressed.range, x);
    // Comme une capture de pointeur : le mouvement va à l'élément saisi, même si la main en sort.
    else this.dispatch(this.pressed.target, 'pointermove', x, y);
  }

  release(x: number, y: number): void {
    const pressed = this.pressed;
    this.pressed = undefined;
    if (!pressed) return;
    pressed.clickable?.classList.remove('hand-press');
    if (pressed.range) {
      pressed.range.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    this.dispatch(pressed.target, 'pointerup', x, y);
    this.dispatch(pressed.target, 'mouseup', x, y);

    // Clic si on relâche sur l'élément, ou sans avoir vraiment bougé : fermer et rouvrir
    // les doigts déplace un peu le point de pince, ça ne doit pas annuler le clic.
    const clickable = pressed.clickable;
    if (!clickable) return;
    const under = document.elementFromPoint(x, y);
    const stillOver = !!under && (clickable === under || clickable.contains(under));
    if (!stillOver && Math.hypot(x - pressed.x, y - pressed.y) > CLICK_TOLERANCE) return;
    if (clickable instanceof HTMLSelectElement) this.nextOption(clickable);
    else if (clickable instanceof HTMLElement && !(clickable instanceof HTMLInputElement && clickable.type === 'text')) clickable.click();
  }

  /** Fin du suivi (main perdue, caméra coupée) : on relâche proprement. */
  cancel(): void {
    if (this.pressed) {
      const { x, y } = this.lastPoint;
      this.release(x, y);
    }
    this.hovered?.classList.remove('hand-hover');
    this.hovered = null;
  }

  private lastPoint = { x: 0, y: 0 };

  /** L'élément visé : celui sous la main, sinon le plus proche (aimant), sinon rien. */
  private targetAt(x: number, y: number): Element | null {
    const direct = uiElementAt(x, y)?.closest(INTERACTIVE);
    if (direct) return direct;

    const nav = document.querySelector('[data-stage-nav]');
    const box = (element: Element): Box => element.getBoundingClientRect();
    const radius = (element: Element) => (nav?.contains(element) ? MAGNET_NAV : MAGNET);

    // L'élément déjà surligné reste choisi tant qu'on reste près de lui.
    if (this.hovered?.isConnected && distanceToBox(x, y, box(this.hovered)) <= radius(this.hovered) + 16) return this.hovered;

    const candidates = [...document.querySelectorAll(STAGE_UI)]
      .flatMap((zone) => [...zone.querySelectorAll(INTERACTIVE)])
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && !element.closest(STAGE_BACKGROUND);
      });
    const navItems = candidates.filter((element) => nav?.contains(element));
    // Dans la barre du haut, aimant large ; ailleurs, plus serré.
    let index = nearestBox(x, y, navItems.map(box), MAGNET_NAV);
    if (index >= 0) return navItems[index];
    const others = candidates.filter((element) => !nav?.contains(element));
    index = nearestBox(x, y, others.map(box), MAGNET);
    return index >= 0 ? others[index] : null;
  }

  private dispatch(target: Element, type: string, x: number, y: number): void {
    this.lastPoint = { x, y };
    const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: type.endsWith('up') ? 0 : 1 };
    const event = type.startsWith('pointer')
      ? new PointerEvent(type, { ...init, pointerId: POINTER_ID, pointerType: 'touch', isPrimary: true })
      : new MouseEvent(type, init);
    target.dispatchEvent(event);
  }

  private setRange(range: HTMLInputElement, x: number): void {
    this.lastPoint = { x, y: this.lastPoint.y };
    const box = range.getBoundingClientRect();
    const min = Number(range.min || 0);
    const max = Number(range.max || 100);
    const step = range.step === 'any' ? 0 : Number(range.step || 1);
    const value = rangeValueAt(x, box.left, box.width, min, max, step);
    if (Number(range.value) === value) return;
    range.value = String(value);
    range.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Un menu déroulant ne peut pas s'ouvrir par un clic simulé : chaque pince passe au choix suivant. */
  private nextOption(select: HTMLSelectElement): void {
    if (!select.options.length) return;
    select.selectedIndex = (select.selectedIndex + 1) % select.options.length;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

/**
 * Capture du pointeur (le glissement continue même si on sort de l'élément).
 * Les pointeurs simulés par la main n'existent pas pour le navigateur : la capture
 * échoue, et c'est HandPointer qui envoie lui-même la suite des mouvements à l'élément.
 */
export function capturePointer(event: PointerEvent): void {
  try {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  } catch {
    // pointeur simulé par la main : rien à faire
  }
}
