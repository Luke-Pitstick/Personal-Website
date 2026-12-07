export type Rgb = [number, number, number];

export interface Palette {
  night: boolean;
  bg: Rgb;
  /** Bubble fill and other marks that read against the page. */
  ink: Rgb;
  star: Rgb;
  moon: Rgb;
  cloud: Rgb;
  cloudShade: Rgb;
  bird: Rgb;
  far: Rgb;
  farWindow: Rgb;
  walls: Rgb[];
  glass: Rgb[];
  windowLit: Rgb[];
  windowDark: Rgb;
  roof: Rgb;
  metalDark: Rgb;
  wood: Rgb;
  signs: Rgb[];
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
  glowAlpha: number;
  leaves: Rgb[];
  trunk: Rgb;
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
  /** How strongly the city fades under page content. */
  dim: number;
}

export const DARK: Palette = {
  night: true,
  bg: [26, 25, 23],
  ink: [255, 247, 240],
  star: [255, 247, 240],
  moon: [240, 232, 212],
  cloud: [48, 48, 54],
  cloudShade: [40, 40, 46],
  bird: [120, 116, 112],
  far: [36, 36, 42],
  farWindow: [104, 90, 66],
  walls: [
    [62, 54, 60],
    [74, 58, 54],
    [50, 56, 70],
    [64, 64, 72],
    [80, 68, 62],
  ],
  glass: [
    [38, 50, 64],
    [44, 58, 74],
  ],
  windowLit: [
    [206, 146, 72],
    [234, 182, 100],
    [250, 214, 148],
  ],
  windowDark: [28, 30, 38],
  roof: [92, 88, 94],
  metalDark: [46, 46, 52],
  wood: [104, 78, 58],
  signs: [
    [255, 92, 124],
    [90, 220, 255],
    [255, 190, 70],
    [150, 250, 140],
  ],
  sidewalk: [64, 62, 64],
  seam: [54, 52, 54],
  curb: [108, 104, 104],
  road: [38, 38, 42],
  roadSpeck: [46, 46, 50],
  roadLine: [204, 184, 112],
  crosswalk: [96, 94, 96],
  pole: [74, 76, 82],
  lamp: [255, 228, 164],
  glow: [255, 214, 140],
  glowAlpha: 0.1,
  leaves: [
    [46, 84, 56],
    [62, 106, 66],
    [36, 68, 46],
  ],
  trunk: [86, 64, 48],
  skins: [
    [244, 206, 170],
    [218, 170, 128],
    [172, 118, 86],
    [118, 80, 58],
  ],
  hairs: [
    [34, 28, 26],
    [96, 62, 38],
    [214, 170, 100],
    [168, 70, 42],
    [214, 214, 220],
    [84, 96, 170],
  ],
  shirts: [
    [232, 96, 56],
    [86, 142, 220],
    [110, 186, 120],
    [236, 198, 84],
    [184, 116, 204],
    [228, 224, 214],
    [70, 184, 176],
    [220, 70, 90],
  ],
  pants: [
    [64, 76, 116],
    [58, 58, 66],
    [126, 104, 80],
    [40, 44, 62],
    [96, 62, 62],
  ],
  shoes: [22, 22, 24],
  eyeDark: [24, 22, 26],
  metals: [
    [168, 178, 190],
    [206, 210, 214],
    [134, 146, 160],
    [186, 172, 150],
    [232, 232, 228],
  ],
  eye: [110, 236, 232],
  beacon: [255, 84, 60],
  cars: [
    [204, 70, 52],
    [72, 116, 196],
    [220, 214, 206],
    [88, 90, 98],
    [236, 186, 64],
    [86, 160, 118],
  ],
  carGlass: [78, 106, 136],
  tire: [16, 16, 18],
  rim: [124, 124, 130],
  headlight: [255, 240, 180],
  taillight: [240, 52, 50],
  parcel: [184, 140, 92],
  dim: 0.82,
};

/** Daytime on a paper page: pale buildings, reflective glass, no lamps. */
export const LIGHT: Palette = {
  night: false,
  bg: [245, 244, 241],
  ink: [38, 37, 35],
  star: [245, 244, 241],
  moon: [245, 244, 241],
  cloud: [255, 255, 255],
  cloudShade: [226, 228, 232],
  bird: [92, 92, 98],
  far: [226, 224, 220],
  farWindow: [206, 210, 218],
  walls: [
    [204, 186, 172],
    [182, 188, 202],
    [212, 202, 188],
    [176, 174, 178],
    [198, 176, 164],
  ],
  glass: [
    [166, 194, 220],
    [184, 208, 230],
  ],
  windowLit: [
    [146, 180, 212],
    [172, 202, 228],
    [204, 222, 238],
  ],
  windowDark: [102, 112, 130],
  roof: [156, 150, 146],
  metalDark: [112, 112, 120],
  wood: [150, 112, 82],
  signs: [
    [214, 72, 92],
    [46, 140, 190],
    [216, 150, 40],
    [80, 160, 92],
  ],
  sidewalk: [218, 214, 208],
  seam: [202, 198, 192],
  curb: [172, 168, 162],
  road: [158, 158, 162],
  roadSpeck: [150, 150, 154],
  roadLine: [252, 244, 206],
  crosswalk: [236, 234, 230],
  pole: [120, 122, 128],
  lamp: [206, 206, 206],
  glow: [255, 255, 255],
  glowAlpha: 0,
  leaves: [
    [96, 156, 96],
    [122, 178, 110],
    [80, 136, 84],
  ],
  trunk: [128, 98, 72],
  skins: [
    [240, 198, 160],
    [214, 162, 120],
    [166, 110, 78],
    [112, 74, 52],
  ],
  hairs: [
    [40, 32, 28],
    [100, 64, 38],
    [204, 160, 90],
    [160, 66, 38],
    [170, 170, 176],
    [70, 84, 160],
  ],
  shirts: [
    [218, 78, 42],
    [60, 116, 200],
    [76, 156, 92],
    [222, 172, 46],
    [152, 86, 180],
    [70, 70, 78],
    [36, 150, 146],
    [200, 50, 72],
  ],
  pants: [
    [52, 64, 104],
    [64, 64, 72],
    [116, 92, 68],
    [36, 40, 56],
    [96, 56, 56],
  ],
  shoes: [36, 34, 36],
  eyeDark: [30, 28, 30],
  metals: [
    [150, 162, 176],
    [192, 198, 206],
    [120, 132, 148],
    [172, 156, 134],
    [222, 222, 218],
  ],
  eye: [0, 168, 180],
  beacon: [232, 60, 40],
  cars: [
    [200, 60, 42],
    [58, 98, 176],
    [196, 192, 186],
    [76, 78, 86],
    [222, 168, 44],
    [70, 146, 102],
  ],
  carGlass: [130, 162, 192],
  tire: [34, 34, 38],
  rim: [150, 150, 156],
  headlight: [250, 236, 170],
  taillight: [220, 44, 36],
  parcel: [180, 136, 88],
  dim: 0.84,
};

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
