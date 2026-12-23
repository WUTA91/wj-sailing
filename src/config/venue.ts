/**
 * Venue definition. Everything that changes between sailing bases lives here so
 * the future shoreline wiki table can be mapped to one object per venue.
 */
export interface SegmentCollider {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
}

export interface VenueConfig {
  id: string;
  city: string;
  province: string;
  nameCn: string;
  nameEn: string;
  bayCn: string;
  bayEn: string;
  /** Fixed launching shore. */
  startShoreCn: string;
  startShoreEn: string;
  startNo: string;
  /** Boat position at the dock in world metres (x east, z south) and yaw in radians (0 = facing +Z / south). */
  startX: number;
  startZ: number;
  startYaw: number;
  /** Player finger pontoon centre x and its half width. */
  startFingerX: number;
  startFingerHalfWidth: number;
  /** Dock/pontoon layout in local world coordinates. */
  quayFrontZ: number;
  quayTopY: number;
  pontoonTopY: number;
  pontoonBackZ: number;
  pontoonFrontZ: number;
  fingerZoneX: [number, number];
  /** Tide/current set. */
  currentEast: number;
  currentSouth: number;
  /** Free-sail area. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: SegmentCollider[];
  /** Registered shoreline segments shown in the UI. */
  shoreNote: string;
}

export const QINGDAO_VENUE: VenueConfig = {
  id: 'qingdao-olympic-sailing-center',
  city: '青岛',
  province: '山东',
  nameCn: '青岛奥帆中心',
  nameEn: 'QINGDAO OLYMPIC SAILING CENTER',
  bayCn: '浮山湾',
  bayEn: 'FUSHAN BAY',
  startShoreCn: '1 号下水岸线',
  startShoreEn: 'LAUNCH BERTH 01 · A PONTOON',
  startNo: '01',
  startX: 0.25,
  startZ: -5.7,
  startYaw: 0,
  startFingerX: -1.75,
  startFingerHalfWidth: 0.8,
  quayFrontZ: -18.5,
  quayTopY: 1.6,
  pontoonTopY: 0.72,
  pontoonBackZ: -18.2,
  pontoonFrontZ: -12.6,
  fingerZoneX: [-60, 80],
  currentEast: 0.05,
  currentSouth: 0.035,
  bounds: { minX: -1100, maxX: 1100, minZ: -16.2, maxZ: 1200 },
  shoreNote: '浮山湾内湾 · 奥帆中心主码头',
  colliders: [
    // West breakwater.
    { ax: -120, az: -18.5, bx: -104, bz: 16, radius: 4.6 },
    { ax: -104, az: 16, bx: -92, bz: 52, radius: 4.6 },
    { ax: -92, az: 52, bx: -85, bz: 86, radius: 4.6 },
    { ax: -85, az: 86, bx: -82, bz: 114, radius: 5.2 },
    // East breakwater.
    { ax: 130, az: -18.5, bx: 116, bz: 16, radius: 4.6 },
    { ax: 116, az: 16, bx: 104, bz: 52, radius: 4.6 },
    { ax: 104, az: 52, bx: 97, bz: 86, radius: 4.6 },
    { ax: 97, az: 86, bx: 94, bz: 114, radius: 5.2 },
  ],
};

/** Breakwater centre lines, shared by the visual mesh and the colliders. */
export const BREAKWATERS = {
  west: [
    [-120, -18.5],
    [-104, 16],
    [-92, 52],
    [-85, 86],
    [-82, 114],
  ] as Array<[number, number]>,
  east: [
    [130, -18.5],
    [116, 16],
    [104, 52],
    [97, 86],
    [94, 114],
  ] as Array<[number, number]>,
};

/** Moored club dinghies in the surrounding slips. */
export const MOORED_DINGHIES: Array<{ id: string; x: number; z: number; yaw: number; hull?: string; phase: number }> = [
  { id: 'topper', x: -6.0, z: -5.2, yaw: 0.02, hull: '#1a5a80', phase: 0.2 },
  { id: 'optimist', x: -14.0, z: -5.0, yaw: 0.03, hull: '#f0f2f0', phase: 2.6 },
  { id: 'ilca6', x: 11.1, z: -5.8, yaw: -0.02, hull: '#eef0eb', phase: 3.1 },
  { id: 'topper', x: 29.0, z: -5.6, yaw: 0.015, hull: '#b33a2b', phase: 4.5 },
  { id: 'optimist', x: -22.4, z: -5.4, yaw: 0.025, hull: '#f2f1ec', phase: 5.2 },
  { id: 'ilca6', x: 37.4, z: -6.0, yaw: -0.03, hull: '#e9eee9', phase: 0.9 },
];
