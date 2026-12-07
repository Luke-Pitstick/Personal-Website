import type { Env, Rgb } from './env';
import { mix, shade, type Palette } from './palette';
import { drawText, style } from './pen';

/**
 * Bakes the still part of the scene: a pixel-art take on downtown Austin and the street in front of it.
 * The towers are drawn from memory of the real skyline's shapes, not traced: the stepped glass crown of the
 * Frost Bank Tower, the offset stack of The Independent, the rounded Austonian, the sail of Block 185, the
 * 360 Condominiums spire, Sixth and Guadalupe, the Fairmont's fin, with the Capitol dome and the UT Tower between.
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
}

const WHITE: Rgb = [255, 255, 255];
// Sidewalk rows below the buildings; the street below that is 26 rows.
export const STREET = 38;
const SHOP = 12;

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

type Landmark = 'condo360' | 'guadalupe' | 'sail' | 'independent' | 'capitol' | 'frost' | 'austonian' | 'fairmont';

// West to east, with each one's width and its height as a share of the sky.
const LANDMARKS: [Landmark, number, number][] = [
  ['condo360', 24, 0.6],
  ['guadalupe', 32, 0.86],
  ['sail', 30, 0.5],
  ['independent', 28, 0.8],
  ['capitol', 52, 0],
  ['frost', 30, 0.62],
  ['austonian', 20, 0.78],
  ['fairmont', 26, 0.54],
];
const GAP = 4;

export class Skyline {
  windows: Win[] = [];
  beacons: { x: number; y: number; phase: number }[] = [];
  crossX = 0;
  signal = { x: 0, y: 0 };
  private rand: () => number;
  private litRand: () => number;
  private lamps: number[] = [];
  private billboards = 0;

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
  }

  build() {
    const { ctx, W, H } = this;
    ctx.clearRect(0, 0, W, H);
    this.far();
    this.near();
    this.street();
    if (this.env.weather === 'snow') this.snowfall();
    if (this.env.wet) this.puddles();
  }

  private fill(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1) {
    if (w <= 0 || h <= 0) return;
    this.ctx.fillStyle = style(c, alpha);
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  private addWindow(x: number, y: number, w: number, h: number, share = 0.42) {
    const win = { x, y, w, h, lit: this.litRand() < share, tone: this.litRand() };
    this.windows.push(win);
    this.paintWindow(win);
  }

  paintWindow(win: Win) {
    const p = this.p;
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
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Skyline

  private far() {
    const { W, gy, p, rand } = this;
    for (let x = -Math.floor(rand() * 10); x < W; ) {
      const w = 10 + Math.floor(rand() * 20);
      const h = Math.floor(gy * (0.24 + rand() * 0.3));
      this.fill(x, gy - h, w, h, p.far);
      const spire = rand() < 0.2;
      if (spire) this.fill(x + Math.floor(w / 2), gy - h - 10, 1, 10, p.far);
      for (let yy = gy - h + 3; yy < gy - 2; yy += 4) {
        for (let xx = x + 2; xx < x + w - 1; xx += 3) {
          if (rand() < 0.1) this.fill(xx, yy, 1, 1, p.farWindow);
        }
      }
      x += w;
    }
  }

  private near() {
    const { W, gy, rand } = this;
    const total = LANDMARKS.reduce((sum, [, w]) => sum + w + GAP, -GAP);
    // The Capitol sits at the middle of the screen, with the towers either side of it.
    let before = 0;
    for (const [name, w] of LANDMARKS) {
      if (name === 'capitol') break;
      before += w + GAP;
    }
    const start = Math.round(W / 2 - before - 26);

    // Ordinary blocks fill the edges, kept low so the landmarks stand clear.
    const filler = (x: number, w: number) => {
      const kind = rand();
      const h = Math.floor(gy * (0.2 + rand() * 0.22));
      if (kind < 0.5) this.brick(x, w, gy - h);
      else if (kind < 0.78) this.office(x, w, gy - h);
      else this.deco(x, w, gy - h);
    };
    for (let x = start - GAP; x > 0; ) {
      const w = 24 + Math.floor(rand() * 22);
      x -= w;
      filler(x, w);
      x -= rand() < 0.4 ? 2 + Math.floor(rand() * 5) : 0;
    }
    for (let x = start + total + GAP; x < W; ) {
      const w = 24 + Math.floor(rand() * 22);
      filler(x, w);
      x += w + (rand() < 0.4 ? 2 + Math.floor(rand() * 5) : 0);
    }

    let x = start;
    for (const [name, w, share] of LANDMARKS) {
      const top = gy - Math.floor(gy * share);
      switch (name) {
        case 'condo360':
          this.condo360(x, w, top);
          break;
        case 'guadalupe':
          this.guadalupe(x, w, top);
          break;
        case 'sail':
          this.sail(x, w, top);
          break;
        case 'independent':
          this.independent(x, w, top);
          break;
        case 'capitol':
          this.utTower(x + w - 8);
          this.capitol(x + Math.floor(w / 2));
          break;
        case 'frost':
          this.frost(x, w, top);
          break;
        case 'austonian':
          this.austonian(x, w, top);
          break;
        case 'fairmont':
          this.fairmont(x, w, top);
          break;
      }
      x += w + GAP;
    }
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

  private frost(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 30, w, gy - SHOP);
    this.glass(x0 + 3, top + 20, w - 6, top + 30);
    // The crown: glass folding in to a point, lit white at night.
    for (let k = 0; k < 10; k++) {
      const cw = w - 8 - k * 2;
      if (cw <= 0) break;
      const cx = x0 + 4 + k;
      this.fill(cx, top + 18 - k * 2, cw, 2, k % 2 ? p.crown : shade(p.crown, 0.9));
      this.fill(cx, top + 18 - k * 2, 1, 2, shade(p.crown, 0.78));
      this.fill(cx + Math.floor(cw / 2), top + 18 - k * 2, 1, 2, mix(p.crown, WHITE, 0.4));
    }
    if (p.lights > 0.3) this.fill(x0 + 2, top - 3, w - 4, 26, [236, 244, 255], 0.07 * p.lights);
    this.shopfront(x0, w, shade(p.glass[0], 0.8));
  }

  private independent(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const bottom = gy - SHOP;
    const blocks = 5;
    const bh = Math.floor((bottom - top - 12) / blocks);
    // Stacked blocks, each pushed a little off the one below.
    for (let i = 0; i < blocks; i++) {
      const off = i % 2 ? 3 : -2;
      const y = top + 12 + i * bh;
      const bot = i === blocks - 1 ? bottom : y + bh;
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
    this.shopfront(x0, w, shade(p.glass[2], 0.8));
  }

  private austonian(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 5, w, gy - SHOP, 1, 0.2);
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
    this.fill(x0 + Math.floor(w / 2) - 1, top + 10, 2, gy - SHOP - top - 10, mix(p.glass[3], WHITE, 0.2));
    this.shopfront(x0, w, shade(p.glass[2], 0.85));
  }

  private condo360(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 22, w, gy - SHOP, 2, 0.3);
    this.glass(x0 + 4, top + 10, w - 8, top + 22, 2, 0.3);
    this.fill(x0 + 7, top + 6, w - 14, 4, p.roof);
    // Balconies down both edges.
    for (let y = top + 26; y < gy - SHOP - 2; y += 4) {
      this.fill(x0 - 1, y, 2, 1, p.roof);
      this.fill(x0 + w - 1, y, 2, 1, p.roof);
    }
    const sx = x0 + Math.floor(w / 2);
    this.fill(sx - 1, top - 2, 3, 8, p.roof);
    this.fill(sx, top - 26, 1, 24, p.metalDark);
    this.beacons.push({ x: sx, y: top - 27, phase: 1 });
    this.shopfront(x0, w, shade(p.glass[4], 0.8));
  }

  private guadalupe(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const mid = top + Math.floor((gy - top) * 0.42);
    this.glass(x0, top + 5, w - 9, mid);
    this.glass(x0, mid, w, gy - SHOP);
    // A planted terrace on the shoulder.
    this.fill(x0 + w - 9, mid - 1, 9, 1, p.roof);
    for (let x = x0 + w - 8; x < x0 + w - 1; x += 2) this.fill(x, mid - 3, 2, 2, pick(p.leaves, this.rand()));
    this.fill(x0 + 2, top, w - 13, 5, p.roof);
    this.fill(x0 + 3, top + 1, w - 15, 1, p.metalDark);
    this.beacons.push({ x: x0 + 4, y: top - 1, phase: 3 });
    this.shopfront(x0, w, shade(p.glass[0], 0.8));
  }

  /** Block 185: one side leans back in a curve, like a sail. */
  private sail(x0: number, w: number, top: number) {
    const { gy, p } = this;
    const bottom = gy - SHOP;
    const a = p.glass[4];
    const b = p.glass[5];
    const edge = (y: number) => {
      const t = Math.min(1, (y - top) / ((bottom - top) * 0.7));
      return x0 + Math.round((w - 9) * (1 - t) ** 1.8);
    };
    for (let y = top; y < bottom; y++) {
      const left = edge(y);
      for (let x = left; x < x0 + w; x++) this.fill(x, y, 1, 1, (y - top) % 4 === 0 ? shade(a, 0.84) : (x - x0) % 4 < 2 ? a : b);
      this.fill(left, y, 1, 1, mix(b, WHITE, 0.45));
    }
    for (let y = top + 1; y < bottom - 3; y += 4) {
      for (let x = x0 + 1; x < x0 + w - 2; x += 4) {
        if (x > edge(y + 3) && this.litRand() < 0.24) this.addWindow(x, y, 3, 3, 0.8);
      }
    }
    this.shopfront(x0, w, shade(a, 0.8));
  }

  private fairmont(x0: number, w: number, top: number) {
    const { gy, p } = this;
    this.glass(x0, top + 4, w, gy - SHOP, 0, 0.34);
    this.fill(x0 - 1, top + 2, w + 2, 2, p.roof);
    // A lit fin runs up one corner and past the roof.
    const fin = mix(p.roof, [255, 236, 200], p.lights * 0.9);
    this.fill(x0 + w - 5, top - 16, 2, 20, fin);
    if (p.lights > 0.3) this.fill(x0 + w - 7, top - 18, 6, 22, [255, 236, 200], 0.1 * p.lights);
    this.shopfront(x0, w, shade(p.glass[0], 0.8));
  }

  /** The Texas State Capitol: pink granite, floodlit after dark. */
  private capitol(cx: number) {
    const { gy, p } = this;
    const c = p.floodlit;
    const lo = shade(c, 0.82);
    const hi = mix(c, WHITE, 0.25);
    // Lawn and wings.
    this.fill(cx - 26, gy - 2, 52, 2, p.leaves[2]);
    this.fill(cx - 24, gy - 13, 48, 11, c);
    this.fill(cx - 24, gy - 13, 48, 1, hi);
    for (let x = cx - 22; x < cx + 22; x += 3) {
      this.fill(x, gy - 10, 1, 3, p.windowDark);
      this.fill(x, gy - 5, 1, 3, p.windowDark);
    }
    // Portico.
    this.fill(cx - 8, gy - 17, 16, 15, c);
    for (let k = 0; k < 4; k++) this.fill(cx - 7 + k * 2, gy - 20 + k, 14 - k * 4, 1, hi);
    for (let x = cx - 7; x <= cx + 6; x += 2) this.fill(x, gy - 15, 1, 12, hi);
    this.fill(cx - 2, gy - 7, 4, 5, p.windowDark);
    // Drum, dome, lantern, and the statue on top.
    this.fill(cx - 7, gy - 30, 14, 10, c);
    this.fill(cx - 8, gy - 21, 16, 1, hi);
    for (let x = cx - 6; x < cx + 7; x += 2) this.fill(x, gy - 29, 1, 7, lo);
    for (let dy = 1; dy <= 8; dy++) {
      const half = Math.floor(Math.sqrt(64 - dy * dy) * 0.95);
      this.fill(cx - half, gy - 30 - dy, half * 2, 1, dy % 3 === 0 ? lo : c);
      this.fill(cx - half, gy - 30 - dy, 1, 1, lo);
      this.fill(cx - 1, gy - 30 - dy, 1, 1, hi);
    }
    this.fill(cx - 2, gy - 43, 4, 5, c);
    this.fill(cx - 2, gy - 43, 4, 1, hi);
    this.fill(cx - 1, gy - 45, 2, 2, lo);
    this.fill(cx, gy - 48, 1, 3, hi);
    if (p.lights > 0.3) this.fill(cx - 12, gy - 46, 24, 46, [255, 214, 176], 0.07 * p.lights);
    // Flags either side of the walk.
    for (const fx of [cx - 16, cx + 15]) {
      this.fill(fx, gy - 22, 1, 9, p.pole);
      this.fill(fx + 1, gy - 22, 3, 2, fx < cx ? p.signs[0] : p.signs[1]);
    }
  }

  /** The UT Tower, further off: limestone by day, lit burnt orange at night. */
  private utTower(cx: number) {
    const { gy, p } = this;
    const stone = mix(p.limestone, p.far, 0.3);
    const h = Math.floor(gy * 0.36);
    this.fill(cx - 4, gy - h, 8, h, stone);
    this.fill(cx - 4, gy - h, 1, h, shade(stone, 0.85));
    for (let y = gy - h + 16; y < gy - 14; y += 3) this.fill(cx - 2, y, 4, 1, shade(stone, 0.8));
    // Observation deck, clock, and lantern.
    const top = mix(stone, p.burntOrange, 0.3 + p.lights * 0.7);
    this.fill(cx - 5, gy - h + 12, 10, 1, shade(stone, 0.75));
    this.fill(cx - 4, gy - h, 8, 12, top);
    this.fill(cx - 2, gy - h + 3, 4, 4, mix(p.limestone, WHITE, 0.4));
    this.fill(cx - 1, gy - h + 4, 1, 2, p.metalDark);
    this.fill(cx - 3, gy - h - 5, 6, 5, top);
    this.fill(cx - 2, gy - h - 8, 4, 3, top);
    this.fill(cx, gy - h - 11, 1, 3, p.metalDark);
    if (p.lights > 0.3) this.fill(cx - 6, gy - h - 9, 12, 22, [255, 140, 40], 0.1 * p.lights);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Ordinary blocks

  private cornice(x: number, w: number, y: number, wall: Rgb) {
    this.fill(x - 1, y, w + 2, 1, mix(wall, WHITE, 0.18));
    this.fill(x, y + 1, w, 1, shade(wall, 0.75));
  }

  private brick(x0: number, w: number, top: number) {
    const { gy, p, rand } = this;
    const wall = pick(p.walls, rand());
    const mortar = shade(wall, 0.9);
    this.fill(x0, top, w, gy - top, wall);
    for (let y = top + 3; y < gy - SHOP; y += 3) {
      for (let x = x0 + ((y / 3) % 2) * 3; x < x0 + w; x += 6) this.fill(x, y, 1, 1, mortar);
    }
    this.fill(x0, top, 1, gy - top, shade(wall, 0.82));
    this.cornice(x0, w, top, wall);
    const cols = Math.floor((w - 4) / 6);
    const left = x0 + Math.floor((w - cols * 6) / 2) + 1;
    for (let y = top + 5; y < gy - 18; y += 8) {
      for (let k = 0; k < cols; k++) {
        this.addWindow(left + k * 6, y, 3, 4);
        this.fill(left + k * 6 - 1, y + 4, 5, 1, mix(wall, WHITE, 0.15));
      }
    }
    // A fire escape down one side.
    if (w >= 32 && rand() < 0.6) {
      const fx = left + (cols - 2) * 6 - 2;
      for (let y = top + 9; y < gy - 18; y += 8) {
        this.fill(fx, y + 1, 12, 1, p.metalDark);
        for (let k = 0; k < 12; k += 2) this.fill(fx + k, y - 1, 1, 2, p.metalDark);
        for (let k = 0; k < 6; k++) this.fill(fx + 2 + k, y + 2 + k, 1, 1, p.metalDark);
      }
    }
    this.shopfront(x0, w, wall);
    this.rooftop(x0, w, top);
  }

  private office(x0: number, w: number, top: number) {
    const { gy, p, rand } = this;
    this.glass(x0, top + 2, w, gy - SHOP, Math.floor(rand() * 3), 0.2);
    this.fill(x0 - 1, top, w + 2, 2, p.roof);
    this.shopfront(x0, w, shade(p.glass[0], 0.8));
    this.rooftop(x0, w, top);
  }

  private deco(x0: number, w: number, top: number) {
    const { gy, p, rand } = this;
    const wall = pick(p.walls, rand());
    const h = gy - top;
    const tiers: [number, number, number][] = [
      [x0, top + Math.floor(h * 0.3), w],
      [x0 + 4, top + Math.floor(h * 0.14), w - 8],
      [x0 + 8, top, w - 16],
    ];
    for (const [x, y, tw] of tiers) {
      if (tw <= 2) continue;
      this.fill(x, y, tw, gy - y, wall);
      this.cornice(x, tw, y, wall);
    }
    for (const [x, y, tw] of tiers) {
      const stop = x === x0 ? gy - 16 : tiers[0][1] - 2;
      for (let yy = y + 4; yy < stop; yy += 6) {
        for (let xx = x + 3; xx < x + tw - 3; xx += 5) this.addWindow(xx, yy, 2, 4);
      }
    }
    this.shopfront(x0, w, wall);
  }

  private shopfront(x0: number, w: number, wall: Rgb) {
    const { gy, p, rand } = this;
    this.fill(x0, gy - SHOP, w, SHOP, shade(wall, 0.8));
    this.fill(x0 + 1, gy - SHOP, w - 2, 2, pick(p.signs, rand()));
    // Striped awning with a scalloped edge.
    const stripe = pick(p.signs, rand());
    for (let x = x0 + 2; x < x0 + w - 2; x++) {
      const c = Math.floor((x - x0) / 2) % 2 ? stripe : mix(stripe, WHITE, 0.6 - p.lights * 0.3);
      this.fill(x, gy - 10, 1, 2, c);
      if (x % 2 === 0) this.fill(x, gy - 8, 1, 1, c);
    }
    // Display window, warm after dark, and a door.
    const door = x0 + Math.floor(w * 0.68);
    this.fill(x0 + 3, gy - 7, door - x0 - 5, 6, mix(p.windowLit[1], p.windowDark, 0.2));
    for (let x = x0 + 5; x < door - 3; x += 4) this.fill(x, gy - 4, 2, 3, pick(p.shirts, rand()), 0.85);
    this.fill(door, gy - 8, 4, 8, shade(p.windowDark, 0.8));
    this.fill(door + 3, gy - 4, 1, 1, p.lamp);
    // Now and then a neon sign hangs off the front.
    if (rand() < 0.35) {
      const k = Math.floor(rand() * p.signs.length);
      const nx = x0 + w - 4;
      this.fill(nx, gy - 24, 3, 11, p.signs[k]);
      for (let y = gy - 23; y < gy - 14; y += 2) this.fill(nx + 1, y, 1, 1, mix(p.signs[k], WHITE, 0.3 + p.lights * 0.6));
      this.fill(nx - 2, gy - 26, 7, 15, p.neon[k], 0.14 * p.lights);
    }
  }

  private rooftop(x0: number, w: number, top: number) {
    const { p, rand } = this;
    const r = rand();
    if (r < 0.25) {
      const ax = x0 + 3 + Math.floor(rand() * (w - 6));
      const h = 6 + Math.floor(rand() * 8);
      this.fill(ax, top - h, 1, h, p.metalDark);
      this.fill(ax - 1, top - Math.floor(h / 2), 3, 1, p.metalDark);
      this.beacons.push({ x: ax, y: top - h - 1, phase: rand() * 6 });
    } else if (r < 0.45 && w >= 30) {
      // Water tower on legs.
      const tx = x0 + w - 13;
      this.fill(tx + 1, top - 4, 1, 4, p.metalDark);
      this.fill(tx + 7, top - 4, 1, 4, p.metalDark);
      this.fill(tx, top - 11, 9, 7, p.wood);
      for (let y = top - 10; y < top - 4; y += 2) this.fill(tx, y, 9, 1, shade(p.wood, 0.8));
      this.fill(tx + 1, top - 12, 7, 1, shade(p.wood, 0.7));
      this.fill(tx + 3, top - 13, 3, 1, shade(p.wood, 0.7));
    } else if (r < 0.75 && w >= 30) {
      // A billboard.
      const words = ['tacos', ' atx ', ' bbq ', 'howdy'];
      const k = this.billboards++ % words.length;
      const bx = x0 + 4;
      this.fill(bx + 3, top - 4, 1, 4, p.metalDark);
      this.fill(bx + 17, top - 4, 1, 4, p.metalDark);
      this.fill(bx, top - 14, 21, 10, p.signs[[4, 1, 0, 3][k]]);
      this.fill(bx, top - 14, 21, 1, p.metalDark);
      drawText(this.ctx, words[k], bx + 1, top - 11, mix(p.snow, WHITE, p.lights));
      this.fill(bx - 2, top - 16, 25, 14, p.neon[[4, 1, 0, 3][k]], 0.12 * p.lights);
    } else {
      // Air conditioning units.
      for (let k = 0; k < 1 + Math.floor(rand() * 3); k++) {
        const ux = x0 + 3 + Math.floor(rand() * (w - 9));
        this.fill(ux, top - 3, 5, 3, p.roof);
        this.fill(ux + 1, top - 2, 3, 1, p.metalDark);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Street

  private street() {
    const { W, H, gy, p, rand } = this;
    this.fill(0, gy, W, 12, p.sidewalk);
    this.fill(0, gy + 6, W, 1, p.seam);
    for (let x = 0; x < W; x += 10) this.fill(x, gy, 1, 12, p.seam);
    this.fill(0, gy + 12, W, 1, mix(p.curb, WHITE, 0.15));
    this.fill(0, gy + 13, W, 1, p.curb);
    // Road, with grit, a dashed centre line and a crosswalk.
    this.fill(0, gy + 14, W, H - gy - 14, p.road);
    for (let k = 0; k < (W * (H - gy)) / 30; k++) {
      this.fill(Math.floor(rand() * W), gy + 15 + Math.floor(rand() * (H - gy - 15)), 1, 1, p.roadSpeck);
    }
    for (let x = 0; x < W; x += 12) this.fill(x, gy + 25, 6, 1, p.roadLine);
    this.crossX = Math.floor(W * 0.64);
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
      if (Math.abs(x - sx) < 8) continue;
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
