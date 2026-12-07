import {
  TIMES,
  WEATHERS,
  fetchAustinWeather,
  isDaylight,
  makeEnv,
  sunNow,
  type Env,
  type Rgb,
  type TimeName,
  type Weather,
} from './env';
import { derive, mix, shade, type Palette } from './palette';
import { Pen, clamp, drawText, style, textWidth } from './pen';
import { STREET, Skyline } from './skyline';
import { SIZE, drawSprite, type Kind, type Look, type WalkerKind } from './sprites';

/**
 * An animated pixel-art downtown Austin that follows the real sky over Austin: the sun's position sets the time of
 * day, and live conditions set the weather. It is drawn on a small canvas, one canvas pixel per art pixel, and
 * scaled up with nearest-neighbour sampling. The buildings and street are baked once per change of light; only what
 * moves is redrawn each frame.
 *
 * `?time=sunrise|day|sunset|dusk|night|dawn` and `?weather=clear|partly|cloudy|fog|drizzle|rain|storm|snow` preview
 * a particular scene.
 */

type Box = { left: number; top: number; right: number; bottom: number };

const STEP = 1 / 60;
const MAX_STEPS = 4;
const MAX_WALKERS = 60;
const MEASURE_EVERY_FRAMES = 30;
const ENV_EVERY_MS = 20_000;
const WEATHER_EVERY_MS = 10 * 60_000;
// Content boxes closer than this (in CSS pixels) fade as one, so there's no stripe of city between them.
const MERGE_GAP = 48;
const INTERACTIVE = "a, button, input, textarea, select, label, [role='button'], [data-city-ignore]";
const AVOID_TARGETS = '[data-city-avoid]';
const SPAWN_ORDER: WalkerKind[] = ['person', 'biped', 'kid', 'roller', 'person', 'dog', 'courier'];
const GREETINGS: Record<WalkerKind, string[]> = {
  person: ['hi', 'hey', 'howdy', ':)'],
  kid: ['hi!', 'wow', ':)'],
  biped: ['01', 'hi', 'beep'],
  roller: ['bzz', '01', '...'],
  dog: ['arf', '<3'],
  courier: ['beep', '<3', 'hi'],
};
const HUMANS = new Set<Kind>(['person', 'kid']);
const VEHICLES = new Set<Kind>(['car', 'robotaxi', 'bus']);
// Traffic light cycle, in seconds: green, then amber, then red.
const LIGHT_CYCLE = [8, 2, 6];
const PAGE_DARK: Rgb = [26, 25, 23];
const PAGE_LIGHT: Rgb = [245, 244, 241];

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
  /** Fixed random choices of outfit, so someone keeps their look when the light changes. */
  picks: number[];
  look: Look;
  phase: number;
  spawnT: number;
}

interface Cloud {
  x: number;
  y: number;
  w: number;
  speed: number;
  px: [number, number, boolean][];
  sprite: HTMLCanvasElement;
}

export class CityEngine {
  private ctx: CanvasRenderingContext2D;
  private city = document.createElement('canvas');
  private cityCtx: CanvasRenderingContext2D;
  private pen = new Pen();
  private env: Env;
  private palette: Palette;
  private skyline: Skyline | null = null;
  private scale = 4;
  private W = 0;
  private H = 0;
  private gy = 0;

  private weather: Weather = 'clear';
  private cover: number | undefined;
  private timeParam: TimeName | null = null;
  private weatherParam: Weather | null = null;
  private envTimer = 0;
  private weatherTimer = 0;

  private stars: { x: number; y: number; big: boolean; phase: number; speed: number }[] = [];
  private clouds: Cloud[] = [];
  private drops: { x: number; y: number; v: number }[] = [];
  private flakes: { x: number; y: number; v: number; phase: number; big: boolean }[] = [];
  private flyers: { x: number; y: number; vx: number; vy: number; phase: number }[] = [];
  private meteor: { x: number; y: number; life: number } | null = null;
  private bolt: [number, number][] = [];
  private flash = 0;
  private nextStrike = 4;

  private agents: Agent[] = [];
  private nextId = 1;
  private spawned = 0;
  private time = 0;
  private flickerT = 0;
  private pointer = { x: -1e4, y: -1e4, active: false };
  private avoid: Box[] = [];

  private raf = 0;
  private last = 0;
  private acc = 0;
  private frames = 0;
  private visible = true;
  private disposed = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private resizeObserver = new ResizeObserver(() => this.resize());
  private intersectionObserver = new IntersectionObserver(([entry]) => {
    this.visible = entry.isIntersecting;
    this.schedule();
  });
  private themeObserver = new MutationObserver(() => this.refreshEnv());

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.cityCtx = this.city.getContext('2d', { willReadFrequently: true })!;

    const query = new URLSearchParams(location.search);
    const time = query.get('time') as TimeName | null;
    const weather = query.get('weather') as Weather | null;
    if (time && time in TIMES) this.timeParam = time;
    if (weather && WEATHERS.includes(weather)) this.weatherParam = weather;
    // A previewed time of day brings its own page theme.
    if (this.timeParam) this.setTheme(isDaylight(TIMES[this.timeParam].alt) ? 'light' : 'dark');

    this.env = this.currentEnv();
    this.palette = derive(this.env);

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
    this.envTimer = window.setInterval(() => this.refreshEnv(), ENV_EVERY_MS);
    if (!this.weatherParam) {
      void this.loadWeather();
      this.weatherTimer = window.setInterval(() => !document.hidden && void this.loadWeather(), WEATHER_EVERY_MS);
    }
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.envTimer);
    clearInterval(this.weatherTimer);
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
  // Time, weather and theme

  private get dark() {
    return document.documentElement.classList.contains('dark');
  }

  private setTheme(theme: 'light' | 'dark') {
    const root = document.documentElement;
    if (root.classList.contains(theme)) return;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
  }

  /** The visitor picked a theme with the toggle this session, so the page no longer follows Austin's sun. */
  private get themeChosen() {
    try {
      return sessionStorage.getItem('theme') !== null;
    } catch {
      return false;
    }
  }

  private async loadWeather() {
    const now = await fetchAustinWeather();
    if (!now || this.disposed) return;
    this.weather = now.weather;
    this.cover = now.cover;
    this.refreshEnv();
  }

  private currentEnv(): Env {
    const weather = this.weatherParam ?? this.weather;
    if (this.timeParam) {
      const t = TIMES[this.timeParam];
      return makeEnv(t.alt, t.ha, weather, this.cover);
    }
    const sun = sunNow();
    const day = isDaylight(sun.alt);
    // Left alone, the page is light while the sun is up over Austin and dark once it sets.
    if (!this.themeChosen) this.setTheme(day ? 'light' : 'dark');
    // The toggle shows the other half of the day: the same city at night, or at noon.
    if (this.dark && day) return makeEnv(TIMES.night.alt, TIMES.night.ha, weather, this.cover);
    if (!this.dark && !day) return makeEnv(TIMES.day.alt, TIMES.day.ha, weather, this.cover);
    return makeEnv(sun.alt, sun.ha, weather, this.cover);
  }

  private refreshEnv() {
    const next = this.currentEnv();
    const repaint = next.key !== this.env.key;
    this.env = next;
    if (!repaint) return;
    this.relight();
    if (this.reducedMotion.matches) this.drawStill();
  }

  /** Repaint everything still for the current light and weather. */
  private relight() {
    if (this.W === 0) return;
    const { W, H, gy, env } = this;
    this.palette = derive(env);
    this.skyline = new Skyline(this.cityCtx, W, H, gy, this.palette, env);
    this.skyline.build();
    for (const a of this.agents) a.look = this.look(a.kind, a.picks);
    for (const c of this.clouds) this.paintCloud(c);

    const area = W * H;
    const rain = env.weather === 'storm' ? area / 70 : env.weather === 'rain' ? area / 110 : env.weather === 'drizzle' ? area / 380 : 0;
    this.drops = Array.from({ length: Math.round(rain) }, () => ({
      x: Math.random() * (W + 60),
      y: Math.random() * H,
      v: 0.8 + Math.random() * 0.4,
    }));
    this.flakes = Array.from({ length: env.weather === 'snow' ? Math.round(area / 190) : 0 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      v: 0.6 + Math.random() * 0.8,
      phase: Math.random() * 6.28,
      big: Math.random() < 0.2,
    }));
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Lifecycle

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
    this.makeSky();
    this.relight();
    this.populate();
    this.measureContent();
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
    if (++this.frames % MEASURE_EVERY_FRAMES === 0) this.measureContent();
    this.render();
    this.raf = requestAnimationFrame(this.frame);
  };

  // Reduced motion: let everyone spread out, then hold one frame, without lightning.
  private drawStill() {
    if (this.time < 3) for (let i = 0; i < 180; i++) this.step(STEP);
    this.flash = 0;
    this.measureContent();
    this.render();
  }

  /** Content over the city carries data-city-avoid; the city fades beneath it so the text stays readable. */
  private measureContent() {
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
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Sky

  private makeSky() {
    const { W, gy } = this;
    this.stars = Array.from({ length: Math.round((W * gy) / 240) }, () => ({
      x: Math.floor(Math.random() * W),
      y: Math.floor(Math.random() * gy * 0.8),
      big: Math.random() < 0.08,
      phase: Math.random() * 6.28,
      speed: 0.6 + Math.random() * 1.8,
    }));
    // Enough clouds for an overcast sky; a clear one shows only the first few.
    this.clouds = Array.from({ length: Math.max(6, Math.round(W / 12)) }, (_, k) => {
      const w = 20 + Math.floor(Math.random() * 30);
      const px: [number, number, boolean][] = [];
      const puffs = 3 + Math.floor(Math.random() * 3);
      // A few overlapping puffs, flat along the bottom.
      for (let i = 0; i < puffs; i++) {
        const cx = 5 + (i / (puffs - 1)) * (w - 10);
        const r = 3 + Math.random() * 3 + (i > 0 && i < puffs - 1 ? 2.5 : 0);
        for (let dy = -Math.ceil(r); dy <= 0; dy++) {
          for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
            if (dx * dx + dy * dy <= r * r) px.push([Math.round(cx + dx), Math.round(9 + dy), dy >= -1]);
          }
        }
      }
      const cloud: Cloud = {
        x: Math.random() * W,
        // The first few ride high; the rest fill in lower as the sky closes over.
        y: 2 + Math.floor(Math.random() * gy * (k < 5 ? 0.3 : 0.55)),
        w,
        speed: 1.2 + Math.random() * 2.4,
        px,
        sprite: document.createElement('canvas'),
      };
      cloud.sprite.width = w + 2;
      cloud.sprite.height = 11;
      return cloud;
    });
  }

  private paintCloud(c: Cloud) {
    const ctx = c.sprite.getContext('2d')!;
    ctx.clearRect(0, 0, c.sprite.width, c.sprite.height);
    for (const [x, y, low] of c.px) {
      ctx.fillStyle = style(low ? this.palette.cloudShade : this.palette.cloud);
      ctx.fillRect(x, y, 1, 1);
    }
  }

  private rect(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1) {
    if (alpha <= 0) return;
    this.ctx.fillStyle = style(c, alpha);
    this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  private disc(cx: number, cy: number, r: number, c: Rgb, alpha = 1) {
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.floor(Math.sqrt(r * r + r - dy * dy));
      this.rect(cx - half, cy + dy, half * 2 + 1, 1, c, alpha);
    }
  }

  private drawSky() {
    const { W, gy, env, palette: p, time } = this;
    // The gradient steps down in bands, as pixel art does.
    const bands = 18;
    for (let b = 0; b < bands; b++) {
      const y0 = Math.floor((b / bands) * gy);
      const y1 = Math.floor(((b + 1) / bands) * gy);
      this.rect(0, y0, W, y1 - y0, mix(env.skyTop, env.skyHorizon, (b / (bands - 1)) ** 1.5));
    }

    for (const s of this.stars) {
      const a = (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(time * s.speed + s.phase))) * env.stars;
      this.rect(s.x, s.y, 1, 1, [255, 250, 240], a);
      if (s.big && a > 0.7) {
        this.rect(s.x - 1, s.y, 3, 1, [255, 250, 240], a * 0.45);
        this.rect(s.x, s.y - 1, 1, 3, [255, 250, 240], a * 0.45);
      }
    }
    if (this.meteor) {
      const m = this.meteor;
      for (let k = 0; k < 8; k++) this.rect(m.x - k, m.y - k * 0.5, 1, 1, [255, 250, 240], (1 - k / 8) * Math.min(1, m.life) * env.stars);
    }

    // The sun rises on the left and sets on the right; the moon keeps the opposite watch.
    const horizon = gy - 14;
    const across = (ha: number) => Math.round(W * (0.5 + clamp(ha / 105, -1, 1) * 0.42));
    const up = (alt: number) => Math.round(horizon - (clamp(alt, -6, 70) / 70) * (horizon - 12));
    const clear = env.weather === 'clear' || env.weather === 'partly' ? 1 : env.weather === 'cloudy' || env.weather === 'fog' ? 0.25 : 0;
    if (env.alt > -5 && clear > 0) {
      const low = clamp(1 - env.alt / 14, 0, 1);
      const sun = mix([255, 246, 208], [255, 142, 76], low);
      const x = across(env.ha);
      const y = up(env.alt);
      this.disc(x, y, 12, sun, 0.1 * clear);
      this.disc(x, y, 9, sun, 0.16 * clear);
      this.disc(x, y, 6, sun, clear);
      this.disc(x - 1, y - 1, 3, mix(sun, [255, 255, 255], 0.5), clear);
    }
    if (env.alt < 0 && clear > 0) {
      const a = clamp(-env.alt / 6, 0, 1) * clear;
      const x = across(env.ha > 0 ? env.ha - 180 : env.ha + 180);
      const y = up(Math.min(60, -env.alt * 0.9));
      const moon: Rgb = [240, 234, 214];
      this.disc(x, y, 9, moon, 0.08 * a);
      this.disc(x, y, 6, moon, a);
      this.rect(x - 2, y - 2, 2, 2, shade(moon, 0.85), a);
      this.rect(x + 2, y + 1, 2, 1, shade(moon, 0.85), a);
      this.rect(x - 1, y + 3, 1, 1, shade(moon, 0.85), a);
    }

    const shown = Math.round(this.clouds.length * env.cover);
    for (let k = 0; k < shown; k++) {
      const c = this.clouds[k];
      const x = Math.round(c.x);
      this.ctx.globalAlpha = env.lights > 0.8 ? 0.8 : 1;
      this.ctx.drawImage(c.sprite, x, c.y);
      if (x + c.w > W) this.ctx.drawImage(c.sprite, x - W - c.w, c.y);
    }
    this.ctx.globalAlpha = 1;

    if (this.flash > 0 && this.bolt.length) {
      for (let k = 1; k < this.bolt.length; k++) {
        const [x0, y0] = this.bolt[k - 1];
        const [x1, y1] = this.bolt[k];
        for (let y = y0; y <= y1; y++) {
          this.rect(Math.round(x0 + ((x1 - x0) * (y - y0)) / Math.max(1, y1 - y0)), y, 1, 1, [255, 255, 255], Math.min(1, this.flash * 2));
        }
      }
    }

    // Birds by day; at dusk, the bats come out from under the Congress Avenue bridge.
    for (const f of this.flyers) {
      const upstroke = Math.sin(time * 11 + f.phase) > 0;
      this.rect(f.x - 1, f.y + (upstroke ? -1 : 0), 1, 1, p.bird);
      this.rect(f.x, f.y, 1, 1, p.bird);
      this.rect(f.x + 1, f.y + (upstroke ? -1 : 0), 1, 1, p.bird);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Drawing

  private render() {
    const { ctx, W, H, gy, env, palette: p, time, skyline } = this;
    if (W === 0 || !skyline) return;
    this.drawSky();
    ctx.drawImage(this.city, 0, 0);

    if (env.weather === 'fog') {
      // Fog lies thickest along the street.
      this.rect(0, 0, W, gy, env.skyHorizon, 0.22);
      for (let k = 0; k < 5; k++) this.rect(0, gy - 50 + k * 10, W, 50 - k * 10, env.skyHorizon, 0.12);
    }

    for (const b of skyline.beacons) {
      const on = Math.sin(time * 2.2 + b.phase) > 0.2;
      this.rect(b.x, b.y, 1, 1, on ? p.beacon : shade(p.beacon, 0.45));
      if (on) this.rect(b.x - 1, b.y - 1, 3, 3, p.beacon, 0.25 * p.lights);
    }
    const light = this.lightState();
    const lamps: Rgb[] = [
      [240, 60, 50],
      [250, 190, 50],
      [80, 220, 110],
    ];
    for (let k = 0; k < 3; k++) {
      const on = (light === 'red' && k === 0) || (light === 'amber' && k === 1) || (light === 'green' && k === 2);
      this.rect(skyline.signal.x, skyline.signal.y + k * 2 + 1, 1, 1, on ? lamps[k] : shade(lamps[k], 0.3));
    }

    // Things that move, back to front.
    const depth = (a: Agent) => (a.kind === 'drone' ? 0 : VEHICLES.has(a.kind) ? 3 + a.lane : 1 + this.laneOf(a));
    const sorted = [...this.agents].sort((a, b) => depth(a) - depth(b));
    for (const a of sorted) this.drawAgent(a);

    // Headlight beams, once the lights are on.
    if (p.lights > 0.1) {
      for (const a of this.agents) {
        if (!VEHICLES.has(a.kind)) continue;
        const { w } = SIZE[a.kind];
        const beamY = this.vehicleTop(a) + (a.kind === 'bus' ? 10 : 6);
        for (let k = 1; k <= 12; k++) {
          const x = a.dir > 0 ? a.x + w + k - 1 : a.x - k;
          const spread = Math.floor(k / 4);
          this.rect(x, beamY - spread, 1, 1 + spread * 2, p.headlight, (k <= 4 ? 0.16 : k <= 8 ? 0.1 : 0.05) * p.lights);
        }
      }
    }

    this.drawWeather();
    for (const a of this.agents) this.drawBubble(a);

    // The city fades under page content, in a few hard steps.
    const page = this.dark ? PAGE_DARK : PAGE_LIGHT;
    for (const b of this.avoid) {
      for (const [pad, alpha] of [
        [4, 0.3],
        [2, 0.42],
        [0, 0.6],
      ] as const) {
        this.rect(b.left - pad, b.top - pad, b.right - b.left + pad * 2, b.bottom - b.top + pad * 2, page, alpha);
      }
    }
    void H;
  }

  private drawWeather() {
    const { W, H, gy, env, palette: p, time } = this;
    if (this.drops.length) {
      const long = env.weather === 'drizzle' ? 2 : 4;
      const alpha = env.weather === 'drizzle' ? 0.4 : 0.55;
      for (const d of this.drops) {
        // Each streak leans with the wind.
        this.rect(d.x, d.y, 1, long - 1, p.rain, alpha);
        this.rect(d.x - 1, d.y + long - 1, 1, long - 1, p.rain, alpha);
      }
      // Splashes dance on the street.
      const n = Math.round(this.drops.length / 14);
      for (let k = 0; k < n; k++) {
        const seed = Math.floor(time * 12) * 31 + k * 17;
        const x = (seed * 53) % W;
        const y = gy + 2 + ((seed * 29) % (H - gy - 3));
        this.rect(x, y, 2, 1, p.rain, 0.5);
      }
    }
    for (const f of this.flakes) {
      this.rect(f.x + Math.sin(time * 1.3 + f.phase) * 2, f.y, f.big ? 2 : 1, f.big ? 2 : 1, p.snow, f.big ? 0.95 : 0.8);
    }
    if (this.flash > 0) this.rect(0, 0, W, H, [236, 240, 255], Math.min(0.5, this.flash * 0.6));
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
    const { w, h, cycle } = SIZE[a.kind];
    const pose = {
      t: (a.dist / cycle) % 1,
      moving: a.pause <= 0,
      time: this.time,
      phase: a.phase,
      spin: a.dist / 2.5,
      rain: this.env.wet,
    };
    const alpha = clamp(a.spawnT / 0.4, 0, 1);
    const top = this.topOf(a);
    // A small shadow under anyone on the sidewalk.
    if (!VEHICLES.has(a.kind) && a.kind !== 'drone') this.rect(a.x + 1, top + h, w - 2, 1, [0, 0, 0], 0.18 * alpha);
    this.pen.at(this.ctx, a.x, top, w, a.face, alpha);
    drawSprite(this.pen, a.kind, a.look, pose, this.palette);
  }

  private drawBubble(a: Agent) {
    if (a.bubbleT <= 0 || !a.bubble) return;
    const p = this.palette;
    const k = clamp(a.bubbleT / 0.3, 0, 1) * clamp(a.spawnT / 0.4, 0, 1);
    const bw = textWidth(a.bubble) + 4;
    const cx = Math.round(a.x + SIZE[a.kind].w / 2);
    const bx = cx - Math.floor(bw / 2);
    const by = this.topOf(a) - (this.env.wet && HUMANS.has(a.kind) ? 18 : 11);
    this.rect(bx + 1, by, bw - 2, 9, p.ink, 0.94 * k);
    this.rect(bx, by + 1, bw, 7, p.ink, 0.94 * k);
    this.rect(cx, by + 9, 1, 1, p.ink, 0.94 * k);
    drawText(this.ctx, a.bubble, bx + 2, by + 2, p.paper, k);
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

  private look(kind: Kind, r: number[]): Look {
    const p = this.palette;
    return {
      skin: pick(p.skins, r[0]),
      hair: pick(p.hairs, r[1]),
      shirt: pick(p.shirts, r[2]),
      pants: pick(p.pants, r[3]),
      metal: pick(p.metals, r[4]),
      paint: pick(p.shirts, r[5]),
      body: kind === 'robotaxi' ? p.metals[4] : kind === 'bus' ? pick([p.cars[4], p.cars[1]], r[6]) : pick(p.cars, r[6]),
      extra: pick(p.shirts, r[7]),
      hairStyle: Math.floor(r[8] * 30),
      backpack: r[9] < 0.3,
      parcel: r[10] < 0.45,
    };
  }

  private make(kind: Kind, x: number, lane: number, dir: 1 | -1, speed: number): Agent {
    const picks = Array.from({ length: 11 }, Math.random);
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
      picks,
      look: this.look(kind, picks),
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
      this.agents.push(this.makeDrone(rand() * W, 8 + Math.floor(rand() * gy * 0.3)));
    }
    const vehicles = clamp(Math.round(W / 110), 2, 5);
    for (let k = this.agents.filter((a) => VEHICLES.has(a.kind)).length; k < vehicles; k++) {
      const kind = k === 1 && W > 240 ? 'bus' : rand() < 0.3 ? 'robotaxi' : 'car';
      this.agents.push(this.makeVehicle(kind, k % 2, (k / vehicles) * W + rand() * 20));
    }
    // Drones stay in the sky if the window got shorter.
    for (const a of this.agents) if (a.kind === 'drone') a.y = Math.min(a.y, Math.max(4, gy - 60));
  }

  private step(dt: number) {
    this.time += dt;
    const { W, H, gy, env, skyline } = this;
    if (!skyline) return;

    // Windows go on and off around the city.
    this.flickerT -= dt;
    if (this.flickerT <= 0 && skyline.windows.length) {
      this.flickerT = 0.2 + Math.random() * 0.5;
      const win = skyline.windows[Math.floor(Math.random() * skyline.windows.length)];
      win.lit = Math.random() < 0.45;
      skyline.paintWindow(win);
    }

    // Wind picks up with the weather.
    const wind = env.weather === 'storm' ? 4 : env.wet ? 2 : 1;
    for (const c of this.clouds) {
      c.x += c.speed * wind * dt;
      if (c.x > W) c.x -= W + c.w;
    }
    const fall = env.weather === 'drizzle' ? 110 : env.weather === 'storm' ? 230 : 180;
    for (const d of this.drops) {
      d.y += fall * d.v * dt;
      d.x -= fall * 0.28 * wind * 0.5 * d.v * dt;
      if (d.y > H) {
        d.y = -4;
        d.x = Math.random() * (W + 60);
      }
    }
    for (const f of this.flakes) {
      f.y += 14 * f.v * dt;
      f.x -= 3 * dt;
      if (f.y > H) {
        f.y = -2;
        f.x = Math.random() * (W + 10);
      }
    }
    if (env.weather === 'storm') {
      this.flash = Math.max(0, this.flash - dt * 3.5);
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) {
        this.nextStrike = 3 + Math.random() * 9;
        this.flash = 1;
        // A bolt forks down from the cloud base toward the skyline.
        let x = W * (0.1 + Math.random() * 0.8);
        let y = 4;
        this.bolt = [[Math.round(x), y]];
        while (y < gy * 0.6) {
          y += 4 + Math.floor(Math.random() * 6);
          x += (Math.random() - 0.5) * 12;
          this.bolt.push([Math.round(x), y]);
        }
      }
    } else this.flash = 0;

    this.stepSky(dt);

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
          const toLine = a.dir > 0 ? skyline.crossX - 2 - front : front - (skyline.crossX + 24);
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

  private stepSky(dt: number) {
    const { W, gy, env } = this;
    const fair = !env.wet && env.weather !== 'snow' && env.weather !== 'fog';
    const dusk = env.ha > 0 && env.alt < 5 && env.alt > -10;
    if (this.flyers.length === 0 && fair && (env.alt > 0 || dusk) && Math.random() < (dusk ? 0.12 : 0.05) * dt) {
      const dir = Math.random() < 0.5 ? 1 : -1;
      if (dusk) {
        // Bats pour up and out in a long ribbon.
        const n = 24 + Math.floor(Math.random() * 20);
        for (let k = 0; k < n; k++) {
          this.flyers.push({
            x: dir > 0 ? -4 - k * 3 - Math.random() * 4 : W + 4 + k * 3 + Math.random() * 4,
            y: gy * 0.62 + Math.random() * 8,
            vx: dir * (20 + Math.random() * 4),
            vy: -(5 + Math.random() * 3),
            phase: Math.random() * 6,
          });
        }
      } else {
        const y = 10 + Math.random() * gy * 0.3;
        for (let k = 0; k < 3 + Math.floor(Math.random() * 3); k++) {
          this.flyers.push({ x: dir > 0 ? -6 - k * 5 : W + 6 + k * 5, y: y + (k % 2) * 3 + k, vx: dir * 15, vy: 0, phase: Math.random() * 6 });
        }
      }
    }
    for (const f of this.flyers) {
      f.x += f.vx * dt;
      f.y += (f.vy + Math.sin(this.time * 3 + f.phase) * 3) * dt;
    }
    this.flyers = this.flyers.filter((f) => f.x > -160 && f.x < W + 160 && f.y > -6);

    if (!this.meteor && env.stars > 0.5 && Math.random() < 0.05 * dt) {
      this.meteor = { x: Math.random() * W * 0.8, y: Math.random() * gy * 0.25, life: 1 };
    }
    if (this.meteor) {
      this.meteor.x += 90 * dt;
      this.meteor.y += 45 * dt;
      this.meteor.life -= dt * 1.6;
      if (this.meteor.life <= 0) this.meteor = null;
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
      this.say(agent, HUMANS.has(kind) ? 'howdy' : 'boot', 1.4);
    }
    agent.spawnT = 0;
    this.agents.push(agent);
    // Keep the street from filling up: the oldest walker heads home.
    const walkers = this.agents.filter((a) => !VEHICLES.has(a.kind));
    if (walkers.length > MAX_WALKERS) this.agents.splice(this.agents.indexOf(walkers[0]), 1);
  };
}
