import type { Env, Rgb } from './env';

export type { Rgb };

/**
 * The city's colours. BASE is the city at midday; `derive` relights it for a moment in time by multiplying every
 * surface by the ambient light and switching on whatever glows. So day and night are the same city.
 */
export interface Palette {
  /** City lights, 0 (off) to 1 (fully on). */
  lights: number;
  far: Rgb;
  farWindow: Rgb;
  walls: Rgb[];
  glass: Rgb[];
  /** Lit windows: sun glints by day, warm rooms at night. */
  windowLit: Rgb[];
  windowDark: Rgb;
  roof: Rgb;
  metalDark: Rgb;
  wood: Rgb;
  granite: Rgb;
  limestone: Rgb;
  /** A floodlit landmark, and a tower crown, at their current brightness. */
  floodlit: Rgb;
  crown: Rgb;
  burntOrange: Rgb;
  signs: Rgb[];
  /** The same signs at full neon brightness, for glow. */
  neon: Rgb[];
  sidewalk: Rgb;
  seam: Rgb;
  curb: Rgb;
  road: Rgb;
  roadSpeck: Rgb;
  roadLine: Rgb;
  crosswalk: Rgb;
  pole: Rgb;
  lamp: Rgb;
  glow: Rgb;
  leaves: Rgb[];
  trunk: Rgb;
  snow: Rgb;
  cloud: Rgb;
  cloudShade: Rgb;
  rain: Rgb;
  bird: Rgb;
  skins: Rgb[];
  hairs: Rgb[];
  shirts: Rgb[];
  pants: Rgb[];
  shoes: Rgb;
  eyeDark: Rgb;
  metals: Rgb[];
  eye: Rgb;
  beacon: Rgb;
  cars: Rgb[];
  carGlass: Rgb;
  tire: Rgb;
  rim: Rgb;
  headlight: Rgb;
  taillight: Rgb;
  parcel: Rgb;
  /** Speech bubbles read the same at any hour. */
  ink: Rgb;
  paper: Rgb;
}

const BASE = {
  far: [150, 166, 192],
  farWindow: [176, 190, 212],
  walls: [
    [198, 150, 124],
    [170, 178, 196],
    [214, 196, 168],
    [160, 158, 166],
    [186, 128, 108],
  ],
  glass: [
    [112, 158, 204],
    [130, 174, 216],
    [84, 122, 160],
    [100, 140, 178],
    [120, 176, 186],
    [138, 192, 200],
  ],
  glint: [
    [156, 196, 232],
    [186, 216, 240],
    [222, 236, 248],
  ],
  windowDark: [72, 90, 118],
  roof: [150, 146, 146],
  metalDark: [84, 86, 96],
  wood: [150, 108, 76],
  granite: [222, 168, 150],
  limestone: [226, 212, 182],
  signs: [
    [226, 72, 96],
    [40, 150, 204],
    [236, 164, 40],
    [84, 176, 96],
    [191, 87, 0],
  ],
  sidewalk: [206, 200, 190],
  seam: [186, 180, 170],
  curb: [160, 156, 150],
  road: [112, 112, 120],
  roadSpeck: [104, 104, 112],
  roadLine: [248, 226, 150],
  crosswalk: [232, 230, 224],
  pole: [96, 100, 108],
  leaves: [
    [86, 150, 84],
    [112, 174, 96],
    [66, 126, 76],
  ],
  trunk: [122, 92, 66],
  snow: [244, 247, 252],
  skins: [
    [244, 204, 166],
    [218, 166, 122],
    [168, 112, 80],
    [114, 76, 54],
  ],
  hairs: [
    [40, 32, 28],
    [100, 64, 38],
    [212, 168, 96],
    [166, 68, 40],
    [190, 190, 196],
    [72, 86, 164],
  ],
  shirts: [
    [226, 84, 46],
    [62, 120, 206],
    [80, 164, 98],
    [232, 186, 60],
    [160, 92, 188],
    [236, 232, 224],
    [40, 158, 152],
    [208, 56, 80],
  ],
  pants: [
    [56, 70, 112],
    [70, 70, 80],
    [130, 104, 78],
    [40, 44, 62],
    [104, 62, 62],
  ],
  shoes: [34, 32, 34],
  eyeDark: [30, 28, 30],
  metals: [
    [160, 172, 186],
    [202, 208, 214],
    [128, 140, 156],
    [182, 166, 142],
    [234, 234, 230],
  ],
  cars: [
    [206, 64, 46],
    [60, 104, 186],
    [226, 222, 214],
    [80, 82, 92],
    [232, 180, 52],
    [74, 154, 108],
  ],
  carGlass: [128, 164, 196],
  tire: [30, 30, 34],
  rim: [156, 156, 162],
  parcel: [186, 142, 92],
} satisfies Record<string, Rgb | Rgb[]>;

const WARM: Rgb[] = [
  [214, 150, 74],
  [240, 188, 104],
  [252, 220, 152],
];

export const shade = (c: Rgb, k: number): Rgb => [
  Math.min(255, c[0] * k) | 0,
  Math.min(255, c[1] * k) | 0,
  Math.min(255, c[2] * k) | 0,
];

export const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  (a[0] + (b[0] - a[0]) * k) | 0,
  (a[1] + (b[1] - a[1]) * k) | 0,
  (a[2] + (b[2] - a[2]) * k) | 0,
];

export function derive(env: Env): Palette {
  const L = env.lights;
  const lit = (c: Rgb): Rgb => [
    Math.min(255, c[0] * env.ambient[0]) | 0,
    Math.min(255, c[1] * env.ambient[1]) | 0,
    Math.min(255, c[2] * env.ambient[2]) | 0,
  ];
  const all = (list: Rgb[]) => list.map(lit);
  // Distant buildings fade into whatever the sky is doing.
  const haze = env.weather === 'fog' ? 0.75 : env.weather === 'clear' ? 0.3 : 0.5;
  const stormy = env.weather === 'storm' ? 0.5 : env.weather === 'rain' ? 0.72 : env.weather === 'drizzle' ? 0.85 : 1;
  const cloud = shade(mix(lit([255, 255, 255]), env.skyHorizon, env.alt < 8 ? 0.35 : 0.08), stormy);

  return {
    lights: L,
    far: mix(lit(BASE.far), env.skyHorizon, haze),
    farWindow: mix(mix(lit(BASE.farWindow), env.skyHorizon, haze), WARM[0], L * 0.7),
    walls: all(BASE.walls),
    glass: all(BASE.glass),
    windowLit: BASE.glint.map((c, i) => mix(lit(c), WARM[i], L)),
    windowDark: lit(BASE.windowDark),
    roof: lit(BASE.roof),
    metalDark: lit(BASE.metalDark),
    wood: lit(BASE.wood),
    granite: lit(BASE.granite),
    limestone: lit(BASE.limestone),
    floodlit: mix(lit(BASE.granite), [255, 214, 176], L * 0.8),
    crown: mix(lit(BASE.glint[2]), [236, 244, 255], L * 0.85),
    burntOrange: mix(lit(BASE.limestone), [255, 140, 40], L * 0.85),
    signs: BASE.signs.map((c) => mix(lit(c), c, L * 0.8)),
    neon: BASE.signs.map((c) => mix(c, [255, 255, 255], 0.25)),
    sidewalk: lit(BASE.sidewalk),
    seam: lit(BASE.seam),
    curb: lit(BASE.curb),
    road: lit(BASE.road),
    roadSpeck: lit(BASE.roadSpeck),
    roadLine: lit(BASE.roadLine),
    crosswalk: lit(BASE.crosswalk),
    pole: lit(BASE.pole),
    lamp: mix(lit([214, 214, 214]), [255, 230, 170], L),
    glow: [255, 214, 140],
    leaves: all(BASE.leaves),
    trunk: lit(BASE.trunk),
    snow: lit(BASE.snow),
    cloud,
    cloudShade: shade(cloud, 0.86),
    rain: mix(lit([190, 214, 240]), [255, 255, 255], 0.2),
    bird: lit([70, 70, 78]),
    skins: all(BASE.skins),
    hairs: all(BASE.hairs),
    shirts: all(BASE.shirts),
    pants: all(BASE.pants),
    shoes: lit(BASE.shoes),
    eyeDark: lit(BASE.eyeDark),
    metals: all(BASE.metals),
    eye: mix(lit([0, 190, 200]), [110, 236, 232], Math.max(L, 0.4)),
    beacon: mix(lit([232, 60, 40]), [255, 84, 60], Math.max(L, 0.5)),
    cars: all(BASE.cars),
    carGlass: lit(BASE.carGlass),
    tire: lit(BASE.tire),
    rim: lit(BASE.rim),
    headlight: mix(lit([250, 240, 200]), [255, 240, 180], Math.max(L, 0.3)),
    taillight: mix(lit([220, 44, 36]), [240, 52, 50], Math.max(L, 0.3)),
    parcel: lit(BASE.parcel),
    ink: [255, 255, 255],
    paper: [34, 33, 36],
  };
}
