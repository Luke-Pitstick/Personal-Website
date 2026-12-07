export type Rgb = [number, number, number];

export interface Palette {
  /** Page background: every tile is mixed toward it, and content dims the scene toward it. */
  bg: Rgb;
  /** Glyph ink, etched on top of tiles. */
  ink: Rgb;
  /** How strongly a glyph leans from its tile colour toward the ink. */
  inkMix: number;
  /** How much of a tile's own colour shows, the rest being background. */
  tileMix: number;
  far: Rgb;
  farLit: Rgb;
  walls: Rgb[];
  windowLit: Rgb[];
  windowDark: Rgb;
  /** Share of windows that start lit. */
  litShare: number;
  roof: Rgb;
  sidewalk: Rgb;
  curb: Rgb;
  road: Rgb;
  lane: Rgb;
  sky: Rgb;
  /** Stars at night, clouds by day. */
  night: boolean;
  skins: Rgb[];
  hair: Rgb[];
  shirts: Rgb[];
  pants: Rgb[];
  metal: Rgb[];
  eye: Rgb;
  beacon: Rgb;
  cars: Rgb[];
  glass: Rgb;
  headlight: Rgb;
  taillight: Rgb;
}

export const DARK: Palette = {
  bg: [26, 25, 23],
  ink: [255, 247, 240],
  inkMix: 0.42,
  tileMix: 0.9,
  far: [40, 39, 42],
  farLit: [112, 92, 64],
  walls: [
    [58, 57, 63],
    [66, 61, 60],
    [52, 55, 63],
    [72, 68, 74],
    [60, 64, 62],
  ],
  windowLit: [
    [206, 140, 64],
    [232, 172, 88],
    [248, 206, 136],
  ],
  windowDark: [34, 34, 39],
  litShare: 0.42,
  roof: [84, 80, 84],
  sidewalk: [56, 54, 52],
  curb: [92, 88, 84],
  road: [36, 35, 34],
  lane: [190, 176, 120],
  sky: [255, 247, 240],
  night: true,
  skins: [
    [240, 204, 172],
    [214, 166, 126],
    [168, 116, 84],
    [116, 78, 56],
  ],
  hair: [
    [40, 32, 28],
    [92, 60, 36],
    [200, 160, 96],
    [160, 70, 40],
    [210, 210, 214],
  ],
  shirts: [
    [232, 96, 56],
    [96, 150, 220],
    [122, 190, 122],
    [232, 200, 92],
    [188, 122, 204],
    [226, 222, 214],
    [80, 190, 184],
  ],
  pants: [
    [70, 82, 116],
    [62, 62, 68],
    [124, 104, 82],
    [44, 48, 64],
  ],
  metal: [
    [150, 160, 172],
    [196, 200, 206],
    [124, 134, 146],
    [176, 166, 150],
  ],
  eye: [110, 232, 230],
  beacon: [255, 92, 64],
  cars: [
    [204, 72, 52],
    [82, 122, 194],
    [222, 214, 204],
    [94, 94, 102],
    [232, 182, 62],
  ],
  glass: [70, 96, 120],
  headlight: [255, 236, 170],
  taillight: [240, 60, 50],
};

/** Paper page: pale washes of each colour with dark glyphs etched on top. */
export const LIGHT: Palette = {
  bg: [245, 244, 241],
  ink: [38, 37, 35],
  inkMix: 0.45,
  tileMix: 0.62,
  far: [222, 220, 215],
  farLit: [196, 200, 208],
  walls: [
    [176, 172, 166],
    [168, 172, 180],
    [186, 176, 166],
    [160, 158, 156],
    [172, 180, 172],
  ],
  windowLit: [
    [120, 150, 186],
    [140, 172, 206],
    [176, 200, 224],
  ],
  windowDark: [96, 100, 110],
  litShare: 0.5,
  roof: [130, 126, 122],
  sidewalk: [206, 203, 198],
  curb: [150, 146, 140],
  road: [168, 166, 162],
  lane: [250, 246, 236],
  sky: [150, 158, 168],
  night: false,
  skins: [
    [232, 188, 150],
    [204, 150, 108],
    [156, 102, 70],
    [104, 68, 46],
  ],
  hair: [
    [40, 32, 28],
    [92, 60, 36],
    [190, 146, 80],
    [150, 62, 34],
    [150, 150, 156],
  ],
  shirts: [
    [214, 70, 36],
    [58, 112, 196],
    [72, 150, 84],
    [214, 168, 40],
    [150, 80, 176],
    [60, 60, 66],
    [36, 150, 146],
  ],
  pants: [
    [50, 62, 100],
    [62, 62, 68],
    [110, 88, 64],
    [36, 40, 54],
  ],
  metal: [
    [116, 128, 142],
    [150, 156, 164],
    [92, 104, 118],
    [146, 132, 112],
  ],
  eye: [0, 150, 160],
  beacon: [226, 56, 32],
  cars: [
    [196, 58, 40],
    [56, 96, 172],
    [150, 146, 140],
    [70, 70, 78],
    [214, 160, 40],
  ],
  glass: [140, 170, 196],
  headlight: [240, 200, 90],
  taillight: [220, 40, 30],
};

export const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  (a[0] + (b[0] - a[0]) * k) | 0,
  (a[1] + (b[1] - a[1]) * k) | 0,
  (a[2] + (b[2] - a[2]) * k) | 0,
];

export const shade = (c: Rgb, k: number): Rgb => [
  Math.min(255, c[0] * k) | 0,
  Math.min(255, c[1] * k) | 0,
  Math.min(255, c[2] * k) | 0,
];

export const css = (c: Rgb) => `rgb(${c[0]},${c[1]},${c[2]})`;
