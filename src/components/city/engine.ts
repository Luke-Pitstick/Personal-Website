import { DARK, LIGHT, css, mix, shade, type Palette, type Rgb } from './palette';
import { PARCEL, SPRITES, mirror, width, type Frame, type Kind, type SpriteRow, type WalkerKind } from './sprites';

/**
 * An animated city drawn as a grid of tiles with characters etched on them: buildings with flickering windows,
 * a street of people and robots, traffic, and drones overhead. The static city is baked to an offscreen canvas;
 * only the things that move are redrawn each frame.
 */

export type CityStats = { people: number; robots: number };
export type Box = { left: number; top: number; right: number; bottom: number };

const STEP = 1 / 60;
const MAX_STEPS = 4;
// Rows below the buildings: six of sidewalk, a curb, then six of road.
const STREET_ROWS = 13;
// Rows above the sidewalk kept clear of page content, so the tallest robot on the back lane is never dimmed.
const HEADROOM_ROWS = 8;
// How visible the city stays under page content.
const DIM_UNDER_CONTENT = 0.2;
const MAX_WALKERS = 60;
const MEASURE_EVERY_FRAMES = 30;
const INTERACTIVE = "a, button, input, textarea, select, label, [role='button'], [data-city-ignore]";
const AVOID_TARGETS = '[data-city-avoid]';
const SPAWN_ORDER: WalkerKind[] = ['person', 'biped', 'kid', 'roller', 'person', 'dog'];
const GREETINGS: Record<WalkerKind, string[]> = {
  person: ['hi', 'hey', 'yo', ':)'],
  kid: ['hi!', ':D', 'wow'],
  biped: ['01', 'hi', 'beep'],
  roller: ['bzz', '01', '..'],
  dog: ['arf', '<3'],
};
const ROBOTS = new Set<Kind>(['biped', 'roller', 'dog', 'drone']);

// A small seeded generator, so the same window size always builds the same skyline.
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
const pack = (c: Rgb) => (c[0] << 16) | (c[1] << 8) | c[2];
const unpack = (n: number): Rgb => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

interface Agent {
  id: number;
  kind: Kind;
  /** Left edge, in pixels. */
  x: number;
  dir: 1 | -1;
  speed: number;
  /** Walkers: 0 back, 1 front. Cars: 0 upper (heading left), 1 lower (heading right). Drones: row in the sky. */
  lane: number;
  /** Walkers changing lanes ease between them; 1 when settled. */
  laneT: number;
  fromLane: number;
  dist: number;
  pause: number;
  /** Facing, which can turn toward the pointer without changing the way it walks. */
  face: 1 | -1;
  bubble: string;
  bubbleT: number;
  greetCooldown: number;
  colors: Record<string, Rgb>;
  hairGlyph: string;
  parcel: boolean;
  phase: number;
  spawnT: number;
}

interface Star {
  i: number;
  glyph: string;
  phase: number;
  speed: number;
}

interface Cloud {
  x: number;
  row: number;
  w: number;
  speed: number;
  seed: number;
}

export class CityEngine {
  private ctx: CanvasRenderingContext2D;
  private bake: HTMLCanvasElement = document.createElement('canvas');
  private bakeCtx: CanvasRenderingContext2D;
  private palette: Palette = DARK;
  private dpr = 1;
  private width = 0;
  private height = 0;
  private cw = 10;
  private ch = 12;
  private cols = 0;
  private rows = 0;
  private groundTop = 0;
  /** The grid hangs from the bottom edge, so the street is never cut off; any partial row is at the top. */
  private oy = 0;
  private fontFamily = '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  private styles = new Map<number, string>();

  // The baked city, one entry per cell: tile colour (-1 for none), glyph, glyph colour (-1 to etch from the tile).
  private tile = new Int32Array(0);
  private glyph: string[] = [];
  private fg = new Int32Array(0);
  private dim = new Float32Array(0);
  private windows: { i: number; lit: boolean; shade: number }[] = [];
  private beacons: number[] = [];
  private stars: Star[] = [];
  private clouds: Cloud[] = [];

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
    private onStats: (stats: CityStats) => void,
    private onStreetHeight: (px: number) => void
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.bakeCtx = this.bake.getContext('2d')!;
    this.palette = document.documentElement.classList.contains('dark') ? DARK : LIGHT;
    this.resizeObserver.observe(canvas);
    this.intersectionObserver.observe(canvas);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    this.reducedMotion.addEventListener('change', this.schedule);
    document.addEventListener('visibilitychange', this.schedule);
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('click', this.onClick);
    document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('blur', this.onPointerLeave);
    // The glyphs are etched in Geist Mono, which may still be loading on the first bake.
    document.fonts?.ready.then(() => !this.disposed && this.rebake());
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
    this.styles.clear();
    this.build();
    this.rebake();
    if (this.reducedMotion.matches) this.drawStill();
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    for (const c of [this.canvas, this.bake]) {
      c.width = Math.round(rect.width * this.dpr);
      c.height = Math.round(rect.height * this.dpr);
    }
    this.cw = clamp(Math.round(rect.width / 140), 7, 11);
    this.ch = Math.round(this.cw * 1.3);
    this.cols = Math.ceil(rect.width / this.cw);
    this.rows = Math.ceil(rect.height / this.ch);
    this.oy = rect.height - this.rows * this.ch;
    this.groundTop = Math.max(8, this.rows - STREET_ROWS);
    // Page content sits above the street and the heads of whoever walks along its back edge.
    this.onStreetHeight((this.rows - this.groundTop + HEADROOM_ROWS) * this.ch);
    this.build();
    this.populate();
    this.measureContent(true);
    this.rebake();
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
      if (a.kind === 'person' || a.kind === 'kid') people++;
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
      .map((b) => ({
        left: b.left - origin.left,
        top: b.top - origin.top,
        right: b.right - origin.left,
        bottom: b.bottom - origin.top,
      }));
    const key = boxes.map((b) => `${b.left | 0},${b.top | 0},${b.right | 0},${b.bottom | 0}`).join(';');
    if (!force && key === this.avoidKey) return;
    this.avoidKey = key;
    this.avoid = boxes;
    this.computeDim();
    if (!force) this.rebake();
  }

  private computeDim() {
    const { cols, rows, cw, ch } = this;
    const dim = (this.dim = new Float32Array(cols * rows).fill(1));
    const pad = cw * 3;
    for (const b of this.avoid) {
      const c0 = Math.max(0, Math.floor((b.left - pad) / cw));
      const c1 = Math.min(cols - 1, Math.floor((b.right + pad) / cw));
      const r0 = Math.max(0, Math.floor((b.top - pad - this.oy) / ch));
      const r1 = Math.min(rows - 1, Math.floor((b.bottom + pad - this.oy) / ch));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * cw + cw / 2;
          const y = r * ch + this.oy + ch / 2;
          const dx = Math.max(b.left - x, 0, x - b.right);
          const dy = Math.max(b.top - y, 0, y - b.bottom);
          const t = clamp(Math.hypot(dx, dy) / pad, 0, 1);
          const k = DIM_UNDER_CONTENT + (1 - DIM_UNDER_CONTENT) * t * t;
          const i = r * cols + c;
          dim[i] = Math.min(dim[i], k);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The static city

  private put(c: number, r: number, tile: Rgb | null, glyph = ' ', fg: Rgb | null = null) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return;
    const i = r * this.cols + c;
    this.tile[i] = tile ? pack(tile) : -1;
    this.glyph[i] = glyph;
    this.fg[i] = fg ? pack(fg) : -1;
  }

  private build() {
    const { cols, rows, groundTop: g, palette: p } = this;
    const n = cols * rows;
    this.tile = new Int32Array(n).fill(-1);
    this.glyph = new Array(n).fill(' ');
    this.fg = new Int32Array(n).fill(-1);
    this.windows = [];
    this.beacons = [];
    const rand = rng(cols * 131 + rows);

    // Far skyline: flat-topped blocks in a single quiet tone, with the odd lit window.
    let c = 0;
    while (c < cols) {
      const w = 3 + Math.floor(rand() * 6);
      const h = Math.floor(g * (0.3 + rand() * 0.38));
      for (let x = c; x < c + w; x++) {
        for (let r = g - h; r < g; r++) {
          const lit = rand() < 0.05;
          this.put(x, r, p.far, lit ? '.' : ' ', lit ? p.farLit : null);
        }
      }
      c += w;
    }

    // Near buildings, with gaps of sky between some of them.
    c = Math.floor(rand() * 3);
    while (c < cols) {
      const w = 6 + Math.floor(rand() * 10);
      const h = Math.floor(g * (0.22 + rand() * 0.4));
      this.building(c, w, g - h, rand);
      c += w + (rand() < 0.45 ? 1 + Math.floor(rand() * 3) : 0);
    }

    // Sidewalk, with street lamps and trees along its back edge.
    for (let x = 0; x < cols; x++) {
      for (let r = g; r < g + 6; r++) this.put(x, r, p.sidewalk, (x * 3 + r * 2) % 11 === 0 ? '.' : ' ');
      this.put(x, g + 6, p.curb, '=');
      for (let r = g + 7; r < rows; r++) this.put(x, r, p.road, ' ');
      if (x % 4 < 2) this.put(x, g + 10, p.road, '-', p.lane);
    }
    // A crosswalk somewhere right of centre.
    const cross = Math.floor(cols * 0.62);
    for (let x = cross; x < cross + 6; x++) {
      for (let r = g + 7; r < rows; r++) this.put(x, r, x % 2 === 0 ? mix(p.road, p.lane, 0.55) : p.road, ' ');
    }
    for (let x = 4 + Math.floor(rand() * 6); x < cols - 2; x += 14 + Math.floor(rand() * 8)) {
      if (rand() < 0.62) this.lamp(x);
      else this.tree(x, rand);
    }

    // Sky: stars at night, clouds by day.
    this.stars = [];
    if (p.night) {
      for (let r = 0; r < g - 2; r++) {
        for (let x = 0; x < cols; x++) {
          const i = r * cols + x;
          if (this.tile[i] !== -1 || rand() > 0.02) continue;
          this.stars.push({ i, glyph: pick(['.', '.', '+', '*', "'"], rand()), phase: rand() * 6.28, speed: 0.6 + rand() * 1.6 });
        }
      }
    }
    if (this.clouds.length === 0 || this.clouds.some((cl) => cl.row > g)) {
      this.clouds = Array.from({ length: Math.max(2, Math.round(cols / 45)) }, () => ({
        x: rand() * this.width,
        row: 3 + Math.floor(rand() * Math.max(1, g * 0.35)),
        w: 8 + Math.floor(rand() * 10),
        speed: 4 + rand() * 6,
        seed: Math.floor(rand() * 1e6),
      }));
    }
  }

  private building(x0: number, w: number, top: number, rand: () => number) {
    const { groundTop: g, palette: p } = this;
    const wall = pick(p.walls, rand());
    const style = rand();
    // Some towers step back near the top.
    const setback = w >= 10 && rand() < 0.4 ? Math.floor(g * 0.08) + 2 : 0;
    const winEvery = style < 0.5 ? 2 : 3;
    for (let r = top; r < g; r++) {
      const inset = r < top + setback ? 2 : 0;
      for (let x = x0 + inset; x < x0 + w - inset; x++) {
        const edge = x === x0 + inset || x === x0 + w - inset - 1;
        this.put(x, r, edge ? shade(wall, 0.86) : wall, ' ');
      }
    }
    // Roof line.
    for (let x = x0 + (setback ? 2 : 0); x < x0 + w - (setback ? 2 : 0); x++) this.put(x, top, p.roof, '_');
    if (setback) for (let x = x0; x < x0 + w; x++) this.put(x, top + setback, p.roof, '_');

    // Windows on a grid, leaving the ground floor for a door and a shop front.
    for (let r = top + 2; r < g - 3; r += 2) {
      const inset = r < top + setback ? 2 : 0;
      for (let x = x0 + 1 + inset; x < x0 + w - 1 - inset; x += winEvery) {
        if (winEvery === 3 && x + 1 < x0 + w - 1 - inset) this.addWindow(x + 1, r, rand);
        this.addWindow(x, r, rand);
      }
    }
    const door = x0 + Math.floor(w / 2);
    this.put(door, g - 1, p.windowDark, '|');
    this.put(door, g - 2, p.windowDark, '_');
    if (rand() < 0.5) {
      const awning = mix(wall, pick(p.shirts, rand()), 0.55);
      for (let x = x0 + 1; x < x0 + w - 1; x++) if (x !== door) this.put(x, g - 3, awning, x % 2 ? 'v' : '^');
      for (let x = x0 + 1; x < x0 + w - 1; x++) if (Math.abs(x - door) > 1) this.addWindow(x, g - 2, rand, 0.9);
    }

    // Rooftop: an antenna with a blinking light, or a water tower.
    const roofTop = top;
    if (rand() < 0.45) {
      const ax = x0 + 1 + Math.floor(rand() * Math.max(1, w - 2)) + (setback ? 1 : 0);
      const h = 2 + Math.floor(rand() * 3);
      for (let r = roofTop - h; r < roofTop; r++) this.put(ax, r, null, '|', p.roof);
      this.beacons.push((roofTop - h - 1) * this.cols + ax);
    } else if (w >= 8 && rand() < 0.5 && !setback) {
      const tx = x0 + w - 5;
      this.put(tx, roofTop - 3, p.roof, '/');
      this.put(tx + 1, roofTop - 3, p.roof, '=');
      this.put(tx + 2, roofTop - 3, p.roof, '\\');
      this.put(tx, roofTop - 2, p.roof, '[');
      this.put(tx + 1, roofTop - 2, p.roof, '=');
      this.put(tx + 2, roofTop - 2, p.roof, ']');
      this.put(tx, roofTop - 1, null, '/', p.roof);
      this.put(tx + 2, roofTop - 1, null, '\\', p.roof);
    }
  }

  private addWindow(x: number, r: number, rand: () => number, litBoost = 1) {
    if (x < 0 || x >= this.cols || r < 0) return;
    const lit = rand() < this.palette.litShare * litBoost;
    const w = { i: r * this.cols + x, lit, shade: rand() };
    this.windows.push(w);
    this.paintWindow(w);
  }

  private paintWindow(w: { i: number; lit: boolean; shade: number }) {
    const p = this.palette;
    this.tile[w.i] = pack(w.lit ? p.windowLit[Math.floor(w.shade * p.windowLit.length)] : p.windowDark);
    this.glyph[w.i] = w.lit ? (w.shade < 0.5 ? '=' : '#') : ':';
    this.fg[w.i] = -1;
  }

  private lamp(x: number) {
    const { groundTop: g, palette: p } = this;
    for (let r = g - 4; r <= g; r++) this.put(x, r, null, '|', p.curb);
    this.put(x, g - 5, p.night ? p.headlight : p.curb, '=');
    this.put(x + 1, g - 5, null, '-', p.curb);
    if (!p.night) return;
    // At night each lamp throws a warm pool onto the sidewalk.
    for (let r = g; r < g + 6; r++) {
      for (let dx = -3; dx <= 3; dx++) {
        const i = r * this.cols + x + dx;
        if (x + dx < 0 || x + dx >= this.cols || dx === 0) continue;
        const k = 0.16 * (1 - Math.abs(dx) / 4) * (1 - (r - g) / 7);
        this.tile[i] = pack(mix(p.sidewalk, p.headlight, k));
      }
    }
  }

  private tree(x: number, rand: () => number) {
    const { groundTop: g, palette: p } = this;
    const leaf = mix(p.shirts[2], p.bg, 0.25);
    for (let r = g - 2; r <= g; r++) this.put(x, r, null, '|', p.pants[2]);
    for (let dx = -1; dx <= 1; dx++) this.put(x + dx, g - 3, leaf, rand() < 0.5 ? '&' : '%');
    this.put(x, g - 4, leaf, '&');
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Drawing

  private style(c: Rgb) {
    const key = pack(c);
    let s = this.styles.get(key);
    if (!s) {
      s = css(c);
      this.styles.set(key, s);
    }
    return s;
  }

  private setFont(ctx: CanvasRenderingContext2D) {
    ctx.font = `600 ${Math.round(this.ch * 0.7)}px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  /** One cell: a tile (or none), with a glyph etched on it, faded toward the page by alpha and by content above it. */
  private cell(
    ctx: CanvasRenderingContext2D,
    i: number,
    tile: Rgb | null,
    glyph: string,
    fg: Rgb | null,
    alpha = 1,
    clear = false
  ) {
    const { cw, ch, cols, palette: p } = this;
    const x = (i % cols) * cw;
    const y = ((i / cols) | 0) * ch + this.oy;
    const k = alpha * (this.dim[i] ?? 1);
    if (clear) {
      ctx.fillStyle = this.style(p.bg);
      ctx.fillRect(x, y, cw, ch);
    }
    if (tile) {
      ctx.fillStyle = this.style(mix(p.bg, tile, p.tileMix * k));
      ctx.fillRect(x + 1, y + 1, cw - 1, ch - 1);
    }
    if (glyph !== ' ') {
      const ink = fg ?? mix(tile ?? p.bg, p.ink, p.inkMix);
      ctx.fillStyle = this.style(mix(p.bg, ink, k));
      ctx.fillText(glyph, x + cw / 2, y + ch / 2 + 0.5);
    }
  }

  /** Redraw the baked city underneath a cell, without its glyph, so a sprite's glyph can sit on it cleanly. */
  private underlay(ctx: CanvasRenderingContext2D, i: number) {
    const t = this.tile[i];
    this.cell(ctx, i, t === -1 ? null : unpack(t), ' ', null, 1, true);
  }

  private bakedCell(ctx: CanvasRenderingContext2D, i: number, clear: boolean) {
    const t = this.tile[i];
    const f = this.fg[i];
    this.cell(ctx, i, t === -1 ? null : unpack(t), this.glyph[i], f === -1 ? null : unpack(f), 1, clear);
  }

  private rebake() {
    if (this.cols === 0) return;
    const ctx = this.bakeCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.style(this.palette.bg);
    ctx.fillRect(0, 0, this.width, this.height);
    this.setFont(ctx);
    for (let i = 0; i < this.tile.length; i++) {
      if (this.tile[i] !== -1 || this.glyph[i] !== ' ') this.bakedCell(ctx, i, false);
    }
  }

  private render() {
    const { ctx, palette: p, cols, cw } = this;
    if (cols === 0) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bake, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.setFont(ctx);

    // Twinkling stars.
    for (const s of this.stars) {
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * s.speed + s.phase));
      this.cell(ctx, s.i, null, s.glyph, p.sky, a * 0.8, true);
    }
    // Clouds drift behind the buildings, so they only show in open sky.
    for (const cl of this.clouds) {
      const c0 = Math.floor(cl.x / cw);
      for (let dc = 0; dc < cl.w; dc++) {
        for (let dr = 0; dr < 2; dr++) {
          const edge = dr === 0 ? Math.abs(dc - cl.w / 2) > cl.w * 0.32 : dc === 0 || dc === cl.w - 1;
          if (edge) continue;
          const c = (((c0 + dc) % cols) + cols) % cols;
          const i = (cl.row + dr) * cols + c;
          if (this.tile[i] !== -1 || this.glyph[i] !== ' ') continue;
          const g = (dc * 7 + dr * 3 + cl.seed) % 5 === 0 ? '~' : '-';
          this.cell(ctx, i, p.night ? null : mix(p.bg, p.sky, 0.25), g, p.sky, p.night ? 0.25 : 0.6, true);
        }
      }
    }
    // Rooftop beacons blink in turn.
    for (let b = 0; b < this.beacons.length; b++) {
      const on = Math.sin(this.time * 2.2 + b * 1.7) > 0.2;
      this.cell(ctx, this.beacons[b], null, on ? '*' : '.', p.beacon, on ? 1 : 0.35, true);
    }

    // Things that move, back to front.
    const order = (a: Agent) =>
      a.kind === 'drone' ? 0 : a.kind === 'car' || a.kind === 'robotaxi' ? 3 + a.lane : 1 + Math.round(this.laneOf(a));
    const sorted = [...this.agents].sort((a, b) => order(a) - order(b));
    for (const a of sorted) this.drawAgent(a);

    // At night, headlights reach a few cells ahead of each car.
    if (p.night) {
      for (const a of this.agents) {
        if (a.kind !== 'car' && a.kind !== 'robotaxi') continue;
        const w = width(SPRITES[a.kind].frames[0]);
        const r = this.feetRow(a) - 1;
        const c0 = Math.round(a.x / cw);
        for (let d = 1; d <= 4; d++) {
          const c = a.dir > 0 ? c0 + w - 1 + d : c0 - d;
          if (c < 0 || c >= cols) continue;
          this.cell(ctx, r * cols + c, null, d % 2 ? '-' : '~', p.headlight, 0.7 - d * 0.14);
        }
      }
    }
  }

  private laneOf(a: Agent) {
    return a.fromLane + (a.lane - a.fromLane) * easeInOut(a.laneT);
  }

  /** The row an agent's lowest cells sit on. */
  private feetRow(a: Agent) {
    const g = this.groundTop;
    if (a.kind === 'car' || a.kind === 'robotaxi') return g + (a.lane === 0 ? 9 : 12);
    if (a.kind === 'drone') return a.lane + Math.round(Math.sin(this.time * 1.6 + a.phase) * 0.6);
    return g + 2 + Math.round(this.laneOf(a) * 3);
  }

  private frameOf(a: Agent): Frame {
    const set = SPRITES[a.kind];
    const moving = a.pause <= 0;
    const index = a.kind === 'drone' ? Math.floor(this.time * 14 + a.phase) % set.frames.length
      : moving ? Math.floor(a.dist / (this.cw * set.stride)) % set.frames.length
      : set.stand;
    let frame = set.frames[index];
    if (a.kind === 'drone' && a.parcel) frame = [...frame, PARCEL];
    return a.face > 0 ? frame : mirror(frame);
  }

  private drawAgent(a: Agent) {
    const { ctx, cols, rows, cw, palette: p } = this;
    const frame = this.frameOf(a);
    const h = frame.length;
    const bottom = this.feetRow(a);
    const c0 = Math.round(a.x / cw);
    // A freshly spawned walker fades in.
    const alpha = clamp(a.spawnT / 0.4, 0, 1);
    const blink = Math.sin(this.time * 4 + a.phase) > 0.6;

    for (let ry = 0; ry < h; ry++) {
      const [mats, glyphs] = frame[ry] as SpriteRow;
      const r = bottom - (h - 1 - ry);
      if (r < 0 || r >= rows) continue;
      for (let dx = 0; dx < mats.length; dx++) {
        const m = mats[dx];
        if (m === ' ') continue;
        const c = c0 + dx;
        if (c < 0 || c >= cols) continue;
        const i = r * cols + c;
        let glyph = glyphs[dx];
        const lower = m.toLowerCase();
        const color = this.material(a, lower);
        if (lower === 'h') glyph = a.hairGlyph;
        if (m === 'B') {
          this.underlay(ctx, i);
          this.cell(ctx, i, null, blink ? '*' : '.', p.beacon, alpha * (blink ? 1 : 0.5));
        } else if (m === lower) {
          let fg: Rgb | null = null;
          if (lower === 'k') fg = a.colors.hair;
          else if (lower === 'e') fg = p.eye;
          else if (lower === 'l') fg = p.headlight;
          this.cell(ctx, i, color, glyph, fg, alpha, true);
        } else {
          // Limbs and rotors are lines on their own, so lift them toward the ink to read against the street.
          this.underlay(ctx, i);
          this.cell(ctx, i, null, glyph, mix(color, p.ink, 0.3), alpha);
        }
      }
    }

    // A speech bubble floats over its head.
    if (a.bubbleT > 0 && a.bubble) {
      const r = bottom - h - 1;
      const k = clamp(a.bubbleT / 0.3, 0, 1) * alpha;
      const start = c0 + Math.floor(width(frame) / 2) - Math.floor(a.bubble.length / 2);
      for (let j = 0; j < a.bubble.length; j++) {
        const c = start + j;
        if (r < 0 || c < 0 || c >= cols) continue;
        const i = r * cols + c;
        this.underlay(ctx, i);
        this.cell(ctx, i, null, a.bubble[j], p.ink, k * 0.9);
      }
    }
  }

  private material(a: Agent, m: string): Rgb {
    const p = this.palette;
    switch (m) {
      case 'k':
        return a.colors.skin;
      case 'h':
        return a.colors.hair;
      case 's':
        return a.colors.shirt;
      case 'p':
        return a.colors.pants;
      case 'm':
      case 'e':
        return a.colors.metal;
      case 'n':
        return shade(a.colors.metal, 0.7);
      case 'c':
        return a.colors.body;
      case 'g':
        return p.glass;
      case 'l':
        return mix(a.colors.body, p.headlight, 0.5);
      case 't':
        return p.taillight;
      case 'x':
        return [176, 132, 84];
      case 'w':
        return mix(p.ink, p.bg, 0.45);
      default:
        return p.ink;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Simulation

  private populate() {
    const rand = Math.random;
    const walkers = clamp(Math.round(this.cols / 9), 6, 22);
    const drones = clamp(Math.round(this.cols / 60), 1, 3);
    const cars = clamp(Math.round(this.cols / 45), 2, 4);
    const have = (pred: (a: Agent) => boolean) => this.agents.filter(pred).length;
    const isWalker = (a: Agent) => a.kind !== 'car' && a.kind !== 'robotaxi' && a.kind !== 'drone';
    for (let k = have(isWalker); k < walkers; k++) {
      const kind = rand() < 0.45 ? pick<WalkerKind>(['biped', 'roller', 'dog', 'biped'], rand()) : rand() < 0.2 ? 'kid' : 'person';
      this.agents.push(this.makeWalker(kind, rand() * this.width, rand() < 0.5 ? 0 : 1));
    }
    for (let k = have((a) => a.kind === 'drone'); k < drones; k++) {
      this.agents.push(this.makeDrone(rand() * this.width, 3 + Math.floor(rand() * Math.max(2, this.groundTop * 0.4))));
    }
    for (let k = have((a) => a.kind === 'car' || a.kind === 'robotaxi'); k < cars; k++) {
      const lane = k % 2;
      this.agents.push(this.makeCar(lane, (k / cars) * this.width + rand() * 60));
    }
    // Drones stay in the sky if the window got shorter.
    for (const a of this.agents) if (a.kind === 'drone') a.lane = Math.min(a.lane, Math.max(3, this.groundTop - 12));
  }

  private base(kind: Kind, x: number, lane: number, dir: 1 | -1, speed: number): Agent {
    const rand = Math.random;
    const p = this.palette;
    return {
      id: this.nextId++,
      kind,
      x,
      dir,
      speed,
      lane,
      fromLane: lane,
      laneT: 1,
      dist: rand() * 100,
      pause: 0,
      face: dir,
      bubble: '',
      bubbleT: 0,
      greetCooldown: rand() * 4,
      colors: {
        skin: pick(p.skins, rand()),
        hair: pick(p.hair, rand()),
        shirt: pick(p.shirts, rand()),
        pants: pick(p.pants, rand()),
        metal: pick(p.metal, rand()),
        body: pick(p.cars, rand()),
      },
      hairGlyph: pick(['~', '"', '^', 'n', '=', "'", ' '], rand()),
      parcel: rand() < 0.4,
      phase: rand() * 6.28,
      spawnT: 1,
    };
  }

  private makeWalker(kind: WalkerKind, x: number, lane: number, dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1) {
    const speeds: Record<WalkerKind, [number, number]> = {
      person: [22, 34],
      kid: [30, 42],
      biped: [16, 24],
      roller: [30, 44],
      dog: [36, 52],
    };
    const [lo, hi] = speeds[kind];
    return this.base(kind, x, lane, dir, lo + Math.random() * (hi - lo));
  }

  private makeDrone(x: number, row: number) {
    return this.base('drone', x, row, Math.random() < 0.5 ? 1 : -1, 38 + Math.random() * 34);
  }

  private makeCar(lane: number, x: number) {
    const a = this.base(Math.random() < 0.3 ? 'robotaxi' : 'car', x, lane, lane === 0 ? -1 : 1, 70 + Math.random() * 60);
    if (a.kind === 'robotaxi') a.colors.body = mix(this.palette.metal[1], this.palette.ink, 0.15);
    return a;
  }

  private step(dt: number) {
    this.time += dt;
    const { cw, width: W } = this;
    const walkers = this.agents.filter((a) => a.kind !== 'car' && a.kind !== 'robotaxi' && a.kind !== 'drone');

    // Windows go on and off around the city.
    this.flickerT -= dt;
    if (this.flickerT <= 0 && this.windows.length) {
      this.flickerT = 0.25 + Math.random() * 0.5;
      const w = this.windows[Math.floor(Math.random() * this.windows.length)];
      w.lit = Math.random() < this.palette.litShare;
      this.paintWindow(w);
      this.setFont(this.bakeCtx);
      this.bakedCell(this.bakeCtx, w.i, true);
    }

    for (const cl of this.clouds) {
      cl.x += cl.speed * dt;
      if (cl.x > W) cl.x -= W + cl.w * cw;
    }

    for (const a of this.agents) {
      a.spawnT += dt;
      a.bubbleT = Math.max(0, a.bubbleT - dt);
      a.greetCooldown = Math.max(0, a.greetCooldown - dt);
      if (a.laneT < 1) a.laneT = Math.min(1, a.laneT + dt / 0.7);

      const w = width(SPRITES[a.kind].frames[0]) * cw;
      let speed = a.speed;

      if (a.kind === 'car' || a.kind === 'robotaxi') {
        // Keep a gap to the car ahead in the same lane.
        for (const b of this.agents) {
          if (b === a || b.lane !== a.lane || (b.kind !== 'car' && b.kind !== 'robotaxi')) continue;
          const gap = a.dir > 0 ? b.x - (a.x + w) : a.x - (b.x + w);
          if (gap > 0 && gap < cw * 4) speed = Math.min(speed, b.speed * (gap / (cw * 4)));
        }
      } else if (a.kind !== 'drone') {
        this.walkerThink(a, walkers, w, dt);
        if (a.pause > 0) speed = 0;
      }

      a.x += a.dir * speed * dt;
      a.dist += speed * dt;
      // Off one edge, back on at the other.
      if (a.dir > 0 && a.x > W + cw * 2) a.x = -w - Math.random() * cw * 8;
      if (a.dir < 0 && a.x < -w - cw * 2) a.x = W + Math.random() * cw * 8;
    }
  }

  private walkerThink(a: Agent, walkers: Agent[], w: number, dt: number) {
    const { cw, ch } = this;
    const kind = a.kind as WalkerKind;
    if (a.pause > 0) a.pause -= dt;
    else if (Math.random() < 0.04 * dt) {
      // Now and then someone stops: to look at a phone, or a robot to scan the street.
      a.pause = 1.2 + Math.random() * 2.5;
      if (Math.random() < 0.5) this.say(a, kind === 'person' || kind === 'kid' ? pick(['...', '!', '?'], Math.random()) : '...', a.pause);
    }

    // The pointer: walkers near it stop, turn to it and say hello.
    const frame = SPRITES[kind].frames[0];
    const top = (this.feetRow(a) - frame.length + 1) * ch + this.oy;
    const bottom = (this.feetRow(a) + 1) * ch + this.oy;
    const px = this.pointer.x;
    const py = this.pointer.y;
    const near = this.pointer.active && px > a.x - cw * 2 && px < a.x + w + cw * 2 && py > top - ch * 2 && py < bottom + ch;
    if (near) {
      a.pause = Math.max(a.pause, 0.4);
      a.face = px < a.x + w / 2 ? -1 : 1;
      if (a.greetCooldown <= 0) {
        this.say(a, pick(GREETINGS[kind], Math.random()), 1.6);
        a.greetCooldown = 5;
      }
    } else if (a.pause <= 0) {
      a.face = a.dir;
    }

    if (a.laneT < 1) return;
    for (const b of walkers) {
      if (b === a || b.laneT < 1 || b.lane !== a.lane) continue;
      const bw = width(SPRITES[b.kind].frames[0]) * cw;
      const ahead = a.dir > 0 ? b.x - (a.x + w) : a.x - (b.x + bw);
      if (ahead < 0 || ahead > cw * 3) continue;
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
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    return { x, y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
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
    const row = (y - this.oy) / this.ch;
    let agent: Agent;
    if (row < this.groundTop - 8) {
      agent = this.makeDrone(x - this.cw * 3.5, Math.max(2, Math.round(row)));
    } else {
      const kind = SPAWN_ORDER[this.spawned++ % SPAWN_ORDER.length];
      const lane = row < this.groundTop + 3.5 ? 0 : 1;
      agent = this.makeWalker(kind, x - this.cw * 2.5, lane);
      this.say(agent, kind === 'person' || kind === 'kid' ? 'hi!' : 'boot', 1.4);
    }
    agent.spawnT = 0;
    this.agents.push(agent);
    // Keep the street from filling up: the oldest walker heads home.
    const walkers = this.agents.filter((a) => a.kind !== 'car' && a.kind !== 'robotaxi');
    if (walkers.length > MAX_WALKERS) this.agents.splice(this.agents.indexOf(walkers[0]), 1);
    this.report();
    if (this.reducedMotion.matches) this.drawStill();
  };
}

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}
