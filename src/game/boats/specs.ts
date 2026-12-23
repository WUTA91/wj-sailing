export type BoatId = 'optimist' | 'topper' | 'ilca6' | 'ilca7';

export interface RigSpec {
  type: 'sprig' | 'cat' | 'ilca';
  /** Mast position along hull, metres from hull centre (+ is toward stern). */
  mastZ: number;
  /** Mast length above the deck. */
  mastHeight: number;
  /** Height of the boom / tack above the deck. */
  boomHeight: number;
  /** Luff length from tack to head. */
  luff: number;
  /** Foot length (mast to clew). */
  foot: number;
  /** Width of the head board / top of sail. */
  head: number;
  /** Depth of leech roach. */
  roach: number;
  /** Number of battens drawn on the sail. */
  battens: number;
  /** Peak point of the Optimist sprit sail: height above the boom, and distance aft of the mast (m). */
  peakY?: number;
  peakZ?: number;
}

export interface PhysicsSpec {
  /** Mass used in F = ma (hull + crew + rig), kg. */
  mass: number;
  /** Linear + quadratic forward resistance, N/(m/s) and N/(m/s)^2. */
  dragLin: number;
  dragQuad: number;
  /** Lateral resistance provided by hull and board. */
  latLin: number;
  latQuad: number;
  /** Extra forward drag when rudder is hard over. */
  rudderDrag: number;
  /** Peak yaw acceleration at full rudder, rad/s^2. */
  turnPower: number;
  yawDamp: number;
  /** Roll dynamics. */
  rollInertia: number;
  rollDamp: number;
  righting: number;
  crewRighting: number;
  /** Height of centre of effort above centre of lateral resistance. */
  sailCE: number;
  /** Effective above-water drag area, m^2. */
  windage: number;
  /** Maximum boom angle from centreline, radians. */
  maxBoom: number;
  /** Soft cap on heel, radians. */
  heelLimit: number;
}

export interface BoatSpec {
  id: BoatId;
  name: string;
  englishName: string;
  classMark: string;
  tagline: string;
  description: string;
  crewLabel: string;
  rigKind: string;
  dinghyClass: string;
  length: number;
  beam: number;
  hullWeight: number;
  crewWeight: number;
  sailArea: number;
  crewCount: number;
  sailorScale: number;
  difficulty: number; // 1..5
  stats: {
    friendliness: number;
    stability: number;
    speed: number;
    agility: number;
  };
  palette: {
    hull: string;
    hullAccent: string;
    deck: string;
    deckAccent: string;
    gunwale: string;
    sail: string;
    sailAccent: string;
    /** Secondary sail colour (e.g. the blue panels on the Topper sail). */
    sailPanel: string;
    /** Ink colour for the class insignia printed on the sail. */
    sailInk: string;
    mast: string;
    boom: string;
    wetsuit: string;
    wetsuitPanel: string;
    pfd: string;
    pfdAccent: string;
    cap: string;
    hullName: string;
  };
  rig: RigSpec;
  physics: PhysicsSpec;
  camera: {
    chaseDistance: number;
    chaseHeight: number;
    lookAhead: number;
  };
}

export const BOATS: Record<BoatId, BoatSpec> = {
  optimist: {
    id: 'optimist',
    name: 'Optimist',
    englishName: 'OPTIMIST',
    classMark: 'OPTIMIST',
    tagline: '小船长的大课堂',
    description:
      '2.36 米平头小艇，稳得出名的启蒙船。方形船艏、宽甲板，一根斜撑把四角帆的帆顶高高挑起，让孩子也能独自读懂风。',
    crewLabel: '青少年舵手 · 1 人',
    rigKind: 'OP · 斜撑四角帆',
    dinghyClass: '国际 OP 级',
    length: 2.36,
    beam: 1.13,
    hullWeight: 35,
    crewWeight: 42,
    sailArea: 3.5,
    crewCount: 1,
    sailorScale: 0.82,
    difficulty: 1,
    stats: { friendliness: 5, stability: 5, speed: 2, agility: 3 },
    palette: {
      // FAREAST-style white GRP Optimist: white hull, white deck and rolled
      // white gunwale, red buoyancy bags and light aluminium spars.
      hull: '#f1f2ee',
      hullAccent: '#22384f',
      deck: '#e9ebe7',
      deckAccent: '#d3d6d2',
      gunwale: '#dedfd9',
      sail: '#f6f5ef',
      sailAccent: '#1b2a44',
      sailPanel: '#e3e6e7',
      sailInk: '#161d2b',
      mast: '#c6ccd0',
      boom: '#bfc5c9',
      wetsuit: '#101820',
      wetsuitPanel: '#1d394d',
      pfd: '#ff5a1f',
      pfdAccent: '#111820',
      cap: '#e9e2d4',
      hullName: 'OPTIMIST',
    },
    rig: {
      // IODA class-rule geometry: luff 1.73 m, foot 2.13 m (2.08 m here so the
      // clew meets the 2.06 m boom), head 1.24 m, leech 2.80 m, which puts the
      // peak 2.55 m above the boom and 0.93 m aft of the mast. Mast 2.35 m
      // overall, stepped 0.385 m aft of the bow on the foredeck thwart; the
      // throat sits at the masthead (boom 0.265 m above the deck + 1.73 m).
      type: 'sprig',
      mastZ: -0.795,
      mastHeight: 2.0,
      boomHeight: 0.265,
      luff: 1.73,
      foot: 2.08,
      head: 1.24,
      roach: 0,
      battens: 2,
      peakY: 2.554,
      peakZ: 0.93,
    },
    physics: {
      mass: 84,
      dragLin: 8.0,
      dragQuad: 27.0,
      latLin: 210,
      latQuad: 140,
      rudderDrag: 0.3,
      turnPower: 2.0,
      yawDamp: 2.8,
      rollInertia: 32,
      rollDamp: 30,
      righting: 62,
      crewRighting: 520,
      sailCE: 1.95,
      windage: 0.36,
      maxBoom: 1.4,
      heelLimit: 0.6,
    },
    camera: { chaseDistance: 6.4, chaseHeight: 2.8, lookAhead: 2.8 },
  },

  topper: {
    id: 'topper',
    name: 'Topper',
    englishName: 'TOPPER',
    classMark: 'TOPPER',
    tagline: '滚塑船体的全能选手',
    description:
      '3.40 米红色滚塑船体，抗撞、耐久、易于扶正。5.3 平方米单帆兼顾稳度与速度，是俱乐部最可靠的训练与竞赛船。',
    crewLabel: '单人手 · 1 人',
    rigKind: '单帆 · 铝合金桅杆',
    dinghyClass: '国际 Topper 级',
    length: 3.4,
    beam: 1.42,
    hullWeight: 43,
    crewWeight: 62,
    sailArea: 5.3,
    crewCount: 1,
    sailorScale: 0.92,
    difficulty: 2,
    stats: { friendliness: 4, stability: 4, speed: 3, agility: 4 },
    palette: {
      // The classic Topper hull is moulded in bright red polypropylene, deck and all.
      hull: '#c62a2b',
      hullAccent: '#8e1a1c',
      deck: '#b92a29',
      deckAccent: '#7d191b',
      gunwale: '#1b1f22',
      sail: '#f5f3ec',
      sailAccent: '#cf2530',
      sailPanel: '#1d3f9d',
      sailInk: '#111418',
      mast: '#c2c8cc',
      boom: '#a7afb4',
      wetsuit: '#121a20',
      wetsuitPanel: '#28536b',
      pfd: '#ffd23f',
      pfdAccent: '#141a20',
      cap: '#e8e3d8',
      hullName: 'TOPPER',
    },
    rig: {
      type: 'cat',
      mastZ: -0.42,
      mastHeight: 4.72,
      boomHeight: 0.64,
      luff: 4.24,
      foot: 2.47,
      head: 0.16,
      roach: 0.12,
      battens: 3,
    },
    physics: {
      mass: 112,
      dragLin: 9.0,
      dragQuad: 16.5,
      latLin: 380,
      latQuad: 220,
      rudderDrag: 0.38,
      turnPower: 1.62,
      yawDamp: 2.55,
      rollInertia: 58,
      rollDamp: 52,
      righting: 108,
      crewRighting: 760,
      sailCE: 2.34,
      windage: 0.48,
      maxBoom: 1.48,
      heelLimit: 0.68,
    },
    camera: { chaseDistance: 7.9, chaseHeight: 3.45, lookAhead: 3.2 },
  },

  ilca6: {
    id: 'ilca6',
    name: 'ILCA 6',
    englishName: 'ILCA 6',
    classMark: 'ILCA 6',
    tagline: '轻风里的灵巧之翼',
    description:
      '与 ILCA 7 共用 4.70 米船体，换装 5.76 平方米小帆与短下桅。更轻的帆力让它在轻风和中风里都轻盈敏捷。',
    crewLabel: '单人手 · 1 人',
    rigKind: '单帆 · 玻纤桅',
    dinghyClass: '国际 ILCA 6 级',
    length: 4.7,
    beam: 1.34,
    hullWeight: 58,
    crewWeight: 68,
    sailArea: 5.76,
    crewCount: 1,
    sailorScale: 0.95,
    difficulty: 3,
    stats: { friendliness: 3, stability: 3, speed: 4, agility: 4 },
    palette: {
      hull: '#f0f1ec',
      hullAccent: '#b02a36',
      deck: '#e2e5e1',
      deckAccent: '#a52430',
      gunwale: '#1b2228',
      sail: '#f5f3ec',
      sailAccent: '#d0242c',
      sailPanel: '#c8d2d8',
      sailInk: '#c4272f',
      mast: '#c8cdd0',
      boom: '#b4bcc1',
      wetsuit: '#11191f',
      wetsuitPanel: '#7a1f2b',
      pfd: '#e6392f',
      pfdAccent: '#171c21',
      cap: '#ece6d9',
      hullName: 'ILCA 6',
    },
    rig: {
      type: 'ilca',
      mastZ: -0.95,
      mastHeight: 5.68,
      boomHeight: 0.74,
      luff: 5.22,
      foot: 2.52,
      head: 0.17,
      roach: 0.3,
      battens: 3,
    },
    physics: {
      mass: 132,
      dragLin: 10,
      dragQuad: 16.5,
      latLin: 580,
      latQuad: 270,
      rudderDrag: 0.44,
      turnPower: 1.66,
      yawDamp: 2.45,
      rollInertia: 80,
      rollDamp: 70,
      righting: 150,
      crewRighting: 980,
      sailCE: 2.72,
      windage: 0.5,
      maxBoom: 1.47,
      heelLimit: 0.72,
    },
    camera: { chaseDistance: 9.2, chaseHeight: 4.15, lookAhead: 3.8 },
  },

  ilca7: {
    id: 'ilca7',
    name: 'ILCA 7',
    englishName: 'ILCA 7',
    classMark: 'ILCA 7',
    tagline: '奥运级别的纯粹性能',
    description:
      '4.70 米硬舷玻纤船体与 7.06 平方米满帆，前倾的桅杆与全帆条让每一缕风都变成速度。这是最纯粹的奥运单人艇。',
    crewLabel: '单人手 · 1 人',
    rigKind: '单帆 · 玻纤桅',
    dinghyClass: '国际 ILCA 7 级',
    length: 4.7,
    beam: 1.34,
    hullWeight: 58,
    crewWeight: 80,
    sailArea: 7.06,
    crewCount: 1,
    sailorScale: 1.0,
    difficulty: 4,
    stats: { friendliness: 2, stability: 2, speed: 5, agility: 5 },
    palette: {
      hull: '#f4f4ef',
      hullAccent: '#17395c',
      deck: '#e4e7e3',
      deckAccent: '#163553',
      gunwale: '#151c22',
      sail: '#f5f3ec',
      sailAccent: '#c4272f',
      sailPanel: '#c8d2d8',
      sailInk: '#c4272f',
      mast: '#c5cbcf',
      boom: '#aab2b8',
      wetsuit: '#0f171d',
      wetsuitPanel: '#203d56',
      pfd: '#ff7a1a',
      pfdAccent: '#141a1f',
      cap: '#1c5a82',
      hullName: 'ILCA 7',
    },
    rig: {
      type: 'ilca',
      mastZ: -0.95,
      mastHeight: 6.22,
      boomHeight: 0.76,
      luff: 5.88,
      foot: 2.64,
      head: 0.18,
      roach: 0.34,
      battens: 3,
    },
    physics: {
      mass: 140,
      dragLin: 11,
      dragQuad: 16.2,
      latLin: 660,
      latQuad: 290,
      rudderDrag: 0.48,
      turnPower: 1.56,
      yawDamp: 2.4,
      rollInertia: 90,
      rollDamp: 78,
      righting: 168,
      crewRighting: 1180,
      sailCE: 3.0,
      windage: 0.55,
      maxBoom: 1.47,
      heelLimit: 0.74,
    },
    camera: { chaseDistance: 9.7, chaseHeight: 4.4, lookAhead: 4.1 },
  },
};

export const BOAT_ORDER: BoatId[] = ['optimist', 'topper', 'ilca6', 'ilca7'];

export function formatBoatStats(spec: BoatSpec): Array<{ label: string; value: number }> {
  return [
    { label: '入门友好', value: spec.stats.friendliness },
    { label: '稳度', value: spec.stats.stability },
    { label: '速度', value: spec.stats.speed },
    { label: '灵动', value: spec.stats.agility },
  ];
}
