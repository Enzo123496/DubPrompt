import { classify, extendedFingers, HandActions, HandMapper, isPointingUp, isShaka, pinchPoint, pinchRatio, Point } from './hand-gestures';

/**
 * Mains de test, en coordonnées d'image (y vers le bas). Le poignet est en bas,
 * les bases des doigts au-dessus ; seuls les bouts et les articulations changent.
 */
function hand(tips: 'open' | 'fist' | 'pinch' | 'shaka' | 'horns' | 'pinkyOnly' | 'point', shiftY = 0): Point[] {
  const p = (x: number, y: number) => ({ x, y: y + shiftY });
  const points: Point[] = Array.from({ length: 21 }, () => p(0.5, 0.9));
  points[0] = p(0.5, 0.9); // poignet
  // bases des doigts
  points[5] = p(0.42, 0.7);
  points[9] = p(0.5, 0.68);
  points[13] = p(0.57, 0.7);
  points[17] = p(0.63, 0.72);
  // articulations (PIP) et bouts : tendus = loin du poignet, repliés = près
  const fingers = [
    [6, 8, 0.42],
    [10, 12, 0.5],
    [14, 16, 0.57],
    [18, 20, 0.63],
  ];
  for (const [joint, tip, x] of fingers) {
    points[joint] = p(x, tips === 'fist' ? 0.66 : 0.6);
    points[tip] = p(x, tips === 'fist' ? 0.78 : 0.45);
  }
  points[4] = tips === 'fist' ? p(0.47, 0.74) : p(0.28, 0.7); // bout du pouce
  if (tips === 'pinch') {
    points[6] = p(0.4, 0.6);
    points[8] = p(0.37, 0.56);
    points[4] = p(0.36, 0.55);
  }
  // Signes à un ou deux doigts : on replie d'abord majeur et annulaire.
  if (tips === 'shaka' || tips === 'horns' || tips === 'pinkyOnly') {
    points[10] = p(0.5, 0.66);
    points[12] = p(0.5, 0.78);
    points[14] = p(0.57, 0.66);
    points[16] = p(0.57, 0.78);
    points[4] = p(0.52, 0.74); // pouce rentré
  }
  if (tips === 'shaka' || tips === 'pinkyOnly') {
    points[6] = p(0.42, 0.66); // index replié aussi
    points[8] = p(0.42, 0.78);
  }
  if (tips === 'shaka') points[4] = p(0.22, 0.68); // pouce écarté sur le côté
  if (tips === 'point') {
    // index seul tendu vers le haut : majeur, annulaire et auriculaire repliés, pouce rentré
    for (const [joint, tip, x] of [[10, 12, 0.5], [14, 16, 0.57], [18, 20, 0.63]] as const) {
      points[joint] = p(x, 0.66);
      points[tip] = p(x, 0.78);
    }
    points[4] = p(0.52, 0.74);
  }
  return points;
}

function recorder() {
  const calls: string[] = [];
  const actions: HandActions = {
    xy: (x, y) => calls.push(`xy ${x.toFixed(2)} ${y.toFixed(2)}`),
    xyRelease: () => calls.push('xyRelease'),
    cutStart: () => calls.push('cutStart'),
    cutEnd: () => calls.push('cutEnd'),
    sirenStart: () => calls.push('sirenStart'),
    sirenStop: () => calls.push('sirenStop'),
    buildStart: () => calls.push('buildStart'),
    buildEnd: () => calls.push('buildEnd'),
  };
  return { calls, actions };
}

describe('hand-gestures', () => {
  it('compte les doigts tendus et reconnaît main ouverte, poing et pince', () => {
    expect(extendedFingers(hand('open'))).toBe(4);
    expect(extendedFingers(hand('fist'))).toBe(0);
    expect(classify(hand('open'))).toBe('open');
    expect(classify(hand('fist'))).toBe('fist');
    expect(classify(hand('pinch'))).toBe('pinch');
  });

  it('garde la pince un peu plus longtemps une fois commencée (hystérésis)', () => {
    const almost = hand('pinch');
    almost[4] = { x: 0.37 - 0.22 * 0.45, y: 0.56 }; // écart = 0,45 × la taille de la main
    expect(pinchRatio(almost)).toBeCloseTo(0.45, 2);
    expect(classify(almost, false)).not.toBe('pinch');
    expect(classify(almost, true)).toBe('pinch');
  });

  it('donne le point de pince comme dans un miroir', () => {
    const point = pinchPoint(hand('pinch'));
    expect(point.x).toBeCloseTo(1 - 0.365, 3);
    expect(point.y).toBeCloseTo(0.555, 3);
  });

  it('pilote le pad XY tant que la main pince, puis le relâche', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions, 1);
    mapper.update([hand('pinch')]);
    mapper.update([hand('open')]);
    expect(calls).toEqual(['xy 0.27 0.44', 'xyRelease']);
  });

  it('coupe sur un poing tenu quelques images, et relâche quand la main se rouvre', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    for (let i = 0; i < 3; i++) mapper.update([hand('fist')]);
    expect(calls).toEqual([]); // trop court : pas de faux départ
    mapper.update([hand('fist')]);
    expect(calls).toEqual(['cutStart']);
    for (let i = 0; i < 4; i++) mapper.update([hand('open')]);
    expect(calls).toEqual(['cutStart', 'cutEnd']);
  });

  it('reconnaît l index pointé vers le haut, et pas les gestes qui lui ressemblent', () => {
    expect(isPointingUp(hand('point'))).toBe(true);
    expect(classify(hand('point'))).toBe('point');
    expect(isPointingUp(hand('point').map((p) => ({ x: p.x, y: 1 - p.y })))).toBe(false); // index vers le bas
    expect(isPointingUp(hand('open'))).toBe(false);
    expect(isPointingUp(hand('fist'))).toBe(false);
    expect(isPointingUp(hand('shaka'))).toBe(false);
  });

  it('lance la sirène quand les deux index pointent vers le haut', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    const both = () => [hand('point'), hand('point')];
    for (let i = 0; i < 2; i++) mapper.update(both());
    expect(calls).toEqual([]); // une image parasite ne suffit pas
    mapper.update(both());
    expect(calls).toEqual(['sirenStart']);
    mapper.releaseAll();
    expect(calls).toEqual(['sirenStart', 'sirenStop']);
  });

  it('ne lance pas la sirène avec deux mains ouvertes, ni avec un seul index', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    for (let i = 0; i < 10; i++) mapper.update([hand('open'), hand('open')]);
    for (let i = 0; i < 10; i++) mapper.update([hand('point'), hand('open')]);
    for (let i = 0; i < 10; i++) mapper.update([hand('point')]);
    expect(calls).toEqual([]);
  });

  it('lance la sirène même si MediaPipe perd une main de temps en temps', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    const both = () => [hand('point'), hand('point')];
    const one = () => [hand('point')];
    for (const frame of [both, one, both, one, both]) mapper.update(frame());
    expect(calls).toEqual(['sirenStart']);
  });

  it('garde la sirène pendant quelques images ratées, puis l arrête', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    for (let i = 0; i < 3; i++) mapper.update([hand('point'), hand('point')]);
    for (let i = 0; i < 7; i++) mapper.update([hand('point')]);
    expect(calls).toEqual(['sirenStart']);
    mapper.update([hand('open'), hand('open')]);
    expect(calls).toEqual(['sirenStart', 'sirenStop']);
  });

  it('reconnaît le signe 🤙, et pas les gestes qui lui ressemblent', () => {
    expect(isShaka(hand('shaka'))).toBe(true);
    expect(classify(hand('shaka'))).toBe('shaka');
    expect(isShaka(hand('pinkyOnly'))).toBe(false); // petit doigt levé mais pouce rentré
    expect(isShaka(hand('horns'))).toBe(false); // cornes 🤘 : l'index est tendu
    expect(isShaka(hand('open'))).toBe(false);
    expect(isShaka(hand('fist'))).toBe(false);
  });

  it('tient la montée tant que le signe 🤙 est fait, et lâche le drop quand la main le défait', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    for (let i = 0; i < 3; i++) mapper.update([hand('shaka')]);
    expect(calls).toEqual([]); // trop court : pas de faux départ
    const state = mapper.update([hand('shaka')]);
    expect(calls).toEqual(['buildStart']);
    expect(state.build).toBe(true);
    for (let i = 0; i < 40; i++) mapper.update([hand('shaka')]);
    expect(calls).toEqual(['buildStart']); // on peut tenir aussi longtemps qu'on veut
    for (let i = 0; i < 3; i++) mapper.update([hand('open')]);
    expect(calls).toEqual(['buildStart']); // un raté de détection ne déclenche pas le drop
    mapper.update([hand('open')]);
    expect(calls).toEqual(['buildStart', 'buildEnd']); // signe défait : drop
  });

  it('lâche le drop quand la main sort de l image', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    for (let i = 0; i < 4; i++) mapper.update([hand('shaka')]);
    for (let i = 0; i < 4; i++) mapper.update([]);
    expect(calls).toEqual(['buildStart', 'buildEnd']);
  });

  it('ignore un geste désactivé', () => {
    const { calls, actions } = recorder();
    const mapper = new HandMapper(actions);
    for (let i = 0; i < 6; i++) mapper.update([hand('fist')], { grab: true, cut: false, siren: true, build: true });
    for (let i = 0; i < 6; i++) mapper.update([hand('shaka')], { grab: true, cut: true, siren: true, build: false });
    expect(calls).toEqual([]);
  });
});
