import { amplify, cameraToScreen, distanceToBox, dwellProgress, DWELL_MS, nearestBox, rangeValueAt } from './hand-pointer';

describe('hand-pointer', () => {
  it("place un point de la caméra sur l'écran, en miroir", () => {
    const same = { width: 1600, height: 900 };
    expect(cameraToScreen({ x: 0.25, y: 0.5 }, { width: 1280, height: 720 }, same)).toEqual({ x: 1200, y: 450 });
  });

  it('tient compte des bords coupés quand la vidéo remplit un écran de forme différente', () => {
    // Vidéo 4:3 sur écran 16:9 : agrandie à 1600 × 1200, 150 px coupés en haut et en bas.
    const point = cameraToScreen({ x: 0.5, y: 0.5 }, { width: 640, height: 480 }, { width: 1600, height: 900 });
    expect(point).toEqual({ x: 800, y: 450 });
    expect(cameraToScreen({ x: 1, y: 0 }, { width: 640, height: 480 }, { width: 1600, height: 900 })).toEqual({ x: 0, y: -150 });
  });

  it("donne la valeur d'un curseur selon la position de la main, arrondie au pas", () => {
    expect(rangeValueAt(150, 100, 200, 0, 1, 0.05)).toBe(0.25);
    expect(rangeValueAt(0, 100, 200, 60, 180, 1)).toBe(60);
    expect(rangeValueAt(999, 100, 200, 60, 180, 1)).toBe(180);
    expect(rangeValueAt(201, 100, 200, 0, 10, 0)).toBeCloseTo(5.05, 5);
  });

  it('agrandit les mouvements autour du centre pour atteindre les bords, sans sortir de l\'écran', () => {
    const screen = { width: 1000, height: 800 };
    expect(amplify({ x: 500, y: 400 }, screen, 1.25)).toEqual({ x: 500, y: 400 });
    expect(amplify({ x: 900, y: 100 }, screen, 1.25)).toEqual({ x: 998, y: 25 });
  });

  it("choisit le bouton le plus proche à portée de l'aimant", () => {
    const boxes = [
      { left: 0, top: 0, right: 40, bottom: 40 },
      { left: 100, top: 0, right: 140, bottom: 40 },
    ];
    expect(distanceToBox(20, 20, boxes[0])).toBe(0);
    expect(distanceToBox(70, 20, boxes[0])).toBe(30);
    expect(nearestBox(80, 20, boxes, 50)).toBe(1);
    expect(nearestBox(70, 300, boxes, 50)).toBe(-1);
  });

  it('remplit le clic par maintien en DWELL_MS millisecondes', () => {
    expect(dwellProgress(0)).toBe(0);
    expect(dwellProgress(DWELL_MS / 2)).toBe(0.5);
    expect(dwellProgress(DWELL_MS * 3)).toBe(1);
  });
});
