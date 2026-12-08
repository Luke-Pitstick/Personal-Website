import { TIMES, makeEnv, type Rgb } from '../city/env';
import { derive, mix, shade, type Palette } from '../city/palette';
import { clamp, style } from '../city/pen';

/**
 * One kind of small thing, seen from above, roaming the whole page behind the text the way koi roam a pond: slow,
 * curving paths that fill the space without pulling the eye from the words. There are three kinds to choose from:
 * paper planes, quadcopter drones, and little rovers that leave tread marks and stop now and then to look around.
 *
 * Planes and drones wander on curving paths, veer off from the pointer and each other, and leave one edge of the page
 * to come back in at the other. Rovers drive the way rovers do: a straight run, a stop, a turn on the spot, another
 * run. Everything fades while passing behind anything marked `data-swarm-avoid`, and keeps to the part of the page
 * from the middle of that text rightwards, so the start of every line is left clear.
 * Each is painted pixel by pixel in its own frame and turned to its heading, in the city's colours, on a chunky
 * pixel grid scaled up with nearest-neighbour sampling.
 *
 * `?swarm=planes|drones|rovers` previews a kind.
 */

export const KINDS = ['planes', 'drones', 'rovers'] as const;
export type Kind = (typeof KINDS)[number];

const STEP = 1 / 60;
const MAX_STEPS = 4;
const TAU = Math.PI * 2;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** Headings are drawn snapped to this many directions, so a sprite holds its shape between turns. */
const DIRECTIONS = 32;
/** How far past an edge something goes before coming back in at the other. */
const MARGIN = 12;
/** How close to something avoided, or to the pointer, before steering away. */
const CLEARANCE = 12;
const SHY = 30;
/** Rovers: how far ahead they look, how close to the edge of their patch they go, and how long they look around. */
const LOOK = 14;
const VERGE = 11;
const SCAN_TIME = 2.6;
/** The narrowest patch, in art pixels, worth keeping to; on anything narrower they have the whole page. */
const MIN_PATCH = 100;
/** How faint something is behind the text. */
const BEHIND = 0.22;

/** A pixel's colour and opacity; `u` runs forward from the middle of the sprite, `v` to its right. */
type Paint = (u: number, v: number, e: Entity) => [Rgb, number] | null;

interface Spec {
  /** Art pixels of page per entity. */
  area: number;
  /** Cruising speeds, slowest and fastest, in art pixels a second. */
  speed: [number, number];
  /** How sharply it meanders and how fast it can turn, in radians a second. */
  wander: number;
  turn: number;
  /** Half the sprite's size, for drawing and for keeping apart. */
  radius: number;
  /** How far its shadow falls from it: the higher it flies, the further. */
  shadow: [number, number];
  /** How much larger than its drawing it appears. */
  size: number;
}

const SPECS: Record<Kind, Spec> = {
  planes: { area: 6500, speed: [11, 17], wander: 0.5, turn: 1.6, radius: 8, shadow: [3, 5], size: 1 },
  drones: { area: 7500, speed: [6, 10], wander: 0.6, turn: 1.8, radius: 9, shadow: [4, 6], size: 1 },
  rovers: { area: 9000, speed: [3.5, 5.5], wander: 0.35, turn: 1, radius: 8, shadow: [1, 1], size: 1.1 },
};

interface Entity {
  x: number;
  y: number;
  heading: number;
  /** Cruising speed, and the speed it is doing now. */
  cruise: number;
  speed: number;
  phase: number;
  /** Two wander frequencies, so no two meander alike. */
  f1: number;
  f2: number;
  /** 1 in the open, fainter behind the text. */
  fade: number;
  /** Distance travelled, to turn wheels and space out tread marks. */
  odo: number;
  /** Rovers: what it is doing, and how far through looking around it is (0 unless it is). */
  mode: 'drive' | 'pivot' | 'scan';
  scan: number;
  /** The heading a pivot is turning to. */
  target: number;
  /** Seconds left of this straight run, the slight curve it holds, and a spell after a turn of not being put off. */
  leg: number;
  curve: number;
  grace: number;
  /** How far the wheels have turned against each other, pivoting. */
  twist: number;
}

interface Zone {
  l: number;
  t: number;
  r: number;
  b: number;
}

const frac = (x: number, m: number) => ((x % m) + m) % m;
/** The shortest way round from heading `b` to heading `a`. */
const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** A change of course: somewhere between a nudge and most of the way round, either way. */
const swerve = () => (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 1.4);

export class Swarm {
  private ctx: CanvasRenderingContext2D;
  private palette: Palette;
  private kind: Kind;
  private scale = 4;
  private W = 0;
  private H = 0;
  private entities: Entity[] = [];
  private tracks: { x: number; y: number; born: number }[] = [];
  private zones: Zone[] = [];
  /** The left edge of the part of the page they keep to. */
  private left = 0;
  private time = 0;
  private pointer = { x: -1e4, y: -1e4 };

  private raf = 0;
  private last = 0;
  private acc = 0;
  private disposed = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private resizeObserver = new ResizeObserver(() => this.resize());
  private themeObserver = new MutationObserver(() => {
    this.palette = this.makePalette();
    if (this.reducedMotion.matches) this.render();
  });

  constructor(
    private canvas: HTMLCanvasElement,
    kind: Kind,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.palette = this.makePalette();
    const asked = new URLSearchParams(location.search).get('swarm') as Kind | null;
    this.kind = asked && KINDS.includes(asked) ? asked : kind;
    this.resizeObserver.observe(document.documentElement);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    this.reducedMotion.addEventListener('change', this.schedule);
    document.addEventListener('visibilitychange', this.schedule);
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
    this.resize();
    this.schedule();
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.themeObserver.disconnect();
    this.reducedMotion.removeEventListener('change', this.schedule);
    document.removeEventListener('visibilitychange', this.schedule);
    window.removeEventListener('pointermove', this.onPointerMove);
    document.documentElement.removeEventListener('pointerleave', this.onPointerLeave);
  }

  private get dark() {
    return document.documentElement.classList.contains('dark');
  }

  /** The city's colours at noon, or after dark with its lights on. */
  private makePalette() {
    const t = this.dark ? TIMES.dusk : TIMES.day;
    return derive(makeEnv(t.alt, t.ha, 'clear'));
  }

  private onPointerMove = (e: PointerEvent) => {
    this.pointer = { x: e.clientX / this.scale, y: e.clientY / this.scale };
  };

  private onPointerLeave = () => {
    this.pointer = { x: -1e4, y: -1e4 };
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Lifecycle

  private resize() {
    // Art pixels a few screen pixels across: chunkier on wide screens, finer on phones.
    const scale = clamp(Math.round(window.innerWidth / 300), 3, 6);
    const W = Math.ceil(window.innerWidth / scale);
    const H = Math.ceil(window.innerHeight / scale);
    if (W === this.W && H === this.H && scale === this.scale) return;
    this.scale = scale;
    this.W = W;
    this.H = H;
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.style.width = `${W * scale}px`;
    this.canvas.style.height = `${H * scale}px`;
    this.measure();
    this.populate();
    if (this.reducedMotion.matches) this.render();
  }

  /** Where the things to drift round are, in art pixels. */
  private measure() {
    const s = this.scale;
    // The nav bar spans the page, so it counts only as far as its links reach.
    const marked = [...document.querySelectorAll<HTMLElement>('[data-swarm-avoid]')].map((el) => [el]);
    // They keep to the right of the middle of the text, where there is room to.
    const text = marked[0]?.[0].getBoundingClientRect();
    const middle = text ? (text.left + text.right) / 2 / s : 0;
    this.left = this.W - middle >= MIN_PATCH ? middle : 0;
    const nav = document.querySelector<HTMLElement>('nav[aria-label="Main"]');
    if (nav) marked.push([...nav.children] as HTMLElement[]);
    this.zones = marked
      .filter((els) => els.length > 0)
      .map((els) => {
        const rects = els.map((el) => el.getBoundingClientRect());
        return {
          l: Math.min(...rects.map((r) => r.left)) / s,
          t: Math.min(...rects.map((r) => r.top)) / s,
          r: Math.max(...rects.map((r) => r.right)) / s,
          b: Math.max(...rects.map((r) => r.bottom)) / s,
        };
      });
  }

  private populate() {
    const { W, H } = this;
    const spec = SPECS[this.kind];
    const count = clamp(Math.round((W * H) / spec.area), 3, 10);
    this.tracks = [];
    const inset = this.left + VERGE;
    this.entities = Array.from({ length: count }, () => ({
      x: inset + Math.random() * (W - VERGE - inset),
      y: VERGE + Math.random() * (H - 2 * VERGE),
      heading: Math.random() * TAU,
      cruise: spec.speed[0] + Math.random() * (spec.speed[1] - spec.speed[0]),
      speed: 0,
      phase: Math.random() * TAU,
      f1: 0.05 + Math.random() * 0.08,
      f2: 0.13 + Math.random() * 0.12,
      fade: 1,
      odo: 0,
      mode: 'drive' as const,
      scan: 0,
      target: 0,
      leg: 2 + Math.random() * 7,
      curve: (Math.random() - 0.5) * 0.12,
      grace: 0,
      twist: 0,
    }));
  }

  private schedule = () => {
    cancelAnimationFrame(this.raf);
    if (this.disposed || document.hidden) return;
    if (this.reducedMotion.matches) {
      this.render();
      return;
    }
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    // The page's layout can shift (fonts loading, text reflowing), so look again now and then.
    if (Math.floor(this.time * 2) !== Math.floor((this.time + dt) * 2)) this.measure();
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      this.step(STEP);
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.render();
    this.raf = requestAnimationFrame(this.frame);
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Roaming

  private step(dt: number) {
    this.time += dt;
    const { W, H, time, pointer, kind } = this;
    const spec = SPECS[kind];
    for (const e of this.entities) {
      if (kind === 'rovers') {
        this.drive(e, dt);
        continue;
      }
      const hx = Math.cos(e.heading);
      const hy = Math.sin(e.heading);
      // Everything to steer away from adds up to one push.
      let ax = 0;
      let ay = 0;
      let behind = false;
      let hurry = 0;

      // Keep to the right of the middle of the text.
      if (this.left > 0 && e.x < this.left + CLEARANCE) ax += 2 * clamp(1 - (e.x - this.left) / CLEARANCE, 0, 2);

      for (const z of this.zones) {
        const nx = clamp(e.x, z.l, z.r);
        const ny = clamp(e.y, z.t, z.b);
        if (nx === e.x && ny === e.y) {
          // Behind it: carry on through, leaning towards the nearest way out.
          behind = true;
          const gaps = [e.x - z.l, z.r - e.x, e.y - z.t, z.b - e.y];
          const k = gaps.indexOf(Math.min(...gaps));
          ax += [-0.5, 0.5, 0, 0][k];
          ay += [0, 0, -0.5, 0.5][k];
        } else {
          const gx = e.x - nx;
          const gy = e.y - ny;
          const gap = Math.hypot(gx, gy);
          if (gap < CLEARANCE) {
            ax += (gx / gap) * (1 - gap / CLEARANCE);
            ay += (gy / gap) * (1 - gap / CLEARANCE);
          }
        }
      }

      for (const o of this.entities) {
        if (o === e) continue;
        const gx = e.x - o.x;
        const gy = e.y - o.y;
        const g = Math.hypot(gx, gy);
        const near = spec.radius * spec.size * 2.6;
        if (g > 0 && g < near) {
          ax += (gx / g) * 1.5 * (1 - g / near);
          ay += (gy / g) * 1.5 * (1 - g / near);
        }
      }

      const px = e.x - pointer.x;
      const py = e.y - pointer.y;
      const pg = Math.hypot(px, py);
      if (pg > 0 && pg < SHY) {
        const k = 1 - pg / SHY;
        ax += (px / pg) * 4 * k;
        ay += (py / pg) * 4 * k;
        hurry = k;
      }

      // Meander, and turn away from the push: the cross product says which way round is away.
      const wander = spec.wander * (Math.sin(time * e.f1 * TAU + e.phase) + 0.6 * Math.sin(time * e.f2 * TAU + 2 * e.phase));
      const away = clamp((hx * ay - hy * ax) * 2.2, -spec.turn, spec.turn);
      e.heading += (wander + away) * dt;

      const want = e.cruise * (1 + 0.9 * hurry);
      e.speed += (want - e.speed) * Math.min(1, 2.5 * dt);
      const dist = e.speed * dt;
      e.x += hx * dist;
      e.y += hy * dist;

      e.odo += dist;

      // Off one edge, back in at the other; or, kept to the right of the text, back the way it came.
      if (e.x < -MARGIN) e.x += W + 2 * MARGIN;
      if (e.x > W + MARGIN) {
        if (this.left > 0) e.heading = Math.PI - e.heading;
        else e.x -= W + 2 * MARGIN;
      }
      if (e.y < -MARGIN) e.y += H + 2 * MARGIN;
      if (e.y > H + MARGIN) e.y -= H + 2 * MARGIN;

      e.fade += ((behind ? BEHIND : 1) - e.fade) * Math.min(1, 3 * dt);
    }
    if (this.tracks.length && time - this.tracks[0].born > 10) {
      this.tracks = this.tracks.filter((t) => time - t.born <= 10);
    }
  }

  /**
   * A rover's turn: it runs straight (or nearly), and when the run is over, or something is in the way, it stops,
   * turns on the spot with its wheels working against each other, and sets off again. Some stops it spends looking
   * around first.
   */
  private drive(e: Entity, dt: number) {
    const { W, H, time, pointer } = this;
    const spec = SPECS.rovers;
    const hx = Math.cos(e.heading);
    const hy = Math.sin(e.heading);
    const pivot = (target: number) => {
      e.mode = 'pivot';
      e.target = target;
    };
    const px = e.x - pointer.x;
    const py = e.y - pointer.y;
    const startled = Math.hypot(px, py) < SHY;
    const behind = this.zones.some((z) => e.x > z.l && e.x < z.r && e.y > z.t && e.y < z.b);
    e.grace = Math.max(0, e.grace - dt);
    let want = 0;

    if (e.mode === 'scan') {
      e.scan += dt / SCAN_TIME;
      if (e.scan >= 1 || startled) {
        e.scan = 0;
        pivot(startled ? Math.atan2(py, px) : e.heading + swerve());
      }
    } else if (e.mode === 'pivot') {
      // Only once it has pulled up.
      if (e.speed < 0.6) {
        const left = turnBetween(e.target, e.heading);
        const by = clamp(left, -spec.turn * dt, spec.turn * dt);
        e.heading += by;
        e.twist += by * 4.5;
        if (Math.abs(left) < 0.02) {
          e.mode = 'drive';
          e.leg = 4 + Math.random() * 6;
          e.curve = (Math.random() - 0.5) * 0.12;
          e.grace = 1.5;
        }
      }
    } else {
      want = e.cruise * (startled ? 1.6 : 1);
      e.heading += e.curve * dt;
      e.leg -= dt;
      // About to leave its patch: turn back in, more or less towards the middle of it.
      const l = this.left + VERGE;
      const ax = e.x + hx * LOOK;
      const ay = e.y + hy * LOOK;
      const leaving = (ax < l && hx < 0) || (ax > W - VERGE && hx > 0) || (ay < VERGE && hy < 0) || (ay > H - VERGE && hy > 0);
      const other = this.entities.find((o) => {
        if (o === e) return false;
        const gx = o.x - e.x;
        const gy = o.y - e.y;
        return Math.hypot(gx, gy) < spec.radius * spec.size * 2.8 && gx * hx + gy * hy > 0;
      });
      if (leaving) {
        pivot(Math.atan2(H / 2 - e.y, (l + W - VERGE) / 2 - e.x) + (Math.random() - 0.5) * 1.6);
      } else if (e.grace === 0) {
        if (startled && px * hx + py * hy < 0) pivot(Math.atan2(py, px) + (Math.random() - 0.5) * 0.6);
        else if (other) pivot(Math.atan2(e.y - other.y, e.x - other.x) + (Math.random() - 0.5) * 0.8);
        else if (e.leg <= 0) {
          if (Math.random() < 0.5 && !behind) {
            e.mode = 'scan';
            e.scan = 0.001;
          } else pivot(e.heading + swerve());
        }
      }
    }

    e.speed += (want - e.speed) * Math.min(1, 3 * dt);
    const dist = e.speed * dt;
    e.x += hx * dist;
    e.y += hy * dist;
    // Tread marks, a pair every couple of pixels.
    if (Math.floor(e.odo / 2) !== Math.floor((e.odo + dist) / 2)) {
      for (const side of [-4 * spec.size, 4 * spec.size]) {
        this.tracks.push({ x: e.x - hx * 4 - hy * side, y: e.y - hy * 4 + hx * side, born: time });
      }
    }
    e.odo += dist;
    e.fade += ((behind ? BEHIND : 1) - e.fade) * Math.min(1, 3 * dt);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Drawing

  /** A folded dart: a pale wing either side of a dark crease, with a notch in the tail. */
  private plane(): Paint {
    const p = this.palette;
    const paper = mix(p.snow, WHITE, 0.3);
    const wing = shade(paper, 0.88);
    const edge = shade(paper, this.dark ? 0.62 : 0.7);
    const crease = shade(paper, this.dark ? 0.5 : 0.6);
    return (u, v) => {
      if (u >= 7 || u < -6) return null;
      const av = Math.abs(v);
      const half = 0.5 + (5.2 * (7 - u)) / 13;
      if (av >= half) return null;
      if (u < -6 + Math.max(0, 2.4 - av)) return null;
      if (av < 0.55) return [crease, 1];
      if (av > half - 1 || u < -5 + Math.max(0, 2.4 - av)) return [edge, 1];
      return [v < 0 ? paper : wing, 1];
    };
  }

  /** A quadcopter: a round body with a light at the front, four arms, and a blurred rotor on each. */
  private drone(): Paint {
    const p = this.palette;
    const shell = p.metals[1];
    const steel = p.metals[0];
    const dark = p.metalDark;
    const spin = this.time * 34;
    return (u, v, e) => {
      const d = Math.hypot(u, v);
      if (d < 2.7) {
        if (u > 0.9 && Math.abs(v) < 0.8) return [p.eye, 1];
        return [d > 1.8 ? shade(shell, 0.8) : mix(shell, WHITE, 0.25), 1];
      }
      const su = u < 0 ? -1 : 1;
      const sv = v < 0 ? -1 : 1;
      const ru = u - su * 4.6;
      const rv = v - sv * 4.6;
      const r = Math.hypot(ru, rv);
      if (r < 0.95) return [dark, 1];
      if (Math.abs(Math.abs(u) - Math.abs(v)) < 0.75 && Math.max(Math.abs(u), Math.abs(v)) < 4.6) return [dark, 1];
      if (r < 3.4) {
        const a = spin * su * sv + e.phase;
        const blade = Math.abs(ru * Math.sin(a) - rv * Math.cos(a)) < 0.7;
        return [steel, blade ? 0.8 : r > 2.5 ? 0.34 : 0.2];
      }
      return null;
    };
  }

  /** A six-wheeled rover: a solar panel on its back, and a camera mast at the front with a light on it. */
  private rover(): Paint {
    const p = this.palette;
    const body = p.metals[1];
    const panel = p.glass[2];
    const line = shade(panel, 0.72);
    const mast = p.metals[4];
    const blink = Math.sin(this.time * 14) > 0;
    return (u, v, e) => {
      const av = Math.abs(v);
      if (av >= 3.2 && av < 5.2) {
        for (const w of [-4, 0.5, 5]) {
          if (Math.abs(u - w) < 1.6) return [frac(u + e.odo + (v < 0 ? -e.twist : e.twist), 1.6) < 0.55 ? mix(p.tire, WHITE, 0.3) : p.tire, 1];
        }
        return null;
      }
      if (u < -5.5 || u >= 6.5 || av >= 3.4) return null;
      if (u >= 2.6 && u < 6 && av < 1.6) {
        if (u >= 4.3 && av < 0.8) return [e.scan > 0 && blink ? mix(p.eye, WHITE, 0.6) : p.eye, 1];
        return [u < 3.4 ? shade(mast, 0.8) : mast, 1];
      }
      if (u >= -4.6 && u < 1.8 && av < 2.5) return [frac(u + 4.6, 2.1) < 0.6 || av < 0.45 ? line : panel, 1];
      return [av > 2.4 || u < -4.6 || u > 5.5 ? shade(body, 0.78) : body, 1];
    };
  }

  private render() {
    const { ctx, W, H, time, kind } = this;
    if (W === 0) return;
    ctx.clearRect(0, 0, W, H);
    const spec = SPECS[kind];
    const paint = kind === 'planes' ? this.plane() : kind === 'drones' ? this.drone() : this.rover();
    const R = Math.ceil(spec.radius * spec.size) + 1;
    const dark = this.dark;

    for (const t of this.tracks) {
      const life = 1 - (time - t.born) / 10;
      ctx.fillStyle = style(dark ? WHITE : BLACK, (dark ? 0.13 : 0.1) * life);
      ctx.fillRect(Math.round(t.x), Math.round(t.y), 1, 1);
    }

    // Shadows first, so nothing's shadow falls on top of anything else; then the things themselves.
    for (const pass of ['shadow', 'body'] as const) {
      for (const e of this.entities) {
        const a = (Math.round((e.heading / TAU) * DIRECTIONS) / DIRECTIONS) * TAU;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const cx = Math.round(e.x) + (pass === 'shadow' ? spec.shadow[0] : 0);
        const cy = Math.round(e.y) + (pass === 'shadow' ? spec.shadow[1] : 0);
        for (let dy = -R; dy < R; dy++) {
          for (let dx = -R; dx < R; dx++) {
            const qx = dx + 0.5;
            const qy = dy + 0.5;
            const hit = paint((qx * cos + qy * sin) / spec.size, (qy * cos - qx * sin) / spec.size, e);
            if (!hit) continue;
            ctx.fillStyle = pass === 'shadow' ? style(BLACK, (dark ? 0.3 : 0.1) * hit[1] * e.fade) : style(hit[0], hit[1] * e.fade);
            ctx.fillRect(cx + dx, cy + dy, 1, 1);
          }
        }
        // A rover looking around sends out a ring from its mast, twice.
        if (pass === 'body' && e.scan > 0) {
          const k = frac(e.scan * 2, 1);
          if (e.speed > 0.6) continue;
          const r = 5 + 13 * k;
          const ox = cx + Math.round(cos * 4.5 * spec.size);
          const oy = cy + Math.round(sin * 4.5 * spec.size);
          ctx.fillStyle = style(this.palette.eye, 0.5 * (1 - k) * e.fade);
          for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
            for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
              if (Math.abs(Math.hypot(dx, dy) - r) < 0.5) ctx.fillRect(ox + dx, oy + dy, 1, 1);
            }
          }
        }
      }
    }
  }
}
