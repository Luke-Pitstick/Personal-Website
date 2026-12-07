import { DARK, LIGHT, mix, shade, type Palette, type Rgb } from './palette';
import { Pen, clamp, drawText, style, textWidth } from './pen';
import { SIZE, drawSprite, type Kind, type Look, type WalkerKind } from './sprites';

/**
 * An animated pixel-art city: a skyline with flickering windows, a sidewalk of people and robots, traffic that stops
 * at the crosswalk, and drones overhead. It is drawn on a small canvas, one canvas pixel per art pixel, and scaled
 * up with nearest-neighbour sampling. The buildings and street are baked once; only what moves is redrawn.
 */

export type CityStats = { people: number; robots: number };
type Box = { left: number; top: number; right: number; bottom: number };

const STEP = 1 / 60;
const MAX_STEPS = 4;
// Below the buildings: 12 rows of sidewalk, a 2-row curb, then a 24-row road with two lanes.
const STREET = 38;
const MAX_WALKERS = 60;
const MEASURE_EVERY_FRAMES = 30;
// Content boxes closer than this (in CSS pixels) fade as one, so there's no stripe of city between them.
const MERGE_GAP = 48;
const INTERACTIVE = "a, button, input, textarea, select, label, [role='button'], [data-city-ignore]";
const AVOID_TARGETS = '[data-city-avoid]';
const SPAWN_ORDER: WalkerKind[] = ['person', 'biped', 'kid', 'roller', 'person', 'dog', 'courier'];
const GREETINGS: Record<WalkerKind, string[]> = {
  person: ['hi', 'hey', 'yo', ':)'],
  kid: ['hi!', 'wow', ':)'],
  biped: ['01', 'hi', 'beep'],
  roller: ['bzz', '01', '...'],
  dog: ['arf', '<3'],
  courier: ['beep', '<3', 'hi'],
};
const HUMANS = new Set<Kind>(['person', 'kid']);
const ROBOTS = new Set<Kind>(['biped', 'roller', 'dog', 'courier', 'drone']);
const VEHICLES = new Set<Kind>(['car', 'robotaxi', 'bus']);
// Traffic light cycle, in seconds: green, then amber, then red.
const LIGHT_CYCLE = [8, 2, 6];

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
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

interface Agent {
  id: number;
  kind: Kind;
  /** Left edge, in art pixels. */
  x: number;
  /** Drones only: top edge. */
  y: number;
  dir: 1 | -1;
  speed: number;
  /** Walkers: 0 back, 1 front. Vehicles: 0 upper lane (heading left), 1 lower lane (heading right). */
  lane: number;
  fromLane: number;
  laneT: number;
  dist: number;
  pause: number;
  face: 1 | -1;
  bubble: string;
  bubbleT: number;
  greetCooldown: number;
  look: Look;
  phase: number;
  spawnT: number;
}

interface Win {
  x: number;
  y: number;
  w: number;
  h: number;
  lit: boolean;
  tone: number;
}

export class CityEngine {
  private ctx: CanvasRenderingContext2D;
  private city = document.createElement('canvas');
  private cityCtx: CanvasRenderingContext2D;
  private pen = new Pen();
  private palette: Palette;
  private scale = 4;
  private W = 0;
  private H = 0;
  private gy = 0;
  private crossX = 0;
  private billboards = 0;

  private windows: Win[] = [];
  private beacons: { x: number; y: number; phase: number }[] = [];
  private stars: { x: number; y: number; big: boolean; phase: number; speed: number }[] = [];
  private clouds: { x: number; y: number; px: [number, number, boolean][]; speed: number; w: number }[] = [];
  private birds: { x: number; y: number; vx: number; phase: number }[] = [];
  private meteor: { x: number; y: number; life: number } | null = null;
  private moon = { x: 0, y: 0 };
  private signal = { x: 0, y: 0 };

  private agents: Agent[] = [];
  private nextId = 1;
  private spawned = 0;
  private time = 0;
  private flickerT = 0;
  private pointer = { x: -1e4, y: -1e4, active: false };
  private avoid: Box[] = [];
  private avoidKey = '';

  private raf = 0;
  private last = 0;
  private acc = 0;
  private frames = 0;
  private visible = true;
  private disposed = false;
  private reported = { people: -1, robots: -1 };
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private resizeObserver = new ResizeObserver(() => this.resize());
  private intersectionObserver = new IntersectionObserver(([entry]) => {
    this.visible = entry.isIntersecting;
    this.schedule();
  });
  private themeObserver = new MutationObserver(() => this.syncTheme());

  constructor(
    private canvas: HTMLCanvasElement,
    private onStats: (stats: CityStats) => void
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.cityCtx = this.city.getContext('2d')!;
    this.palette = document.documentElement.classList.contains('dark') ? DARK : LIGHT;
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.intersectionObserver.observe(canvas);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    this.reducedMotion.addEventListener('change', this.schedule);
    document.addEventListener('visibilitychange', this.schedule);
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('click', this.onClick);
    document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('blur', this.onPointerLeave);
    this.resize();
    this.schedule();
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    this.themeObserver.disconnect();
    this.reducedMotion.removeEventListener('change', this.schedule);
    document.removeEventListener('visibilitychange', this.schedule);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('click', this.onClick);
    document.documentElement.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('blur', this.onPointerLeave);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Lifecycle

  private syncTheme() {
    const next = document.documentElement.classList.contains('dark') ? DARK : LIGHT;
    if (next === this.palette) return;
    this.palette = next;
    this.build();
    for (const a of this.agents) this.recolor(a);
    if (this.reducedMotion.matches) this.drawStill();
  }

  private resize() {
    const host = this.canvas.parentElement ?? this.canvas;
    const rect = host.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    // Art pixels a few screen pixels across: chunkier on wide screens, finer on phones.
    this.scale = clamp(Math.round(rect.width / 360), 3, 6);
    const W = Math.ceil(rect.width / this.scale);
    const H = Math.ceil(rect.height / this.scale);
    if (W === this.W && H === this.H) return;
    this.W = W;
    this.H = H;
    for (const c of [this.canvas, this.city]) {
      c.width = W;
      c.height = H;
    }
    // Pinned to the bottom-left, so the street is never cut off; any spare fraction of a pixel falls off the top.
    this.canvas.style.width = `${W * this.scale}px`;
    this.canvas.style.height = `${H * this.scale}px`;
    this.gy = Math.max(40, H - STREET);
    this.build();
    this.populate();
    this.measureContent(true);
    this.report();
    if (this.reducedMotion.matches) this.drawStill();
  }

  private schedule = () => {
    cancelAnimationFrame(this.raf);
    if (this.disposed || !this.visible || document.hidden) return;
    if (this.reducedMotion.matches) {
      this.drawStill();
      return;
    }
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      this.step(STEP);
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    if (++this.frames % MEASURE_EVERY_FRAMES === 0) this.measureContent(false);
    this.render();
    this.report();
    this.raf = requestAnimationFrame(this.frame);
  };

  // Reduced motion: let everyone spread out, then hold one frame.
  private drawStill() {
    if (this.time < 3) for (let i = 0; i < 180; i++) this.step(STEP);
    this.measureContent(false);
    this.render();
    this.report();
  }

  private report() {
    let people = 0;
    let robots = 0;
    for (const a of this.agents) {
      if (HUMANS.has(a.kind)) people++;
      else if (ROBOTS.has(a.kind)) robots++;
    }
    if (people === this.reported.people && robots === this.reported.robots) return;
    this.reported = { people, robots };
    this.onStats(this.reported);
  }

  /** Content over the city carries data-city-avoid; the city fades beneath it so the text stays readable. */
  private measureContent(force: boolean) {
    const origin = this.canvas.getBoundingClientRect();
    const boxes = Array.from(document.querySelectorAll(AVOID_TARGETS), (el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.height > 0)
      .sort((a, b) => a.top - b.top);
    const merged: Box[] = [];
    for (const b of boxes) {
      const near = merged.find(
        (m) => b.top - m.bottom < MERGE_GAP && b.left - m.right < MERGE_GAP && m.left - b.right < MERGE_GAP
      );
      if (near) {
        near.left = Math.min(near.left, b.left);
        near.right = Math.max(near.right, b.right);
        near.bottom = Math.max(near.bottom, b.bottom);
      } else merged.push({ left: b.left, top: b.top, right: b.right, bottom: b.bottom });
    }
    const s = this.scale;
    this.avoid = merged.map((b) => ({
      left: Math.floor((b.left - origin.left) / s),
      top: Math.floor((b.top - origin.top) / s),
      right: Math.ceil((b.right - origin.left) / s),
      bottom: Math.ceil((b.bottom - origin.top) / s),
    }));
    const key = this.avoid.map((b) => `${b.left},${b.top},${b.right},${b.bottom}`).join(';');
    if (force || key !== this.avoidKey) this.avoidKey = key;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The static city

  private fill(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1) {
    if (w <= 0 || h <= 0) return;
    const ctx = this.cityCtx;
    ctx.fillStyle = style(c, alpha);
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  private build() {
    const { W, H, gy, palette: p } = this;
    const ctx = this.cityCtx;
    ctx.clearRect(0, 0, W, H);
    this.windows = [];
    this.beacons = [];
    this.billboards = 0;
    const rand = rng(W * 131 + H);

    // Far skyline: quiet blocks with the odd lit window and a few spires.
    for (let x = -Math.floor(rand() * 10); x < W; ) {
      const w = 10 + Math.floor(rand() * 22);
      const h = Math.floor(gy * (0.36 + rand() * 0.34));
      this.fill(x, gy - h, w, h, p.far);
      if (rand() < 0.25) this.fill(x + Math.floor(w / 2), gy - h - 6 - Math.floor(rand() * 10), 1, 8 + 10, p.far);
      for (let yy = gy - h + 3; yy < gy - 2; yy += 4) {
        for (let xx = x + 2; xx < x + w - 1; xx += 3) {
          if (rand() < (p.night ? 0.07 : 0.12)) this.fill(xx, yy, 1, 1, p.farWindow);
        }
      }
      x += w;
    }

    // Near buildings.
    for (let x = -Math.floor(rand() * 12); x < W; ) {
      const style = rand();
      const short = style > 0.86;
      const w = short ? 26 + Math.floor(rand() * 16) : 24 + Math.floor(rand() * 32);
      const h = short ? Math.floor(gy * (0.16 + rand() * 0.08)) : Math.floor(gy * (0.26 + rand() * 0.38));
      if (style < 0.48 || short) this.brick(x, w, gy - h, rand, short);
      else if (style < 0.72) this.tower(x, w, gy - h, rand);
      else this.deco(x, w, gy - h, rand);
      x += w + (rand() < 0.4 ? 2 + Math.floor(rand() * 7) : 0);
    }

    this.street(rand);

    // Sky features that don't move.
    this.moon = { x: Math.floor(W * 0.12) + 8, y: Math.floor(gy * 0.14) + 4 };
    this.stars = [];
    if (p.night) {
      const n = Math.round((W * gy) / 260);
      for (let k = 0; k < n; k++) {
        this.stars.push({
          x: Math.floor(rand() * W),
          y: Math.floor(rand() * gy * 0.75),
          big: rand() < 0.08,
          phase: rand() * 6.28,
          speed: 0.6 + rand() * 1.8,
        });
      }
    }
    if (this.clouds.length === 0 || this.clouds.some((c) => c.y > gy * 0.45)) this.makeClouds(rand);
  }

  private makeClouds(rand: () => number) {
    const { W, gy } = this;
    this.clouds = Array.from({ length: Math.max(2, Math.round(W / 110)) }, () => {
      const w = 18 + Math.floor(rand() * 22);
      const px: [number, number, boolean][] = [];
      // A few overlapping puffs, flat along the bottom.
      const puffs = 3 + Math.floor(rand() * 3);
      for (let k = 0; k < puffs; k++) {
        const cx = 4 + (k / (puffs - 1)) * (w - 8);
        const r = 3 + rand() * 3 + (k > 0 && k < puffs - 1 ? 2 : 0);
        for (let dy = -Math.ceil(r); dy <= 0; dy++) {
          for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
            if (dx * dx + dy * dy <= r * r) px.push([Math.round(cx + dx), Math.round(8 + dy), dy >= -1]);
          }
        }
      }
      return { x: rand() * W, y: 4 + Math.floor(rand() * gy * 0.35), px, speed: 1.5 + rand() * 2.5, w };
    });
  }

  private addWindow(x: number, y: number, w: number, h: number, rand: () => number, litShare = 0.42) {
    const win = { x, y, w, h, lit: rand() < litShare, tone: rand() };
    this.windows.push(win);
    this.paintWindow(win);
  }

  private paintWindow(win: Win) {
    const p = this.palette;
    if (win.lit) {
      const c = p.windowLit[Math.floor(win.tone * p.windowLit.length)];
      this.fill(win.x, win.y, win.w, win.h, c);
      this.fill(win.x, win.y, win.w, 1, mix(c, [255, 255, 255], 0.25));
      // Some lit rooms have a curtain half drawn.
      if (win.tone > 0.8 && win.w > 2) this.fill(win.x, win.y, 1, win.h, shade(c, 0.75));
    } else {
      this.fill(win.x, win.y, win.w, win.h, p.windowDark);
      this.fill(win.x + win.w - 1, win.y, 1, 1, mix(p.windowDark, [255, 255, 255], 0.18));
    }
  }

  private cornice(x: number, w: number, y: number, wall: Rgb) {
    this.fill(x - 1, y, w + 2, 1, mix(wall, [255, 255, 255], 0.18));
    this.fill(x, y + 1, w, 1, shade(wall, 0.75));
  }

  private brick(x0: number, w: number, top: number, rand: () => number, short: boolean) {
    const { gy, palette: p } = this;
    const wall = pick(p.walls, rand());
    const mortar = shade(wall, 0.88);
    this.fill(x0, top, w, gy - top, wall);
    for (let y = top + 3; y < gy - 12; y += 3) {
      for (let x = x0 + ((y / 3) % 2) * 3; x < x0 + w; x += 6) this.fill(x, y, 1, 1, mortar);
    }
    this.fill(x0, top, 1, gy - top, shade(wall, 0.82));
    this.cornice(x0, w, top, wall);

    // Windows on a grid with sills.
    const cols = Math.floor((w - 4) / 6);
    const left = x0 + Math.floor((w - cols * 6) / 2) + 1;
    for (let y = top + 5; y < gy - 18; y += 8) {
      for (let k = 0; k < cols; k++) {
        this.addWindow(left + k * 6, y, 3, 4, rand);
        this.fill(left + k * 6 - 1, y + 4, 5, 1, mix(wall, [255, 255, 255], 0.15));
      }
    }
    // A fire escape down one side.
    if (!short && w >= 32 && rand() < 0.55) {
      const fx = left + (cols - 2) * 6 - 2;
      const iron = shade(p.metalDark, p.night ? 0.8 : 1);
      for (let y = top + 9; y < gy - 18; y += 8) {
        this.fill(fx, y + 1, 12, 1, iron);
        for (let k = 0; k < 12; k += 2) this.fill(fx + k, y - 1, 1, 2, iron);
        for (let k = 0; k < 6; k++) this.fill(fx + 2 + k, y + 2 + k, 1, 1, iron);
      }
    }
    this.shopfront(x0, w, wall, rand);
    this.rooftop(x0, w, top, rand, true);
  }

  private tower(x0: number, w: number, top: number, rand: () => number) {
    const { gy, palette: p } = this;
    const [a, b] = p.glass;
    for (let x = x0; x < x0 + w; x++) this.fill(x, top, 1, gy - top, x % 4 < 2 ? a : b);
    for (let x = x0 + 3; x < x0 + w; x += 4) this.fill(x, top, 1, gy - top - 12, shade(a, 0.82));
    for (let y = top + 4; y < gy - 12; y += 5) {
      this.fill(x0, y, w, 1, shade(a, 0.82));
      // Lit offices at night, sun glints by day.
      for (let x = x0; x < x0 + w - 3; x += 4) {
        if (rand() < (p.night ? 0.28 : 0.12)) this.addWindow(x, y + 1, 3, 3, rand, p.night ? 0.85 : 1);
      }
    }
    this.fill(x0 - 1, top, w + 2, 2, p.roof);
    this.shopfront(x0, w, shade(a, 0.9), rand);
    this.rooftop(x0, w, top, rand, false);
  }

  private deco(x0: number, w: number, top: number, rand: () => number) {
    const { gy, palette: p } = this;
    const wall = pick(p.walls, rand());
    const h = gy - top;
    const tiers = [
      [x0, top + Math.floor(h * 0.22), w],
      [x0 + 4, top + Math.floor(h * 0.1), w - 8],
      [x0 + 8, top, w - 16],
    ] as const;
    for (const [x, y, tw] of tiers) {
      if (tw <= 2) continue;
      this.fill(x, y, tw, gy - y, wall);
      this.cornice(x, tw, y, wall);
    }
    for (let x = x0 + 2; x < x0 + w - 1; x += 5) this.fill(x, tiers[0][1] + 2, 1, gy - tiers[0][1] - 14, mix(wall, [255, 255, 255], 0.12));
    for (const [x, y, tw] of tiers) {
      for (let yy = y + 4; yy < (x === x0 ? gy - 16 : tiers[0][1] - 2); yy += 6) {
        for (let xx = x + 3; xx < x + tw - 3; xx += 5) this.addWindow(xx, yy, 2, 4, rand);
      }
    }
    // A spire with a light at the tip.
    const sx = x0 + Math.floor(w / 2);
    const sh = 8 + Math.floor(rand() * 8);
    this.fill(sx - 1, top - 3, 3, 3, p.roof);
    this.fill(sx, top - sh, 1, sh, p.roof);
    this.beacons.push({ x: sx, y: top - sh - 1, phase: rand() * 6 });
    this.shopfront(x0, w, wall, rand);
  }

  private shopfront(x0: number, w: number, wall: Rgb, rand: () => number) {
    const { gy, palette: p } = this;
    const base = shade(wall, 0.8);
    this.fill(x0, gy - 12, w, 12, base);
    const sign = pick(p.signs, rand());
    this.fill(x0 + 1, gy - 12, w - 2, 2, p.night ? shade(sign, 0.55) : sign);
    // Striped awning with a scalloped edge.
    const awning = pick(p.signs, rand());
    const stripe = p.night ? shade(awning, 0.7) : awning;
    for (let x = x0 + 2; x < x0 + w - 2; x++) {
      const c = Math.floor((x - x0) / 2) % 2 ? stripe : mix(stripe, [255, 255, 255], 0.6);
      this.fill(x, gy - 10, 1, 2, c);
      if (x % 2 === 0) this.fill(x, gy - 8, 1, 1, c);
    }
    // Display window, lit warm at night, and a door.
    const door = x0 + Math.floor(w * 0.68);
    const glow = p.night ? mix(p.windowLit[1], p.windowDark, 0.25) : p.windowLit[0];
    this.fill(x0 + 3, gy - 7, door - x0 - 5, 6, glow);
    for (let x = x0 + 5; x < door - 3; x += 4) {
      this.fill(x, gy - 4, 2, 3, pick(p.shirts, rand()), 0.85);
    }
    this.fill(door, gy - 8, 4, 8, shade(p.windowDark, 0.8));
    this.fill(door + 3, gy - 4, 1, 1, p.lamp);
    // Now and then a neon sign hangs off the front.
    if (rand() < 0.35) {
      const nx = x0 + w - 4;
      const neon = pick(p.signs, rand());
      this.fill(nx, gy - 24, 3, 11, p.night ? neon : shade(neon, 0.9));
      for (let y = gy - 23; y < gy - 14; y += 2) this.fill(nx + 1, y, 1, 1, p.night ? [255, 255, 255] : shade(neon, 0.6));
      if (p.night) this.fill(nx - 2, gy - 26, 7, 15, neon, 0.12);
    }
  }

  private rooftop(x0: number, w: number, top: number, rand: () => number, brick: boolean) {
    const p = this.palette;
    const r = rand();
    if (r < 0.3) {
      const ax = x0 + 3 + Math.floor(rand() * (w - 6));
      const h = 6 + Math.floor(rand() * 8);
      this.fill(ax, top - h, 1, h, p.metalDark);
      this.fill(ax - 1, top - Math.floor(h / 2), 3, 1, p.metalDark);
      this.beacons.push({ x: ax, y: top - h - 1, phase: rand() * 6 });
    } else if (r < 0.55 && brick && w >= 30) {
      // Water tower on legs.
      const tx = x0 + w - 13;
      this.fill(tx + 1, top - 4, 1, 4, p.metalDark);
      this.fill(tx + 7, top - 4, 1, 4, p.metalDark);
      this.fill(tx, top - 11, 9, 7, p.wood);
      for (let y = top - 10; y < top - 4; y += 2) this.fill(tx, y, 9, 1, shade(p.wood, 0.8));
      this.fill(tx + 1, top - 12, 7, 1, shade(p.wood, 0.7));
      this.fill(tx + 3, top - 13, 3, 1, shade(p.wood, 0.7));
    } else if (r < 0.75 && w >= 34) {
      // A billboard.
      const bx = x0 + 4;
      this.fill(bx + 3, top - 4, 1, 4, p.metalDark);
      this.fill(bx + 17, top - 4, 1, 4, p.metalDark);
      this.fill(bx, top - 14, 21, 10, p.night ? shade(p.signs[1], 0.5) : p.signs[1]);
      this.fill(bx, top - 14, 21, 1, p.metalDark);
      const words = ['ai/ml', 'hello', ' lp '];
      drawText(this.cityCtx, words[this.billboards++ % words.length], bx + 1, top - 11, p.night ? [255, 255, 255] : [250, 250, 250]);
      if (p.night) this.fill(bx - 2, top - 16, 25, 14, p.signs[1], 0.1);
    } else {
      // Air conditioning units.
      for (let k = 0; k < 1 + Math.floor(rand() * 3); k++) {
        const ux = x0 + 3 + Math.floor(rand() * (w - 9));
        this.fill(ux, top - 3, 5, 3, p.roof);
        this.fill(ux + 1, top - 2, 3, 1, p.metalDark);
      }
    }
  }

  private street(rand: () => number) {
    const { W, H, gy, palette: p } = this;
    // Sidewalk slabs.
    this.fill(0, gy, W, 12, p.sidewalk);
    this.fill(0, gy + 6, W, 1, p.seam);
    for (let x = 0; x < W; x += 10) this.fill(x, gy, 1, 12, p.seam);
    this.fill(0, gy + 12, W, 1, mix(p.curb, [255, 255, 255], 0.15));
    this.fill(0, gy + 13, W, 1, p.curb);
    // Road, with grit, a dashed centre line and a crosswalk.
    this.fill(0, gy + 14, W, H - gy - 14, p.road);
    for (let k = 0; k < (W * (H - gy)) / 30; k++) {
      this.fill(Math.floor(rand() * W), gy + 15 + Math.floor(rand() * (H - gy - 15)), 1, 1, p.roadSpeck);
    }
    for (let x = 0; x < W; x += 12) this.fill(x, gy + 25, 6, 1, p.roadLine);
    this.crossX = Math.floor(W * 0.64);
    for (let k = 0; k < 6; k++) this.fill(this.crossX + k * 4, gy + 15, 2, H - gy - 16, p.crosswalk);
    this.fill(Math.floor(W * 0.3), gy + 31, 6, 1, shade(p.road, 0.75));

    // A traffic signal by the crosswalk.
    const sx = this.crossX - 4;
    this.fill(sx, gy - 18, 1, 22, p.pole);
    this.fill(sx - 1, gy - 26, 3, 8, p.metalDark);
    this.signal = { x: sx, y: gy - 25 };

    // Lamps, trees, benches and hydrants along the back of the sidewalk.
    const glows: number[] = [];
    for (let x = 6 + Math.floor(rand() * 20); x < W - 4; x += 34 + Math.floor(rand() * 24)) {
      if (Math.abs(x - sx) < 8) continue;
      const r = rand();
      if (r < 0.45) {
        this.fill(x, gy - 24, 1, 27, p.pole);
        this.fill(x - 1, gy + 2, 3, 1, p.pole);
        this.fill(x, gy - 24, 5, 1, p.pole);
        this.fill(x + 3, gy - 23, 3, 2, p.lamp);
        glows.push(x + 4);
      } else if (r < 0.8) {
        this.fill(x - 3, gy + 1, 7, 2, shade(p.curb, 0.85));
        this.fill(x, gy - 8, 1, 9, p.trunk);
        for (let dy = -6; dy <= 5; dy++) {
          for (let dx = -6; dx <= 6; dx++) {
            if (dx * dx + dy * dy * 1.4 > 34 + rand() * 6) continue;
            this.fill(x + dx, gy - 14 + dy, 1, 1, pick(p.leaves, rand()));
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
    // At night each lamp throws a cone of warm light down onto the sidewalk.
    if (p.glowAlpha > 0) {
      for (const gx of glows) {
        for (let dy = 0; dy < 36; dy++) {
          const half = 1 + dy * 0.45;
          this.fill(gx - half, gy - 21 + dy, half * 2 + 1, 1, p.glow, p.glowAlpha * (1 - dy / 40));
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Drawing

  private rect(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1) {
    this.ctx.fillStyle = style(c, alpha);
    this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  private render() {
    const { ctx, W, H, gy, palette: p, time } = this;
    if (W === 0) return;
    this.rect(0, 0, W, H, p.bg);

    // Sky.
    if (p.night) {
      for (const s of this.stars) {
        const a = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(time * s.speed + s.phase));
        this.rect(s.x, s.y, 1, 1, p.star, a);
        if (s.big && a > 0.7) {
          this.rect(s.x - 1, s.y, 3, 1, p.star, a * 0.45);
          this.rect(s.x, s.y - 1, 1, 3, p.star, a * 0.45);
        }
      }
      // The moon, with a few craters.
      const { x: mx, y: my } = this.moon;
      for (let dy = -6; dy <= 6; dy++) {
        const half = Math.floor(Math.sqrt(42 - dy * dy));
        this.rect(mx - half, my + dy, half * 2 + 1, 1, p.moon);
      }
      this.rect(mx - 2, my - 2, 2, 2, shade(p.moon, 0.85));
      this.rect(mx + 2, my + 1, 2, 1, shade(p.moon, 0.85));
      this.rect(mx - 1, my + 3, 1, 1, shade(p.moon, 0.85));
      if (this.meteor) {
        const m = this.meteor;
        for (let k = 0; k < 8; k++) this.rect(m.x - k, m.y - k * 0.5, 1, 1, p.star, (1 - k / 8) * Math.min(1, m.life));
      }
    }
    for (const c of this.clouds) {
      for (const [dx, dy, low] of c.px) {
        const x = Math.round(c.x) + dx;
        this.rect(x < -c.w ? x + W + c.w : x, c.y + dy, 1, 1, low ? p.cloudShade : p.cloud, p.night ? 0.7 : 1);
      }
    }
    for (const b of this.birds) {
      const up = Math.sin(time * 9 + b.phase) > 0;
      this.rect(b.x - 1, b.y + (up ? -1 : 0), 1, 1, p.bird);
      this.rect(b.x, b.y, 1, 1, p.bird);
      this.rect(b.x + 1, b.y + (up ? -1 : 0), 1, 1, p.bird);
    }

    ctx.drawImage(this.city, 0, 0);

    for (const b of this.beacons) {
      const on = Math.sin(time * 2.2 + b.phase) > 0.2;
      this.rect(b.x, b.y, 1, 1, on ? p.beacon : shade(p.beacon, 0.45));
      if (on && p.night) this.rect(b.x - 1, b.y - 1, 3, 3, p.beacon, 0.25);
    }
    const light = this.lightState();
    const lamps: Rgb[] = [[240, 60, 50], [250, 190, 50], [80, 220, 110]];
    for (let k = 0; k < 3; k++) {
      const on = (light === 'red' && k === 0) || (light === 'amber' && k === 1) || (light === 'green' && k === 2);
      this.rect(this.signal.x, this.signal.y + k * 2 + 1, 1, 1, on ? lamps[k] : shade(lamps[k], 0.3));
    }

    // Things that move, back to front.
    const depth = (a: Agent) =>
      a.kind === 'drone' ? 0 : VEHICLES.has(a.kind) ? 3 + a.lane : 1 + this.laneOf(a);
    const sorted = [...this.agents].sort((a, b) => depth(a) - depth(b));
    for (const a of sorted) this.drawAgent(a);

    if (p.night) {
      // Headlight beams.
      for (const a of this.agents) {
        if (!VEHICLES.has(a.kind)) continue;
        const { w } = SIZE[a.kind];
        const top = this.vehicleTop(a);
        const beamY = top + (a.kind === 'bus' ? 10 : 6);
        for (let k = 1; k <= 12; k++) {
          const x = a.dir > 0 ? a.x + w + k - 1 : a.x - k;
          const spread = Math.floor(k / 4);
          this.rect(x, beamY - spread, 1, 1 + spread * 2, p.headlight, k <= 4 ? 0.22 : k <= 8 ? 0.14 : 0.07);
        }
      }
    }

    for (const a of this.agents) this.drawBubble(a);

    // The city fades under page content, in a few hard steps.
    for (const b of this.avoid) {
      for (const [pad, alpha] of [
        [6, 0.3],
        [3, 0.42],
        [0, 0.55],
      ] as const) {
        this.rect(b.left - pad, b.top - pad, b.right - b.left + pad * 2, b.bottom - b.top + pad * 2, p.bg, alpha * p.dim / 0.84);
      }
    }
  }

  private laneOf(a: Agent) {
    return a.fromLane + (a.lane - a.fromLane) * ease(a.laneT);
  }

  private vehicleTop(a: Agent) {
    const bottom = a.lane === 0 ? this.gy + 24 : this.gy + 36;
    return bottom - SIZE[a.kind].h + 1;
  }

  /** Top edge of an agent's sprite. */
  private topOf(a: Agent) {
    if (a.kind === 'drone') return a.y + Math.round(Math.sin(this.time * 1.8 + a.phase) * 1.2);
    if (VEHICLES.has(a.kind)) return this.vehicleTop(a);
    const feet = this.gy + 4 + Math.round(this.laneOf(a) * 6);
    return feet - SIZE[a.kind].h + 1;
  }

  private drawAgent(a: Agent) {
    const { w, cycle } = SIZE[a.kind];
    const moving = a.pause <= 0;
    const pose = {
      t: (a.dist / cycle) % 1,
      moving,
      time: this.time,
      phase: a.phase,
      spin: a.dist / 2.5,
    };
    const alpha = clamp(a.spawnT / 0.4, 0, 1);
    this.pen.at(this.ctx, a.x, this.topOf(a), w, a.face, alpha);
    drawSprite(this.pen, a.kind, a.look, pose, this.palette);
    // A small shadow under walkers on the sidewalk.
    if (!VEHICLES.has(a.kind) && a.kind !== 'drone') {
      const feet = this.topOf(a) + SIZE[a.kind].h;
      this.rect(a.x + 1, feet, w - 2, 1, shade(this.palette.sidewalk, 0.8), 0.6 * alpha);
    }
  }

  private drawBubble(a: Agent) {
    if (a.bubbleT <= 0 || !a.bubble) return;
    const p = this.palette;
    const k = clamp(a.bubbleT / 0.3, 0, 1) * clamp(a.spawnT / 0.4, 0, 1);
    const tw = textWidth(a.bubble);
    const bw = tw + 4;
    const cx = Math.round(a.x + SIZE[a.kind].w / 2);
    const bx = cx - Math.floor(bw / 2);
    const by = this.topOf(a) - 11;
    this.rect(bx + 1, by, bw - 2, 9, p.ink, 0.92 * k);
    this.rect(bx, by + 1, bw, 7, p.ink, 0.92 * k);
    this.rect(cx, by + 9, 1, 1, p.ink, 0.92 * k);
    drawText(this.ctx, a.bubble, bx + 2, by + 2, p.bg, k);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Simulation

  private lightState(): 'green' | 'amber' | 'red' {
    const total = LIGHT_CYCLE[0] + LIGHT_CYCLE[1] + LIGHT_CYCLE[2];
    const t = this.time % total;
    if (t < LIGHT_CYCLE[0]) return 'green';
    if (t < LIGHT_CYCLE[0] + LIGHT_CYCLE[1]) return 'amber';
    return 'red';
  }

  private look(kind: Kind): Look {
    const p = this.palette;
    const r = Math.random;
    return {
      skin: pick(p.skins, r()),
      hair: pick(p.hairs, r()),
      shirt: pick(p.shirts, r()),
      pants: pick(p.pants, r()),
      metal: pick(p.metals, r()),
      paint: pick(p.shirts, r()),
      body: kind === 'robotaxi' ? p.metals[4] : kind === 'bus' ? pick([p.signs[2], p.cars[1]], r()) : pick(p.cars, r()),
      extra: pick(p.shirts, r()),
      hairStyle: Math.floor(r() * 30),
      backpack: r() < 0.3,
      parcel: r() < 0.45,
    };
  }

  /** On a theme change everyone keeps their outfit choices, in the new palette. */
  private recolor(a: Agent) {
    const p = this.palette;
    const idx = (list: Rgb[], c: Rgb, other: Rgb[]) => list[Math.max(0, other.findIndex((o) => o === c))] ?? list[0];
    const prev = p === DARK ? LIGHT : DARK;
    const l = a.look;
    a.look = {
      ...l,
      skin: idx(p.skins, l.skin, prev.skins),
      hair: idx(p.hairs, l.hair, prev.hairs),
      shirt: idx(p.shirts, l.shirt, prev.shirts),
      pants: idx(p.pants, l.pants, prev.pants),
      metal: idx(p.metals, l.metal, prev.metals),
      paint: idx(p.shirts, l.paint, prev.shirts),
      extra: idx(p.shirts, l.extra, prev.shirts),
      body:
        a.kind === 'robotaxi'
          ? p.metals[4]
          : a.kind === 'bus'
            ? prev.signs.includes(l.body)
              ? p.signs[2]
              : p.cars[1]
            : idx(p.cars, l.body, prev.cars),
    };
  }

  private make(kind: Kind, x: number, lane: number, dir: 1 | -1, speed: number): Agent {
    return {
      id: this.nextId++,
      kind,
      x,
      y: 0,
      dir,
      speed,
      lane,
      fromLane: lane,
      laneT: 1,
      dist: Math.random() * 100,
      pause: 0,
      face: dir,
      bubble: '',
      bubbleT: 0,
      greetCooldown: Math.random() * 4,
      look: this.look(kind),
      phase: Math.random() * 6.28,
      spawnT: 1,
    };
  }

  private makeWalker(kind: WalkerKind, x: number, lane: number, dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1) {
    const speeds: Record<WalkerKind, [number, number]> = {
      person: [8, 12],
      kid: [10, 14],
      biped: [6, 9],
      roller: [10, 14],
      dog: [12, 17],
      courier: [6, 9],
    };
    const [lo, hi] = speeds[kind];
    return this.make(kind, x, lane, dir, lo + Math.random() * (hi - lo));
  }

  private makeDrone(x: number, y: number) {
    const a = this.make('drone', x, 0, Math.random() < 0.5 ? 1 : -1, 12 + Math.random() * 10);
    a.y = y;
    return a;
  }

  private makeVehicle(kind: 'car' | 'robotaxi' | 'bus', lane: number, x: number) {
    const speed = kind === 'bus' ? 16 + Math.random() * 4 : 24 + Math.random() * 14;
    return this.make(kind, x, lane, lane === 0 ? -1 : 1, speed);
  }

  private populate() {
    const { W, gy } = this;
    const rand = Math.random;
    const isWalker = (a: Agent) => !VEHICLES.has(a.kind) && a.kind !== 'drone';
    const walkers = clamp(Math.round(W / 22), 6, 22);
    for (let k = this.agents.filter(isWalker).length; k < walkers; k++) {
      const kind: WalkerKind =
        rand() < 0.45 ? pick<WalkerKind>(['biped', 'roller', 'dog', 'courier', 'biped'], rand()) : rand() < 0.2 ? 'kid' : 'person';
      this.agents.push(this.makeWalker(kind, rand() * W, rand() < 0.5 ? 0 : 1));
    }
    const drones = clamp(Math.round(W / 150), 1, 3);
    for (let k = this.agents.filter((a) => a.kind === 'drone').length; k < drones; k++) {
      this.agents.push(this.makeDrone(rand() * W, 8 + Math.floor(rand() * gy * 0.35)));
    }
    const vehicles = clamp(Math.round(W / 110), 2, 5);
    for (let k = this.agents.filter((a) => VEHICLES.has(a.kind)).length; k < vehicles; k++) {
      const lane = k % 2;
      const kind = k === 1 && W > 240 ? 'bus' : rand() < 0.3 ? 'robotaxi' : 'car';
      this.agents.push(this.makeVehicle(kind, lane, (k / vehicles) * W + rand() * 20));
    }
    // Drones stay in the sky if the window got shorter.
    for (const a of this.agents) if (a.kind === 'drone') a.y = Math.min(a.y, Math.max(4, gy - 60));
  }

  private step(dt: number) {
    this.time += dt;
    const { W, gy } = this;

    // Windows go on and off around the city.
    this.flickerT -= dt;
    if (this.flickerT <= 0 && this.windows.length) {
      this.flickerT = 0.2 + Math.random() * 0.5;
      const win = this.windows[Math.floor(Math.random() * this.windows.length)];
      win.lit = Math.random() < 0.45;
      this.paintWindow(win);
    }

    for (const c of this.clouds) {
      c.x += c.speed * dt;
      if (c.x > W) c.x -= W + c.w;
    }
    // Now and then a flock of birds crosses, or at night a shooting star.
    if (this.birds.length === 0 && Math.random() < 0.06 * dt) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const y = 10 + Math.random() * gy * 0.3;
      for (let k = 0; k < 3 + Math.floor(Math.random() * 3); k++) {
        this.birds.push({ x: dir > 0 ? -6 - k * 5 : W + 6 + k * 5, y: y + (k % 2) * 3 + k, vx: dir * (14 + Math.random() * 2), phase: Math.random() * 6 });
      }
    }
    for (const b of this.birds) b.x += b.vx * dt;
    this.birds = this.birds.filter((b) => b.x > -40 && b.x < W + 40);
    if (this.palette.night) {
      if (!this.meteor && Math.random() < 0.05 * dt) this.meteor = { x: Math.random() * W * 0.8, y: Math.random() * gy * 0.25, life: 1 };
      if (this.meteor) {
        this.meteor.x += 90 * dt;
        this.meteor.y += 45 * dt;
        this.meteor.life -= dt * 1.6;
        if (this.meteor.life <= 0) this.meteor = null;
      }
    }

    const light = this.lightState();
    const walkers = this.agents.filter((a) => !VEHICLES.has(a.kind) && a.kind !== 'drone');
    for (const a of this.agents) {
      a.spawnT += dt;
      a.bubbleT = Math.max(0, a.bubbleT - dt);
      a.greetCooldown = Math.max(0, a.greetCooldown - dt);
      if (a.laneT < 1) a.laneT = Math.min(1, a.laneT + dt / 0.8);
      const { w } = SIZE[a.kind];
      let speed = a.speed;

      if (VEHICLES.has(a.kind)) {
        // Keep a gap to the vehicle ahead, and stop for the light.
        for (const b of this.agents) {
          if (b === a || b.lane !== a.lane || !VEHICLES.has(b.kind)) continue;
          const gap = a.dir > 0 ? b.x - (a.x + w) : a.x - (b.x + SIZE[b.kind].w);
          if (gap > -4 && gap < 10) speed = Math.min(speed, b.speed * clamp((gap - 3) / 7, 0, 1));
        }
        if (light !== 'green') {
          const front = a.dir > 0 ? a.x + w : a.x;
          const toLine = a.dir > 0 ? this.crossX - 2 - front : front - (this.crossX + 24);
          if (toLine >= 0 && toLine < 14) speed = Math.min(speed, a.speed * clamp(toLine / 14, 0, 1));
        }
      } else if (a.kind !== 'drone') {
        this.think(a, walkers, dt);
        if (a.pause > 0) speed = 0;
      }

      a.x += a.dir * speed * dt;
      a.dist += speed * dt;
      // Off one edge, back on at the other.
      if (a.dir > 0 && a.x > W + 4) a.x = -w - Math.random() * 30;
      if (a.dir < 0 && a.x < -w - 4) a.x = W + Math.random() * 30;
    }
  }

  private think(a: Agent, walkers: Agent[], dt: number) {
    const kind = a.kind as WalkerKind;
    const { w, h } = SIZE[kind];
    if (a.pause > 0) a.pause -= dt;
    else if (Math.random() < 0.04 * dt) {
      // Now and then someone stops: to check a phone, or a robot to scan the street.
      a.pause = 1.2 + Math.random() * 2.5;
      if (Math.random() < 0.5) this.say(a, HUMANS.has(kind) ? pick(['...', '!', '?'], Math.random()) : '...', a.pause);
    }

    // The pointer: walkers near it stop, turn to it, and say hello.
    const top = this.topOf(a);
    const { x: px, y: py, active } = this.pointer;
    const near = active && px > a.x - 6 && px < a.x + w + 6 && py > top - 8 && py < top + h + 4;
    if (near) {
      a.pause = Math.max(a.pause, 0.4);
      a.face = px < a.x + w / 2 ? -1 : 1;
      if (a.greetCooldown <= 0) {
        this.say(a, pick(GREETINGS[kind], Math.random()), 1.6);
        a.greetCooldown = 5;
      }
    } else if (a.pause <= 0) a.face = a.dir;

    if (a.laneT < 1 || a.pause > 0) return;
    for (const b of walkers) {
      if (b === a || b.laneT < 1 || b.lane !== a.lane) continue;
      const ahead = a.dir > 0 ? b.x - (a.x + w) : a.x - (b.x + SIZE[b.kind].w);
      if (ahead < -2 || ahead > 6) continue;
      if (b.dir !== a.dir) {
        // Head on: say hi in passing, and one of them steps into the other lane.
        if (a.greetCooldown <= 0 && b.greetCooldown <= 0 && Math.random() < 0.5) {
          this.say(a, pick(GREETINGS[kind], Math.random()), 1.4);
          this.say(b, pick(GREETINGS[b.kind as WalkerKind], Math.random()), 1.4);
          a.greetCooldown = b.greetCooldown = 6;
        }
        this.changeLane(a.id < b.id ? a : b);
      } else if (b.pause > 0 || b.speed < a.speed) {
        // Catching up with someone slower: overtake on the other side.
        this.changeLane(a);
      }
      return;
    }
  }

  private changeLane(a: Agent) {
    if (a.laneT < 1) return;
    a.fromLane = a.lane;
    a.lane = 1 - a.lane;
    a.laneT = 0;
  }

  private say(a: Agent, text: string, seconds: number) {
    a.bubble = text;
    a.bubbleT = seconds;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Input

  private toLocal(e: MouseEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.scale;
    const y = (e.clientY - rect.top) / this.scale;
    return { x, y, inside: x >= 0 && y >= 0 && x <= this.W && y <= this.H };
  }

  private onPointerMove = (e: PointerEvent) => {
    const { x, y, inside } = this.toLocal(e);
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.active = inside && e.pointerType !== 'touch';
  };

  private onPointerLeave = () => {
    this.pointer.active = false;
  };

  /** A click on empty space adds someone: a drone if it lands in the sky, otherwise a walker on the nearest lane. */
  private onClick = (e: MouseEvent) => {
    if (this.reducedMotion.matches) return;
    if (e.composedPath().some((n) => n instanceof Element && n.matches(INTERACTIVE))) return;
    if (window.getSelection()?.toString()) return;
    const { x, y, inside } = this.toLocal(e);
    if (!inside) return;
    let agent: Agent;
    if (y < this.gy - 40) {
      agent = this.makeDrone(x - 7, Math.max(4, y - 4));
    } else {
      const kind = SPAWN_ORDER[this.spawned++ % SPAWN_ORDER.length];
      agent = this.makeWalker(kind, x - SIZE[kind].w / 2, y < this.gy + 7 ? 0 : 1);
      this.say(agent, HUMANS.has(kind) ? 'hi!' : 'boot', 1.4);
    }
    agent.spawnT = 0;
    this.agents.push(agent);
    // Keep the street from filling up: the oldest walker heads home.
    const walkers = this.agents.filter((a) => !VEHICLES.has(a.kind));
    if (walkers.length > MAX_WALKERS) this.agents.splice(this.agents.indexOf(walkers[0]), 1);
    this.report();
  };
}
