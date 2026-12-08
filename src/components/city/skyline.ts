import type { Env, Rgb } from './env';
import { mix, shade, type Palette } from './palette';
import { style } from './pen';

/**
 * Bakes the still part of the scene: downtown Austin seen from South Congress Avenue, looking north.
 *
 * West is on the left and east on the right. The avenue runs away up the middle, over the Congress Avenue Bridge and
 * Lady Bird Lake, to the Capitol at its far end. The towers stand beyond the lake, each placed left to right by its
 * real bearing from here and sized by its real height and distance. South Congress itself runs along the front:
 * its west side to the left of the avenue, its east side to the right. Depth is squeezed, as in a long lens, but
 * nothing changes sides.
 *
 * Layout comes from one seeded generator and which windows are lit from another, so the same window size always
 * builds the same city whatever the hour or weather.
 */

export interface Win {
  x: number;
  y: number;
  w: number;
  h: number;
  lit: boolean;
  tone: number;
  /** How far the building it belongs to has faded into the air. */
  haze: number;
}

const WHITE: Rgb = [255, 255, 255];
// Sidewalk rows below the buildings; the street below that is 26 rows.
export const STREET = 38;
/** Rows above the street where the far shore of the lake lies; the towers stand on it. */
const SHORE = 36;
/** Rows of water. */
const LAKE = 16;
/** Rows above the street where the avenue meets the Capitol grounds. */
const HEAD = 42;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(list: T[], r: number) => list[Math.floor(r * list.length) % list.length];

type TowerName =
  | 'east44'
  | 'modern'
  | 'hilton'
  | 'fairmont'
  | 'waterline'
  | 'westin'
  | 'sanJacinto'
  | 'congress515'
  | 'frost'
  | 'austonian'
  | 'indeed'
  | 'wHotel'
  | 'northshore'
  | 'republic'
  | 'guadalupe'
  | 'condo360'
  | 'sail'
  | 'independent'
  | 'fifthWest'
  | 'spring';

/**
 * The towers, west to east. Each has its left edge measured from the avenue's centre line, its width, its apparent
 * height (real height over real distance, so a nearer tower stands taller), and how far back it is: 0 for the
 * lakefront, 2 for the blocks up by 6th Street.
 */
const TOWERS: [name: TowerName, dx: number, w: number, height: number, depth: 0 | 1 | 2][] = [
  ['spring', -209, 9, 40, 1], // Spring, 3rd and Bowie
  ['sail', -200, 24, 73, 0], // Block 185, on Shoal Creek at the lake
  ['independent', -177, 24, 67, 1], // The Independent, 3rd and West Avenue
  ['condo360', -152, 18, 65, 1], // 360 Condominiums, 3rd and Nueces
  ['fifthWest', -134, 11, 40, 2], // Fifth and West
  ['northshore', -122, 8, 66, 0], // Northshore, on the lake at San Antonio
  ['republic', -113, 14, 80, 1], // The Republic, 4th and Guadalupe
  ['wHotel', -99, 10, 68, 0], // W Austin, 2nd and Lavaca
  ['guadalupe', -88, 28, 79, 2], // Sixth and Guadalupe
  ['indeed', -60, 18, 51, 2], // Indeed Tower, 6th and Colorado
  ['austonian', -40, 16, 100, 0], // The Austonian, 2nd and Congress, west side
  ['congress515', 20, 14, 35, 2], // 515 Congress
  ['frost', 30, 28, 61, 1], // Frost Bank Tower, 4th and Congress, east side
  ['westin', 58, 10, 27, 2], // Westin, 5th and San Jacinto
  ['sanJacinto', 68, 12, 52, 0], // San Jacinto Center, on the lake
  ['hilton', 80, 20, 39, 1], // Hilton Austin, 4th and Neches
  ['fairmont', 100, 22, 76, 0], // Fairmont, Red River at Cesar Chavez
  ['waterline', 122, 18, 125, 0], // Waterline, on Waller Creek: the tallest in Texas
  ['modern', 141, 12, 79, 0], // The Modern, Rainey Street
  ['east44', 154, 12, 71, 0], // 44 East Avenue, Rainey Street
];

export class Skyline {
  windows: Win[] = [];
  beacons: { x: number; y: number; phase: number }[] = [];
  crossX = 0;
  signal = { x: 0, y: 0 };
  private rand: () => number;
  private litRand: () => number;
  private lamps: number[] = [];
  /** The centre line of Congress Avenue. */
  private cx: number;
  /** How far whatever is being drawn has faded toward the sky. */
  private haze = 0;
  private fade: [number, number, number];

  constructor(
    private ctx: CanvasRenderingContext2D,
    private W: number,
    private H: number,
    private gy: number,
    private p: Palette,
    private env: Env
  ) {
    this.rand = rng(W * 131 + H);
    this.litRand = rng(W * 7 + H * 3);
    // A little right of centre, clear of the intro; the west side of downtown is the wider one.
    this.cx = Math.round(W * 0.55);
    const air = env.weather === 'fog' ? 0.34 : env.weather === 'clear' ? 0.1 : 0.16;
    this.fade = [air * 0.4, air, air * 2.2];
  }

  build() {
    const { ctx, W, H, gy } = this;
    ctx.clearRect(0, 0, W, H);
    this.towers();
    this.capitol(this.cx, gy - HEAD);
    this.lake();
    this.hyatt(this.cx - 58);
    this.canopy();
    this.avenue();
    this.southCongress();
    this.street();
    if (this.env.weather === 'snow') this.snowfall();
    if (this.env.wet) this.puddles();
  }

  private fill(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1) {
    if (w <= 0 || h <= 0) return;
    this.ctx.fillStyle = style(this.haze ? mix(c, this.env.skyHorizon, this.haze) : c, alpha);
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  private addWindow(x: number, y: number, w: number, h: number, share = 0.42) {
    const win = { x, y, w, h, lit: this.litRand() < share, tone: this.litRand(), haze: this.haze };
    this.windows.push(win);
    this.paintWindow(win);
  }

  /** The glow around something floodlit: a few faint rings, so it has no hard edge. */
  private halo(cx: number, cy: number, rx: number, ry: number, c: Rgb) {
    const { p } = this;
    if (p.lights <= 0.3) return;
    for (const k of [1, 0.85, 0.7, 0.55]) {
      for (let dy = -Math.round(ry * k); dy <= Math.round(ry * k); dy++) {
        const half = Math.round(rx * k * Math.sqrt(Math.max(0, 1 - (dy / (ry * k)) ** 2)));
        this.fill(Math.round(cx) - half, Math.round(cy) + dy, half * 2, 1, c, 0.02 * p.lights);
      }
    }
  }

  paintWindow(win: Win) {
    const p = this.p;
    const before = this.haze;
    // A lit window carries further through the air than the wall around it.
    this.haze = win.lit ? win.haze * 0.5 : win.haze;
    if (win.lit) {
      const c = p.windowLit[Math.floor(win.tone * p.windowLit.length)];
      this.fill(win.x, win.y, win.w, win.h, c);
      if (win.h > 2) this.fill(win.x, win.y, win.w, 1, mix(c, WHITE, 0.25));
      // Some rooms have a curtain half drawn.
      if (win.tone > 0.8 && win.w > 2) this.fill(win.x, win.y, 1, win.h, shade(c, 0.75));
    } else {
      this.fill(win.x, win.y, win.w, win.h, p.windowDark);
      if (win.w > 1) this.fill(win.x + win.w - 1, win.y, 1, 1, mix(p.windowDark, WHITE, 0.18));
    }
    this.haze = before;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Land

  /** Lady Bird Lake, with the trees of the hike-and-bike trail along its far shore. */
  private lake() {
    const { W, gy, p, env, rand } = this;
    this.haze = this.fade[1];
    for (let x = 0; x < W; x++) {
      const h = Math.round(6 + Math.sin(x * 0.19 + 2) * 1.5 + Math.sin(x * 0.07) * 1.5 + rand());
      this.fill(x, gy - SHORE - h, 1, h, p.leaves[2]);
      this.fill(x, gy - SHORE - h, 1, 1, p.leaves[0]);
    }
    this.haze = 0;
    const water = mix(env.skyHorizon, p.glass[2], 0.6);
    for (let k = 0; k < LAKE; k++) this.fill(0, gy - SHORE + k, W, 1, shade(water, 1 - k * 0.012));
    this.fill(0, gy - SHORE, W, 1, shade(water, 0.8));
    // Ripples catch the sky by day and the city's lights at night.
    for (let k = 0; k < W / 3; k++) {
      const x = Math.floor(rand() * W);
      const y = gy - SHORE + 2 + Math.floor(rand() * (LAKE - 2));
      const w = 2 + Math.floor(rand() * 5);
      if (rand() < p.lights * 0.6) this.fill(x, y, w, 1, pick(p.windowLit, rand()), 0.55);
      else this.fill(x, y, w, 1, mix(water, WHITE, 0.3), 0.6);
    }
  }

  /** The oaks of Travis Heights and Bouldin Creek, between the lake and the shops. */
  private canopy() {
    const { W, gy, p, rand } = this;
    const base = SHORE - LAKE;
    this.haze = this.fade[0];
    for (let x = 0; x < W; x++) {
      const h = Math.round(base + 2 + Math.sin(x * 0.21 + 1) * 1.5 + Math.sin(x * 0.083) * 1.5 + rand() * 2);
      this.fill(x, gy - h, 1, h, p.leaves[2]);
      this.fill(x, gy - h, 1, 1 + Math.floor(rand() * 2), p.leaves[0]);
      for (let k = 0; k < 3; k++) {
        if (rand() < 0.4) this.fill(x, gy - h + 2 + Math.floor(rand() * (h - 4)), 1, 1, pick(p.leaves, rand()));
      }
    }
    this.haze = 0;
  }

  /**
   * Congress Avenue, drawn in perspective: from the street in front, down the hill, over the bridge and up through
   * downtown to the Capitol.
   */
  private avenue() {
    const { gy, p, cx } = this;
    const rail = mix(p.sidewalk, WHITE, 0.1);
    for (let k = 0; k <= HEAD; k++) {
      const y = gy - HEAD + k;
      const half = Math.round(3 + 12 * (k / HEAD) ** 1.4);
      const onBridge = y >= gy - SHORE && y < gy - SHORE + LAKE;
      this.fill(cx - half, y, half * 2, 1, p.road);
      this.fill(cx - half - 1, y, 1, 1, onBridge ? rail : p.curb);
      this.fill(cx + half, y, 1, 1, onBridge ? rail : p.curb);
      if (half > 4 && k % 4 < 2) this.fill(cx, y, 1, 1, p.roadLine);
    }
    // The bridge's lamps.
    for (const k of [8, 12, 16]) {
      const half = Math.round(3 + 12 * (k / HEAD) ** 1.4);
      for (const x of [cx - half - 1, cx + half]) {
        this.fill(x, gy - HEAD + k - 3, 1, 3, p.pole);
        this.fill(x, gy - HEAD + k - 4, 1, 1, p.lamp);
      }
    }
  }

  /** A live oak: wider than it is tall. */
  private oak(x: number, r = 7) {
    const { gy, p, rand } = this;
    const ry = Math.round(r * 0.7);
    const cy = gy - 5 - ry;
    this.fill(x, cy, 1, gy - cy, p.trunk);
    this.fill(x - 1, gy - 1, 3, 1, p.trunk);
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const edge = (rand() - 0.5) * 0.4;
        const leaf = dy < -ry * 0.3 && rand() < 0.6 ? p.leaves[1] : pick(p.leaves, rand());
        if ((dx * dx) / (r * r) + (dy * dy) / (ry * ry) <= 1 + edge) this.fill(x + dx, cy + dy, 1, 1, leaf);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Downtown

  private towers() {
    const { gy, cx } = this;
    const draw: Record<TowerName, (x: number, w: number, top: number) => void> = {
      east44: (x, w, top) => this.east44(x, w, top),
      modern: (x, w, top) => this.modern(x, w, top),
      hilton: (x, w, top) => this.hilton(x, w, top),
      fairmont: (x, w, top) => this.fairmont(x, w, top),
      waterline: (x, w, top) => this.waterline(x, w, top),
      westin: (x, w, top) => this.masonry(x, w, top, this.p.walls[3]),
      sanJacinto: (x, w, top) => this.sanJacinto(x, w, top),
      congress515: (x, w, top) => this.congress515(x, w, top),
      frost: (x, w, top) => this.frost(x, w, top),
      austonian: (x, w, top) => this.austonian(x, w, top),
      indeed: (x, w, top) => this.indeed(x, w, top),
      wHotel: (x, w, top) => this.wHotel(x, w, top),
      northshore: (x, w, top) => this.northshore(x, w, top),
      republic: (x, w, top) => this.republic(x, w, top),
      guadalupe: (x, w, top) => this.guadalupe(x, w, top),
      condo360: (x, w, top) => this.condo360(x, w, top),
      sail: (x, w, top) => this.sail(x, w, top),
      independent: (x, w, top) => this.independent(x, w, top),
      fifthWest: (x, w, top) => this.fifthWest(x, w, top),
      spring: (x, w, top) => this.spring(x, w, top),
    };
    // Waterline, the tallest and one of the nearest, takes 86% of the sky; the rest follow in proportion.
    const unit = (gy * 0.86 - SHORE) / 125;
    for (const depth of [2, 1, 0]) {
      this.haze = this.fade[depth];
      for (const [name, dx, w, height, d] of TOWERS) {
        if (d === depth) draw[name](cx + dx, w, gy - SHORE - Math.round(height * unit));
      }
    }
    this.haze = 0;
  }

  /** A curtain wall: striped glass with floor lines and a scatter of lit offices. */
  private glass(x0: number, top: number, w: number, bottom: number, tone = 0, share = 0.24) {
    const { p } = this;
    const a = p.glass[tone * 2];
    const b = p.glass[tone * 2 + 1];
    for (let x = x0; x < x0 + w; x++) this.fill(x, top, 1, bottom - top, (x - x0) % 4 < 2 ? a : b);
    this.fill(x0, top, 1, bottom - top, shade(a, 0.86));
    for (let y = top; y < bottom; y += 4) this.fill(x0, y, w, 1, shade(a, 0.84));
    for (let y = top + 1; y < bottom - 3; y += 4) {
      for (let x = x0 + 1; x < x0 + w - 2; x += 4) {
        if (this.litRand() < share) this.addWindow(x, y, 3, 3, 0.8);
      }
    }
  }

  /** A stone or concrete block with punched windows. */
  private masonry(x0: number, w: number, top: number, wall: Rgb, share = 0.3) {
    const { gy } = this;
    this.fill(x0, top, w, gy - top, wall);
    this.fill(x0, top, 1, gy - top, shade(wall, 0.82));
    this.cornice(x0, w, top, wall);
    for (let y = top + 4; y < gy - 4; y += 5) {
      for (let x = x0 + 2; x < x0 + w - 2; x += 4) this.addWindow(x, y, 2, 3, share);
    }
  }

  private cornice(x: number, w: number, y: number, wall: Rgb) {
    this.fill(x - 1, y, w + 2, 1, mix(wall, WHITE, 0.18));
    this.fill(x, y + 1, w, 1, shade(wall, 0.75));
  }

  private frost(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 30, w, gy);
    this.glass(x0 + 3, top + 20, w - 6, top + 30);
    // The crown: glass folding in to a point, lit white at night.
    for (let k = 0; k < 10; k++) {
      const cw = w - 8 - k * 2;
      if (cw <= 0) break;
      const x = x0 + 4 + k;
      this.fill(x, top + 18 - k * 2, cw, 2, k % 2 ? p.crown : shade(p.crown, 0.9));
      this.fill(x, top + 18 - k * 2, 1, 2, shade(p.crown, 0.78));
      this.fill(x + Math.floor(cw / 2), top + 18 - k * 2, 1, 2, mix(p.crown, WHITE, 0.4));
    }
    this.halo(x0 + w / 2, top + 9, w / 2 + 1, 14, [236, 244, 255]);
  }

  private independent(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const blocks = 5;
    const bh = Math.floor((gy - top - 12) / blocks);
    // Stacked blocks, each pushed a little off the one below.
    for (let i = 0; i < blocks; i++) {
      const off = i % 2 ? 3 : -2;
      const y = top + 12 + i * bh;
      const bot = i === blocks - 1 ? gy : y + bh;
      this.glass(x0 + 3 + off, y, w - 7, bot, 1, 0.2);
      this.fill(x0 + 3 + off, bot - 2, w - 7, 2, shade(p.glass[2], 0.6));
      this.fill(x0 + 3 + off + (off > 0 ? w - 7 : -1), y, 1, bot - y, shade(p.glass[2], 0.7));
    }
    // An open frame crowns it; the sky shows through.
    const frame = mix(p.metalDark, p.lamp, p.lights * 0.7);
    this.fill(x0 + 5, top, w - 10, 1, frame);
    this.fill(x0 + 5, top, 1, 12, frame);
    this.fill(x0 + w - 6, top, 1, 12, frame);
    this.fill(x0 + 5, top + 6, w - 10, 1, frame);
  }

  private austonian(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 5, w, gy, 1, 0.2);
    // Rounded shoulders.
    for (const [dy, inset] of [
      [0, 5],
      [1, 3],
      [2, 2],
      [3, 1],
      [4, 1],
    ]) {
      this.fill(x0 + inset, top + dy, w - inset * 2, 1, p.glass[3]);
    }
    this.fill(x0 + 2, top + 6, w - 4, 3, mix(p.glass[3], p.lamp, 0.25 + p.lights * 0.6));
    this.fill(x0 + Math.floor(w / 2) - 1, top + 10, 2, gy - top - 10, mix(p.glass[3], WHITE, 0.2));
  }

  private condo360(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 22, w, gy, 2, 0.3);
    this.glass(x0 + 4, top + 10, w - 8, top + 22, 2, 0.3);
    this.fill(x0 + 6, top + 6, w - 12, 4, p.roof);
    // Balconies down both edges.
    for (let y = top + 26; y < gy - 2; y += 4) {
      this.fill(x0 - 1, y, 2, 1, p.roof);
      this.fill(x0 + w - 1, y, 2, 1, p.roof);
    }
    const sx = x0 + Math.floor(w / 2);
    this.fill(sx - 1, top - 2, 3, 8, p.roof);
    this.fill(sx, top - 26, 1, 24, p.metalDark);
    this.beacons.push({ x: sx, y: top - 27, phase: 1 });
  }

  private guadalupe(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const mid = top + Math.floor((gy - top) * 0.42);
    this.glass(x0, top + 5, w - 9, mid);
    this.glass(x0, mid, w, gy);
    // A planted terrace on the shoulder.
    this.fill(x0 + w - 9, mid - 1, 9, 1, p.roof);
    for (let x = x0 + w - 8; x < x0 + w - 1; x += 2) this.fill(x, mid - 3, 2, 2, pick(p.leaves, this.rand()));
    this.fill(x0 + 2, top, w - 13, 5, p.roof);
    this.fill(x0 + 3, top + 1, w - 15, 1, p.metalDark);
    this.beacons.push({ x: x0 + 4, y: top - 1, phase: 3 });
  }

  /** Block 185: the side over Shoal Creek, to the west, leans back in a curve like a sail. */
  private sail(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const a = p.glass[4];
    const b = p.glass[5];
    const edge = (y: number) => {
      const t = Math.min(1, (y - top) / ((gy - SHORE - top) * 0.7));
      return x0 + Math.round((w - 9) * (1 - t) ** 1.8);
    };
    for (let y = top; y < gy; y++) {
      const left = edge(y);
      for (let x = left; x < x0 + w; x++) this.fill(x, y, 1, 1, (y - top) % 4 === 0 ? shade(a, 0.84) : (x - x0) % 4 < 2 ? a : b);
      this.fill(left, y, 1, 1, mix(b, WHITE, 0.45));
    }
    for (let y = top + 1; y < gy - 3; y += 4) {
      for (let x = x0 + 1; x < x0 + w - 2; x += 4) {
        if (x > edge(y + 3) && this.litRand() < 0.24) this.addWindow(x, y, 3, 3, 0.8);
      }
    }
  }

  private fairmont(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 4, w, gy, 0, 0.34);
    this.fill(x0 - 1, top + 2, w + 2, 2, p.roof);
    // A lit fin runs up one corner and past the roof.
    const fin = mix(p.roof, [255, 236, 200], p.lights * 0.9);
    this.fill(x0 + 3, top - 16, 2, 20, fin);
    this.halo(x0 + 4, top - 6, 4, 13, [255, 236, 200]);
  }

  /** Waterline steps in twice on its way up. */
  private waterline(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const h = gy - top;
    const low = top + Math.round(h * 0.56);
    const high = top + Math.round(h * 0.22);
    this.glass(x0, low, w, gy, 0, 0.22);
    this.glass(x0 + 1, high, w - 3, low, 0, 0.22);
    this.glass(x0 + 3, top + 4, w - 7, high, 1, 0.2);
    this.fill(x0, low, w, 1, p.roof);
    this.fill(x0 + 1, high, w - 3, 1, p.roof);
    this.fill(x0 + 3, top, w - 7, 4, p.crown);
    this.fill(x0 + 3, top + 3, w - 7, 1, shade(p.crown, 0.8));
    this.beacons.push({ x: x0 + Math.floor(w / 2), y: top - 1, phase: 2 });
  }

  /** Indeed Tower: a plain glass shaft with its roof cut on a slant. */
  private indeed(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 8, w, gy, 1, 0.22);
    for (let k = 0; k < w; k++) {
      const y = top + Math.round(((w - 1 - k) * 7) / (w - 1));
      this.fill(x0 + k, y, 1, top + 8 - y, k % 4 < 2 ? p.glass[2] : p.glass[3]);
      this.fill(x0 + k, y, 1, 1, mix(p.glass[3], WHITE, 0.45));
    }
    this.fill(x0 + Math.round(w * 0.4), top + 8, 1, gy - top - 8, mix(p.glass[3], WHITE, 0.22));
  }

  private republic(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 2, w, gy, 0, 0.2);
    this.fill(x0, top, w, 2, p.roof);
    for (let y = top + 18; y < gy; y += 16) this.fill(x0, y, w, 1, mix(p.glass[1], WHITE, 0.4));
  }

  private wHotel(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 3, w, gy, 1, 0.3);
    this.fill(x0 + 2, top, w - 4, 3, p.roof);
    for (let y = top + 6; y < gy; y += 4) this.fill(x0 + w - 2, y, 2, 1, p.roof);
  }

  private northshore(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 3, w, gy, 2, 0.25);
    this.fill(x0 + 1, top + 1, w - 2, 2, p.glass[4]);
    this.fill(x0 + 2, top, w - 4, 1, p.roof);
  }

  private congress515(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 8, w, gy, 1, 0.2);
    this.glass(x0 + 5, top, w - 5, top + 8, 1, 0.2);
    this.fill(x0, top + 7, 5, 1, p.roof);
    this.fill(x0 + 5, top - 1, w - 5, 1, p.roof);
  }

  private sanJacinto(x0: number, w: number, top: number) {
    const { p } = this;
    // Brown granite under a stepped cap.
    const wall = mix(p.walls[4], p.glass[2], 0.45);
    this.masonry(x0, w, top + 4, wall);
    for (let k = 0; k < 4; k++) this.fill(x0 + 1 + k, top + 3 - k, w - 2 - k * 2, 1, shade(wall, 0.9));
  }

  private hilton(x0: number, w: number, top: number) {
    const { p } = this;
    this.masonry(x0, w, top, p.walls[2]);
    this.fill(x0 + 3, top - 3, w - 6, 3, shade(p.walls[2], 0.85));
  }

  /** 44 East Avenue: white balconies wrapped around every floor. */
  private east44(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 2, w, gy, 1, 0.3);
    for (let y = top + 4; y < gy; y += 4) this.fill(x0, y, w, 1, mix(p.snow, p.glass[3], 0.3));
    this.fill(x0 + 2, top, w - 4, 2, p.glass[3]);
  }

  private modern(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 6, w, gy, 0, 0.3);
    this.glass(x0 + 2, top, w - 5, top + 6, 0, 0.3);
    this.fill(x0 + 2, top - 1, w - 5, 1, p.roof);
  }

  private fifthWest(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const frame = mix(p.snow, p.glass[3], 0.35);
    this.glass(x0, top + 2, w, gy, 1, 0.3);
    this.fill(x0, top, w, 2, frame);
    this.fill(x0, top, 1, gy - top, frame);
    this.fill(x0 + w - 1, top, 1, gy - top, frame);
  }

  private spring(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 5, w, gy, 2, 0.3);
    this.fill(x0 + 2, top, w - 4, 5, p.roof);
    this.fill(x0 + Math.floor(w / 2), top - 6, 1, 6, p.metalDark);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The Capitol, the south shore and South Congress

  /**
   * The Texas State Capitol at the head of the avenue, a mile off: sunset red granite, floodlit after dark, with the
   * Goddess of Liberty on the dome.
   */
  private capitol(cx: number, base: number) {
    const { p } = this;
    this.haze = this.fade[1];
    const c = p.floodlit;
    const lo = shade(c, 0.84);
    const dk = shade(c, 0.62);
    const hi = mix(c, WHITE, 0.28);
    const both = (dx: number, y: number, w: number, h: number, col: Rgb) => {
      this.fill(cx + dx, y, w, h, col);
      this.fill(cx - dx - w, y, w, h, col);
    };
    // Wings, with a gabled pavilion at either end.
    both(7, base - 9, 14, 9, c);
    both(7, base - 10, 14, 1, hi);
    both(17, base - 11, 4, 11, c);
    both(17, base - 12, 4, 1, hi);
    both(18, base - 13, 2, 1, hi);
    for (let dx = 8; dx < 20; dx += 2) {
      both(dx, base - 7, 1, 2, p.windowDark);
      both(dx, base - 3, 1, 2, p.windowDark);
    }
    // The square base of the dome stands behind the centre block and is as wide as it, so the building narrows
    // only as it rises.
    this.fill(cx - 7, base - 20, 14, 7, lo);
    this.fill(cx - 8, base - 21, 16, 1, hi);
    // Centre block and portico, with the pediment in front of that base.
    this.fill(cx - 7, base - 13, 14, 13, c);
    this.fill(cx - 5, base - 11, 10, 11, dk);
    both(1, base - 11, 1, 11, hi);
    both(4, base - 11, 1, 11, hi);
    this.fill(cx - 1, base - 5, 2, 5, mix(p.windowDark, p.windowLit[1], p.lights * 0.6));
    this.fill(cx - 8, base - 13, 16, 1, hi);
    this.fill(cx - 7, base - 14, 14, 1, hi);
    this.fill(cx - 5, base - 15, 10, 1, hi);
    this.fill(cx - 3, base - 16, 6, 1, hi);
    this.fill(cx - 1, base - 17, 2, 1, hi);
    // Drum, dome, lantern and statue.
    this.fill(cx - 5, base - 28, 10, 7, dk);
    both(0, base - 28, 1, 7, hi);
    both(2, base - 28, 1, 7, hi);
    both(4, base - 28, 1, 7, hi);
    this.fill(cx - 6, base - 29, 12, 1, hi);
    for (const [dy, half] of [
      [0, 5],
      [1, 5],
      [2, 5],
      [3, 4],
      [4, 4],
      [5, 3],
      [6, 2],
    ]) {
      const y = base - 30 - dy;
      this.fill(cx - half, y, half * 2, 1, c);
      this.fill(cx - half + 1, y, 1, 1, hi);
      this.fill(cx + half - 2, y, 2, 1, lo);
    }
    this.fill(cx - 2, base - 37, 4, 1, hi);
    this.fill(cx - 1, base - 39, 2, 2, c);
    this.fill(cx, base - 41, 1, 2, hi);
    this.halo(cx, base - 22, 13, 22, [255, 214, 176]);
    this.haze = 0;
  }

  /** The Hyatt Regency, on the south shore beside the bridge. */
  private hyatt(x0: number) {
    const { gy, p } = this;
    const w = 28;
    const top = gy - 56;
    const wall = mix(p.walls[2], p.walls[0], 0.35);
    this.haze = this.fade[0];
    this.fill(x0, top, w, gy - top, wall);
    this.fill(x0, top, 1, gy - top, shade(wall, 0.82));
    for (let y = top + 3; y < gy - 22; y += 4) {
      this.fill(x0 + 1, y + 3, w - 1, 1, mix(wall, WHITE, 0.2));
      for (let x = x0 + 2; x < x0 + w - 2; x += 3) this.addWindow(x, y, 2, 3, 0.35);
    }
    this.fill(x0 - 1, top, w + 2, 2, shade(wall, 0.75));
    this.fill(x0 + 8, top - 3, 12, 3, shade(wall, 0.85));
    this.haze = 0;
  }

  /** South Congress, either side of the avenue. Street numbers climb toward the viewer, so outward from the middle. */
  private southCongress() {
    const { W, cx, rand } = this;
    // West side: the Austin Motel, Jo's Coffee, Guero's Taco Bar and Allens Boots.
    this.austinMotel(cx - 52);
    this.jos(cx - 79);
    this.gueros(cx - 116);
    this.allensBoots(cx - 155);
    // East side: the Continental Club, Home Slice Pizza and the South Congress Hotel.
    this.continentalClub(cx + 18);
    this.homeSlice(cx + 45);
    this.southCongressHotel(cx + 77);

    for (let x = cx - 166; x > -8; x -= 12 + Math.floor(rand() * 8)) this.oak(x, 5 + Math.floor(rand() * 3));
    for (let x = cx + 128; x < W + 8; x += 12 + Math.floor(rand() * 8)) this.oak(x, 5 + Math.floor(rand() * 3));
  }

  /** Shop glass: sky in it by day, warm after dark. */
  private pane(x: number, y: number, w: number, h: number) {
    const { p } = this;
    const c = mix(p.windowLit[1], p.windowDark, 0.2);
    this.fill(x, y, w, h, c);
    this.fill(x, y, w, 1, mix(c, WHITE, 0.25));
  }

  /** A picture sign, one character per pixel: `#` in the sign's colour, `o` in white. */
  private icon(rows: string[], x: number, y: number, c: Rgb) {
    const { p } = this;
    rows.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) {
        if (row[dx] === '#') this.fill(x + dx, y + dy, 1, 1, c);
        else if (row[dx] === 'o') this.fill(x + dx, y + dy, 1, 1, mix(p.snow, WHITE, p.lights));
      }
    });
  }

  /** The Austin Motel: two white storeys of red doors, and a neon lone star out by the road. */
  private austinMotel(x0: number) {
    const { gy, p } = this;
    const white = mix(p.snow, p.limestone, 0.25);
    const teal = mix(p.signs[1], p.signs[3], 0.5);
    const red = p.signs[0];
    this.fill(x0, gy - 18, 24, 18, white);
    this.fill(x0, gy - 18, 1, 18, shade(white, 0.85));
    this.fill(x0 - 1, gy - 19, 26, 1, teal);
    // The upstairs walkway and its rail.
    this.fill(x0, gy - 10, 24, 1, teal);
    for (let x = x0 + 1; x < x0 + 24; x += 2) this.fill(x, gy - 12, 1, 2, p.metalDark);
    this.fill(x0, gy - 13, 24, 1, p.metalDark);
    for (let k = 0; k < 4; k++) {
      const x = x0 + 2 + k * 6;
      this.fill(x, gy - 17, 2, 4, red);
      this.addWindow(x + 3, gy - 17, 2, 3, 0.4);
      this.fill(x, gy - 7, 2, 7, red);
      this.addWindow(x + 3, gy - 7, 2, 3, 0.4);
    }
    // The star on its pole.
    const sx = x0 + 26;
    this.fill(sx + 3, gy - 22, 1, 22, p.pole);
    this.icon(['...#...', '..###..', '#######', '.#####.', '..###..', '.##.##.', '#.....#'], sx, gy - 29, red);
    this.fill(sx + 3, gy - 27, 1, 2, mix(p.snow, WHITE, p.lights));
  }

  /** Jo's Coffee: a walk-up hatch in a green wall with a few red words of love painted on it. */
  private jos(x0: number) {
    const { gy, p } = this;
    const wall = mix(p.signs[3], p.leaves[2], 0.5);
    const red = p.signs[0];
    this.fill(x0, gy - 13, 20, 13, wall);
    this.fill(x0, gy - 13, 1, 13, shade(wall, 0.82));
    this.fill(x0 - 1, gy - 14, 22, 1, p.roof);
    for (const [dx, dy, w] of [
      [2, 10, 1],
      [4, 10, 4],
      [9, 10, 3],
      [3, 8, 2],
      [6, 8, 5],
      [4, 6, 6],
    ]) {
      this.fill(x0 + dx, gy - dy, w, 1, red);
    }
    // The hatch, under a red awning.
    this.pane(x0 + 14, gy - 9, 4, 5);
    this.fill(x0 + 13, gy - 11, 6, 2, red);
    this.fill(x0 + 13, gy - 4, 6, 1, p.wood);
    // A cup on the roof, steaming.
    this.fill(x0 + 4, gy - 19, 5, 5, p.snow);
    this.fill(x0 + 9, gy - 18, 1, 2, p.snow);
    this.fill(x0 + 4, gy - 17, 5, 1, red);
    this.fill(x0 + 5, gy - 21, 1, 1, p.snow, 0.7);
    this.fill(x0 + 7, gy - 22, 1, 2, p.snow, 0.7);
    // A table out front.
    const ux = x0 + 23;
    this.fill(ux, gy - 8, 1, 8, p.pole);
    this.fill(ux - 3, gy - 9, 7, 1, red);
    this.fill(ux - 2, gy - 10, 5, 1, red);
    this.fill(ux - 1, gy - 11, 3, 1, mix(red, WHITE, 0.3));
    this.fill(ux - 2, gy - 3, 5, 1, p.wood);
  }

  /** Guero's Taco Bar, in the old brick feed store: a stepped parapet, arched windows and a tin porch. */
  private gueros(x0: number) {
    const { gy, p } = this;
    const w = 34;
    const brick = p.walls[4];
    const hi = mix(brick, WHITE, 0.2);
    this.fill(x0, gy - 20, w, 20, brick);
    this.fill(x0 + 7, gy - 23, w - 14, 3, brick);
    this.fill(x0 + 12, gy - 25, w - 24, 2, brick);
    this.fill(x0 - 1, gy - 21, 8, 1, hi);
    this.fill(x0 + w - 7, gy - 21, 8, 1, hi);
    this.fill(x0 + 6, gy - 24, 6, 1, hi);
    this.fill(x0 + w - 12, gy - 24, 6, 1, hi);
    this.fill(x0 + 11, gy - 26, w - 22, 1, hi);
    this.fill(x0, gy - 20, 1, 20, shade(brick, 0.82));
    for (let y = gy - 19; y < gy - 11; y += 2) {
      for (let x = x0 + 1 + ((y >> 1) % 2) * 2; x < x0 + w - 1; x += 5) this.fill(x, y, 1, 1, shade(brick, 0.88));
    }
    // Arched windows upstairs.
    for (const dx of [5, 15, 26]) {
      this.addWindow(x0 + dx, gy - 18, 3, 5, 0.4);
      this.fill(x0 + dx - 1, gy - 19, 5, 1, hi);
    }
    // Tall doors and windows under the porch.
    for (const dx of [3, 13, 24]) {
      this.pane(x0 + dx, gy - 8, 7, 8);
      this.fill(x0 + dx + 3, gy - 8, 1, 8, shade(brick, 0.7));
    }
    this.fill(x0 + 14, gy - 7, 2, 7, shade(p.wood, 0.7));
    this.fill(x0 + 17, gy - 7, 2, 7, shade(p.wood, 0.7));
    this.fill(x0 - 2, gy - 11, w + 4, 1, mix(p.roof, WHITE, 0.2));
    this.fill(x0 - 2, gy - 10, w + 4, 1, shade(p.roof, 0.8));
    for (const dx of [-1, 10, 22, w]) this.fill(x0 + dx, gy - 9, 1, 9, p.metalDark);
    // A string of bulbs along the porch.
    for (let x = x0 + 1; x < x0 + w; x += 3) this.fill(x, gy - 9, 1, 1, p.lamp);
  }

  /** Allens Boots: a long red front, boots in the window and a giant red boot on the roof. */
  private allensBoots(x0: number) {
    const { gy, p } = this;
    const w = 36;
    const red = p.signs[0];
    const cream = p.walls[2];
    this.fill(x0, gy - 17, w, 17, cream);
    this.fill(x0, gy - 17, w, 8, red);
    this.fill(x0, gy - 17, w, 1, mix(red, WHITE, 0.3));
    this.fill(x0, gy - 17, 1, 17, shade(red, 0.8));
    this.fill(x0 + 1, gy - 13, w - 1, 1, p.snow);
    // Two display windows of boots either side of the door.
    for (const dx of [2, 21]) {
      this.pane(x0 + dx, gy - 8, 13, 7);
      for (let k = 0; k < 3; k++) {
        const bx = x0 + dx + 2 + k * 4;
        this.fill(bx, gy - 6, 1, 4, pick([p.wood, p.trunk, p.metalDark], k / 3));
        this.fill(bx, gy - 3, 2, 1, pick([p.wood, p.trunk, p.metalDark], k / 3));
      }
    }
    this.fill(x0 + 16, gy - 8, 4, 8, shade(p.wood, 0.7));
    this.fill(x0 + 18, gy - 4, 1, 1, p.lamp);
    // The boot.
    const bx = x0 + 3;
    const y = gy - 33;
    this.fill(bx + 1, y + 13, 1, 3, p.metalDark);
    this.fill(bx + 6, y + 13, 1, 3, p.metalDark);
    this.fill(bx, y, 5, 10, red);
    this.fill(bx, y + 9, 9, 3, red);
    this.fill(bx + 8, y + 10, 1, 2, red);
    this.fill(bx - 1, y + 1, 1, 2, red);
    this.fill(bx + 5, y + 1, 1, 2, red);
    this.fill(bx, y + 12, 3, 1, shade(red, 0.65));
    this.fill(bx + 5, y + 12, 4, 1, shade(red, 0.65));
    this.fill(bx + 1, y + 1, 1, 7, mix(red, WHITE, 0.45));
    this.fill(bx + 2, y + 3, 2, 1, p.snow);
    this.fill(bx + 2, y + 5, 2, 1, p.snow);
    this.fill(bx - 2, y - 2, 13, 17, p.neon[0], 0.12 * p.lights);
  }

  /** The Continental Club: a low dark front, tonight's bands on the board and a neon guitar on the roof. */
  private continentalClub(x0: number) {
    const { gy, p } = this;
    const w = 24;
    const wall = shade(p.walls[4], 0.62);
    const red = p.signs[0];
    this.fill(x0, gy - 15, w, 15, wall);
    this.fill(x0, gy - 15, 1, 15, shade(wall, 0.8));
    this.fill(x0 - 1, gy - 16, w + 2, 1, mix(wall, WHITE, 0.25));
    this.fill(x0, gy - 4, w, 4, mix(p.snow, p.limestone, 0.4));
    // The door, under a small striped awning.
    this.fill(x0 + 2, gy - 9, 5, 9, red);
    this.fill(x0 + 5, gy - 5, 1, 1, p.lamp);
    for (let k = 0; k < 7; k++) this.fill(x0 + 1 + k, gy - 11, 1, 2, k % 2 ? p.snow : red);
    // The board.
    this.fill(x0 + 10, gy - 13, 12, 8, p.snow);
    this.fill(x0 + 10, gy - 13, 12, 1, red);
    for (const [dy, bw] of [
      [11, 8],
      [9, 6],
      [7, 9],
    ]) {
      this.fill(x0 + 11, gy - dy, bw, 1, p.metalDark);
    }
    this.fill(x0 + 4, gy - 19, 1, 3, p.metalDark);
    this.icon(['.##..', '.##..', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.', '#####', '##o##', '.###.', '#####', '#####', '.###.'], x0 + 2, gy - 33, red);
    this.fill(x0, gy - 35, 9, 18, p.neon[0], 0.1 * p.lights);
  }

  /** Home Slice Pizza: a striped awning, a counter window, and a slice on the roof. */
  private homeSlice(x0: number) {
    const { gy, p } = this;
    const w = 28;
    const wall = mix(p.walls[2], p.snow, 0.3);
    const red = p.signs[0];
    this.fill(x0, gy - 16, w, 16, wall);
    this.fill(x0, gy - 16, 1, 16, shade(wall, 0.85));
    this.fill(x0 - 1, gy - 17, w + 2, 1, red);
    for (let x = x0 - 1; x < x0 + w + 1; x++) {
      const c = Math.floor((x - x0 + 1) / 2) % 2 ? red : p.snow;
      this.fill(x, gy - 11, 1, 2, c);
      if ((x - x0) % 2 === 0) this.fill(x, gy - 9, 1, 1, c);
    }
    this.pane(x0 + 2, gy - 8, 15, 6);
    this.fill(x0 + 9, gy - 8, 1, 6, wall);
    this.fill(x0 + 20, gy - 8, 5, 8, shade(p.wood, 0.75));
    this.fill(x0 + 21, gy - 7, 3, 3, mix(p.windowLit[1], p.windowDark, 0.2));
    // The slice on the roof.
    const crust = p.wood;
    const cheese = p.signs[2];
    const sx = x0 + 10;
    this.fill(sx + 4, gy - 20, 1, 3, p.metalDark);
    this.fill(sx, gy - 31, 9, 2, crust);
    for (let k = 0; k < 9; k++) {
      const half = Math.max(0, 4 - Math.floor((k + 1) / 2));
      this.fill(sx + 4 - half, gy - 29 + k, half * 2 + 1, 1, cheese);
    }
    this.fill(sx + 2, gy - 28, 2, 2, red);
    this.fill(sx + 5, gy - 26, 2, 2, red);
    this.fill(sx + 4, gy - 23, 1, 1, red);
  }

  /** The South Congress Hotel: dark brick, white balcony bays, and glass along the street. */
  private southCongressHotel(x0: number) {
    const { gy, p } = this;
    const w = 40;
    const brick = shade(p.walls[3], 0.62);
    const white = mix(p.snow, p.limestone, 0.3);
    this.fill(x0, gy - 27, w, 27, brick);
    this.fill(x0, gy - 27, 1, 27, shade(brick, 0.8));
    this.fill(x0 - 1, gy - 28, w + 2, 1, p.metalDark);
    for (let k = 0; k < 4; k++) {
      const x = x0 + 1 + k * 10;
      this.fill(x, gy - 26, 8, 16, white);
      this.addWindow(x + 1, gy - 25, 6, 5, 0.5);
      this.addWindow(x + 1, gy - 17, 6, 5, 0.5);
      this.fill(x, gy - 19, 8, 1, p.metalDark);
      this.fill(x, gy - 11, 8, 1, p.metalDark);
    }
    // Glass along the street, and a steel canopy over the way in.
    this.pane(x0 + 1, gy - 8, w - 2, 8);
    for (let x = x0 + 5; x < x0 + w - 1; x += 5) this.fill(x, gy - 8, 1, 8, p.metalDark);
    this.fill(x0 + 16, gy - 7, 3, 7, shade(p.windowDark, 0.7));
    this.fill(x0 + 12, gy - 10, 12, 1, p.metalDark);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Street

  private street() {
    const { W, H, gy, p, rand, cx } = this;
    this.fill(0, gy, W, 12, p.sidewalk);
    this.fill(0, gy + 6, W, 1, p.seam);
    for (let x = 0; x < W; x += 10) this.fill(x, gy, 1, 12, p.seam);
    this.fill(0, gy + 12, W, 1, mix(p.curb, WHITE, 0.15));
    this.fill(0, gy + 13, W, 1, p.curb);
    // Congress Avenue comes in through the sidewalk, with a crossing over its mouth.
    this.fill(cx - 15, gy, 30, 14, p.road);
    for (let x = cx - 13; x < cx + 13; x += 4) this.fill(x, gy + 3, 2, 8, p.crosswalk);
    // Road, with grit, a dashed centre line and a crosswalk.
    this.fill(0, gy + 14, W, H - gy - 14, p.road);
    for (let k = 0; k < (W * (H - gy)) / 30; k++) {
      this.fill(Math.floor(rand() * W), gy + 15 + Math.floor(rand() * (H - gy - 15)), 1, 1, p.roadSpeck);
    }
    for (let x = 0; x < W; x += 12) this.fill(x, gy + 25, 6, 1, p.roadLine);
    // The crosswalk is just east of the avenue.
    this.crossX = cx + 22;
    for (let k = 0; k < 6; k++) this.fill(this.crossX + k * 4, gy + 15, 2, H - gy - 16, p.crosswalk);

    // A traffic signal by the crosswalk.
    const sx = this.crossX - 4;
    this.fill(sx, gy - 18, 1, 22, p.pole);
    this.fill(sx - 1, gy - 26, 3, 8, p.metalDark);
    this.signal = { x: sx, y: gy - 25 };

    // Lamps, trees, benches and hydrants along the back of the sidewalk.
    this.lamps = [];
    for (let x = 6 + Math.floor(rand() * 20); x < W - 4; x += 34 + Math.floor(rand() * 24)) {
      const r = rand();
      // Nothing stands in the mouth of the avenue.
      if (Math.abs(x - sx) < 8 || Math.abs(x - cx) < 20) continue;
      if (r < 0.45) {
        this.fill(x, gy - 24, 1, 27, p.pole);
        this.fill(x - 1, gy + 2, 3, 1, p.pole);
        this.fill(x, gy - 24, 5, 1, p.pole);
        this.fill(x + 3, gy - 23, 3, 2, p.lamp);
        this.lamps.push(x + 4);
      } else if (r < 0.8) {
        this.fill(x - 3, gy + 1, 7, 2, shade(p.curb, 0.85));
        this.fill(x, gy - 8, 1, 9, p.trunk);
        for (let dy = -6; dy <= 5; dy++) {
          for (let dx = -6; dx <= 6; dx++) {
            const edge = rand() * 6;
            const leaf = pick(p.leaves, rand());
            if (dx * dx + dy * dy * 1.4 <= 34 + edge) this.fill(x + dx, gy - 14 + dy, 1, 1, leaf);
          }
        }
      } else if (r < 0.9) {
        this.fill(x - 4, gy, 9, 1, p.wood);
        this.fill(x - 4, gy - 3, 9, 1, p.wood);
        this.fill(x - 3, gy + 1, 1, 2, p.metalDark);
        this.fill(x + 3, gy + 1, 1, 2, p.metalDark);
      } else {
        this.fill(x, gy - 2, 3, 5, p.signs[0]);
        this.fill(x - 1, gy - 1, 5, 1, shade(p.signs[0], 0.8));
        this.fill(x, gy - 3, 3, 1, shade(p.signs[0], 0.8));
      }
    }
    // After dark each lamp throws a cone of warm light down onto the sidewalk.
    if (p.lights > 0.05) {
      for (const gx of this.lamps) {
        for (let dy = 0; dy < 36; dy++) {
          const half = 1 + dy * 0.45;
          this.fill(gx - half, gy - 21 + dy, half * 2 + 1, 1, p.glow, 0.1 * p.lights * (1 - dy / 40));
        }
      }
    }
  }

  /** Snow settles on every ledge, roof and treetop, and across the ground. */
  private snowfall() {
    const { ctx, W, H, gy, p } = this;
    const data = ctx.getImageData(0, 0, W, gy).data;
    const solid = (x: number, y: number) => data[(y * W + x) * 4 + 3] > 200;
    for (let x = 0; x < W; x++) {
      for (let y = 1; y < gy; y++) {
        if (solid(x, y) && !solid(x, y - 1)) this.fill(x, y, 1, 1, p.snow);
      }
    }
    this.fill(0, gy, W, 12, p.snow, 0.7);
    this.fill(0, gy + 12, W, 2, p.snow, 0.85);
    this.fill(0, gy + 14, W, H - gy - 14, p.snow, 0.22);
    // Tyre tracks stay dark.
    for (const y of [gy + 19, gy + 22, gy + 31, gy + 34]) this.fill(0, y, W, 1, p.road, 0.5);
  }

  /** A wet road is darker, and shines under the lamps. */
  private puddles() {
    const { W, H, gy, p, rand } = this;
    this.fill(0, gy + 14, W, H - gy - 14, [0, 0, 0], 0.22);
    this.fill(0, gy, W, 12, [0, 0, 0], 0.1);
    for (const gx of this.lamps) {
      for (let y = gy + 15; y < H; y += 2) this.fill(gx - 1, y, 3, 1, p.lamp, 0.22 * Math.max(p.lights, 0.25));
    }
    for (let k = 0; k < W / 14; k++) {
      const w = 5 + Math.floor(rand() * 10);
      this.fill(Math.floor(rand() * W), gy + 16 + Math.floor(rand() * (H - gy - 18)), w, 1, p.windowLit[2], 0.16);
    }
  }
}
