import { TIMES, makeEnv, type Rgb } from '../city/env';
import { derive, mix, shade, type Palette } from '../city/palette';
import { clamp, style } from '../city/pen';

/**
 * Pixel-art humanoid robots moving a box back and forth across their column of the home page. Where there is room,
 * two robots share the work: one picks the box up and carries it to the middle, hands it to the other, and that one
 * carries it on and sets it down at the far side; then they swap roles and bring it back. Where there isn't, a
 * single robot carries it all the way. Drawn like the city, one canvas pixel per art pixel, scaled up with
 * nearest-neighbour sampling, in the city's own colours. Nothing is drawn behind them.
 *
 * Each robot is a small skeleton posed by inverse kinematics; every body part is a rectangle laid along a bone and
 * painted pixel by pixel, so the limbs move smoothly instead of flipping between fixed frames. What they do is a
 * script of beats: in each beat every robot does one thing (or holds still), and the beat lasts as long as the
 * slowest of them, so the two stay in step.
 *
 * `?t=<seconds>` holds the routine at one moment, to preview a pose.
 */

const STEP = 1 / 60;
const MAX_STEPS = 4;
const TAU = Math.PI * 2;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

// Bone lengths, in art pixels.
const THIGH = 15;
const SHIN = 14;
const ANKLE = 3;
const SHOULDER = 16;
const UPPER_ARM = 12;
const FOREARM = 12;
const BOX_W = 14;
const BOX_H = 11;
/** How far in front of its feet a robot picks the box up and sets it down. */
const REACH = 19;
/** Length and duration of one walking step. */
const STRIDE = 14;
const STEP_TIME = 0.36;
const TURN_TIME = 0.55;
/** The gap between a box set down at either end and the edge of the stage. */
const EDGE = 3;
/** Stage width, in art pixels, from which two robots share the work. */
const DUO_WIDTH = 100;

/** Where the hips and hands are, relative to the feet. x runs forward, y up from the ground. */
interface Pose {
  hx: number;
  hy: number;
  /** Torso lean, in radians: positive is forward. */
  lean: number;
  handX: number;
  handY: number;
  /** Where the middle of a box held in this pose sits, across from the hands. */
  boxX: number;
}

const STAND: Pose = { hx: 0, hy: 31.6, lean: 0.04, handX: 2.5, handY: 25, boxX: 2.5 };
const SQUAT: Pose = { hx: -7, hy: 18, lean: 1.05, handX: REACH, handY: 6, boxX: REACH };
const HOLD: Pose = { hx: -1, hy: 31.6, lean: -0.07, handX: 12, handY: 29, boxX: 12 };
/** Arms held out to pass the box over or take it, the hands on the near side of a box held further out. */
const OFFER: Pose = { hx: -1, hy: 31.6, lean: -0.02, handX: 10, handY: 27, boxX: 14 };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const blend = (a: Pose, b: Pose, k: number): Pose => ({
  hx: lerp(a.hx, b.hx, k),
  hy: lerp(a.hy, b.hy, k),
  lean: lerp(a.lean, b.lean, k),
  handX: lerp(a.handX, b.handX, k),
  handY: lerp(a.handY, b.handY, k),
  boxX: lerp(a.boxX, b.boxX, k),
});

type Point = [number, number];
/** Colours a pixel of a part: `u` runs along the bone from its start, `v` across it (positive is the front). */
type Paint = (u: number, v: number, len: number) => Rgb | null;

/** The middle joint of a two-bone limb. `bend` picks which way the joint points. */
function joint(a: Point, b: Point, l1: number, l2: number, bend: 1 | -1): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along)) * bend;
  const ux = dx / (Math.hypot(dx, dy) || 1);
  const uy = dy / (Math.hypot(dx, dy) || 1);
  return [a[0] + ux * along - uy * out, a[1] + uy * along + ux * out];
}

/**
 * Screen pixels per art pixel. Set by the window, not the column the robots pace in, so they are the same size
 * however wide it is, and shared with the drones so the whole page is drawn on one pixel grid.
 */
export const artScale = () => clamp(Math.round(window.innerWidth / 224), 5, 8);

// ---------------------------------------------------------------------------------------------------------------
// The script

/** One thing a robot does in a beat. Each starts from wherever the robot is and however it stands. */
type Act =
  /** Ease into another pose; `glow` brightens its lights, as its grippers close or open. */
  | { kind: 'move'; to: Pose; time: number; glow?: boolean }
  /** Swivel round on the spot to face the other way. */
  | { kind: 'turn' }
  /** Walk forward, holding the arms as they are. */
  | { kind: 'walk'; by: number };

interface Beat {
  /** What each robot does, by index; a robot with nothing to do holds still. */
  acts: Record<number, Act>;
  /** At the start of the beat, a robot takes hold of the box, or lets go of it. */
  grip?: number;
  release?: number;
  /** The shortest the beat can be, when nobody is doing anything. */
  min?: number;
}

/** The box: in someone's hands, or on the ground where it was let go, in that robot's frame at the time. */
type Box = { holder: number } | { ox: number; k: number; lx: number };

interface Robot {
  x: number;
  face: 1 | -1;
  pose: Pose;
}

/** One robot's part in one beat: what it does, and where it starts from. */
interface Track extends Robot {
  act: Act | null;
}

interface Scene {
  beats: { at: number; dur: number; tracks: Track[]; box: Box }[];
  cycle: number;
}

/** Walking steps to cover a distance: full strides, then one to bring the feet together. */
const walkSteps = (by: number) => (by > 0 ? Math.ceil(by / STRIDE) + 1 : 0);

function actTime(act: Act | null) {
  if (!act) return 0;
  if (act.kind === 'move') return act.time;
  if (act.kind === 'turn') return TURN_TIME;
  return walkSteps(act.by) * STEP_TIME;
}

/** Lays the beats end to end, working out where every robot and the box are at the start of each. */
function compile(robots: Robot[], box: Box, script: Beat[]): Scene {
  const now = robots.map((r) => ({ ...r }));
  const beats: Scene['beats'] = [];
  let at = 0;
  for (const beat of script) {
    if (beat.grip !== undefined) box = { holder: beat.grip };
    if (beat.release !== undefined) {
      const r = now[beat.release];
      box = { ox: r.x, k: r.face, lx: Math.round(r.pose.boxX) - BOX_W / 2 };
    }
    const tracks = now.map((r, i) => ({ ...r, act: beat.acts[i] ?? null }));
    const dur = Math.max(beat.min ?? 0, ...tracks.map((t) => actTime(t.act)));
    beats.push({ at, dur, tracks, box });
    for (const t of tracks) {
      const r = now[tracks.indexOf(t)];
      if (t.act?.kind === 'move') r.pose = t.act.to;
      if (t.act?.kind === 'turn') r.face = -r.face as 1 | -1;
      if (t.act?.kind === 'walk') r.x += r.face * t.act.by;
    }
    at += dur;
  }
  return { beats, cycle: at };
}

const move = (to: Pose, time: number, glow = false): Act => ({ kind: 'move', to, time, glow });
const turn: Act = { kind: 'turn' };
const walk = (by: number): Act => ({ kind: 'walk', by });

/** One robot carries the box from one end to the other, and back. */
function solo(W: number): Scene {
  const travel = clamp(W - 2 * (REACH + BOX_W / 2) - 2 * EDGE, 0, 6 * STRIDE);
  const x = Math.round(W / 2 + travel / 2);
  const carry: Beat[] = [
    { acts: {}, min: 1 },
    { acts: { 0: move(SQUAT, 0.85) } },
    { acts: { 0: move(SQUAT, 0.3, true) }, grip: 0 },
    { acts: { 0: move(HOLD, 0.95) } },
    { acts: { 0: turn } },
    { acts: { 0: walk(travel) } },
    { acts: { 0: move(SQUAT, 0.95) } },
    { acts: { 0: move(SQUAT, 0.3, true) }, release: 0 },
    { acts: { 0: move(STAND, 0.85) } },
  ];
  return compile([{ x, face: 1, pose: STAND }], { ox: x, k: 1, lx: REACH - BOX_W / 2 }, [...carry, ...carry]);
}

/**
 * Two robots, one at each end, pass the box between them in the middle. Each half of the routine ends with the
 * robots swapped round, so the second half is the first with their roles reversed.
 */
function duo(W: number): Scene {
  // Home spots, from where the box set down in front of each sits EDGE pixels in from its end of the stage.
  const left = EDGE + BOX_W / 2 + REACH;
  const right = W - left;
  // Where they meet, facing each other, both holding the box between them.
  const meetLeft = Math.round(W / 2) - OFFER.boxX;
  const meetRight = meetLeft + 2 * OFFER.boxX;
  const travel = [right - meetRight, meetLeft - left];

  const half = (c: number, r: number): Beat[] => [
    { acts: {}, min: 0.8 },
    { acts: { [c]: move(SQUAT, 0.85) } },
    { acts: { [c]: move(SQUAT, 0.3, true) }, grip: c },
    { acts: { [c]: move(HOLD, 0.95) } },
    { acts: { [c]: turn } },
    { acts: { [c]: walk(travel[c]), [r]: walk(travel[r]) } },
    { acts: { [c]: move(OFFER, 0.6), [r]: move(OFFER, 0.6) } },
    { acts: { [c]: move(OFFER, 0.35, true), [r]: move(OFFER, 0.35, true) }, grip: r },
    { acts: { [c]: move(STAND, 0.7), [r]: move(HOLD, 0.7) } },
    { acts: { [c]: turn, [r]: turn } },
    { acts: { [c]: walk(travel[c]), [r]: walk(travel[r]) } },
    { acts: { [c]: turn, [r]: move(SQUAT, 0.95) } },
    { acts: { [r]: move(SQUAT, 0.3, true) }, release: r },
    { acts: { [r]: move(STAND, 0.85) } },
  ];
  // The right-hand robot starts over the box, the left-hand one waiting for it.
  return compile(
    [
      { x: right, face: 1, pose: STAND },
      { x: left, face: 1, pose: STAND },
    ],
    { ox: right, k: 1, lx: REACH - BOX_W / 2 },
    [...half(0, 1), ...half(1, 0)],
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The scene

/** A robot at one moment: where it is, how it stands, and how far round it has swivelled. */
interface Figure {
  x: number;
  /** Horizontal scale: the way it faces, narrowed as it swivels. */
  k: number;
  /** How far the head has come round to face the viewer, 0 to 1. */
  front: number;
  glow: number;
  pose: Pose;
  /** Where each foot is, relative to the hips, and how high it is lifted. */
  near: { x: number; lift: number };
  far: { x: number; lift: number };
  /** Empty-handed arms swing as it walks. */
  swing: number;
}

interface Look {
  shell: Rgb;
  steel: Rgb;
  eye: Rgb;
}

export class RobotScene {
  private ctx: CanvasRenderingContext2D;
  private palette: Palette;
  private scale = 4;
  private W = 0;
  private H = 0;
  private gy = 0;
  private scene: Scene | null = null;
  private time = 0;
  /** A moment to hold the routine at, from `?t=`. */
  private frozen: number | null = null;

  // The pen: where local (0, 0) lands on the canvas, and the horizontal scale, which is negative when facing left.
  private ox = 0;
  private k = 1;

  private raf = 0;
  private last = 0;
  private acc = 0;
  private visible = true;
  private disposed = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private resizeObserver = new ResizeObserver(() => this.resize());
  private intersectionObserver = new IntersectionObserver(([entry]) => {
    this.visible = entry.isIntersecting;
    this.schedule();
  });
  private themeObserver = new MutationObserver(() => {
    this.palette = this.makePalette();
    if (this.still) this.render();
  });

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.palette = this.makePalette();
    const t = parseFloat(new URLSearchParams(location.search).get('t') ?? '');
    if (t >= 0) this.frozen = t;
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.intersectionObserver.observe(canvas);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    this.reducedMotion.addEventListener('change', this.schedule);
    document.addEventListener('visibilitychange', this.schedule);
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
  }

  /** Nothing moves: the visitor asked for reduced motion, or a moment is being previewed. */
  private get still() {
    return this.frozen !== null || this.reducedMotion.matches;
  }

  private get dark() {
    return document.documentElement.classList.contains('dark');
  }

  /** The city's colours at noon, or after dark with its lights on. */
  private makePalette() {
    const t = this.dark ? TIMES.dusk : TIMES.day;
    return derive(makeEnv(t.alt, t.ha, 'clear'));
  }

  /** The first robot is pale with a cyan face; the second a darker blue-grey with an amber one. */
  private look(i: number): Look {
    const p = this.palette;
    return i === 0
      ? { shell: p.metals[1], steel: p.metals[0], eye: p.eye }
      : { shell: p.metals[0], steel: p.metals[2], eye: mix(p.signs[2], WHITE, 0.15) };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Lifecycle

  private resize() {
    const host = this.canvas.parentElement ?? this.canvas;
    const rect = host.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    this.scale = artScale();
    const W = Math.ceil(rect.width / this.scale);
    const H = Math.ceil(rect.height / this.scale);
    if (W === this.W && H === this.H) return;
    this.W = W;
    this.H = H;
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.style.width = `${W * this.scale}px`;
    this.canvas.style.height = `${H * this.scale}px`;
    // The feet stand on the bottom edge, with the shadow in the last two rows.
    this.gy = H - 2;
    this.scene = W >= DUO_WIDTH ? duo(W) : solo(W);
    this.time = this.frozen ?? 0;
    if (this.still) this.render();
  }

  private schedule = () => {
    cancelAnimationFrame(this.raf);
    if (this.disposed || !this.visible || document.hidden) return;
    if (this.still) {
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
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      this.time += STEP;
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.render();
    this.raf = requestAnimationFrame(this.frame);
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Posing

  /** Where the hips and each foot are, `t` seconds into a walk of `by` pixels, as distance from its start. */
  private stride(t: number, by: number) {
    const steps = walkSteps(by);
    const land = (i: number) => (i <= 0 ? 0 : Math.min(by, i * STRIDE));
    const i = Math.min(steps, Math.floor(t / STEP_TIME) + 1);
    const u = clamp(t / STEP_TIME - (i - 1), 0, 1);
    // Between steps the hips are midway between the feet.
    const hips = lerp((land(i - 1) + land(i - 2)) / 2, (land(i) + land(i - 1)) / 2, u);
    const swing = {
      x: Math.round(lerp(land(i - 2), land(i), ease(u))) - Math.round(hips),
      lift: land(i) > land(i - 2) ? Math.round(3 * Math.sin(u * Math.PI)) : 0,
    };
    const stance = { x: land(i - 1) - Math.round(hips), lift: 0 };
    const nearSwings = i % 2 === 1;
    return { hips: Math.round(hips), u, nearSwings, near: nearSwings ? swing : stance, far: nearSwings ? stance : swing };
  }

  private figure(track: Track, t: number, index: number): Figure {
    const { act, face } = track;
    const fig: Figure = {
      x: track.x,
      k: face,
      front: 0,
      glow: 0,
      pose: track.pose,
      near: { x: 0, lift: 0 },
      far: { x: 0, lift: 0 },
      swing: 0,
    };
    if (!act) {
      // Standing about, it breathes.
      if (track.pose === STAND) {
        const b = 0.5 - 0.5 * Math.cos(this.time * TAU * 0.8 + index * 2);
        fig.pose = { ...STAND, hy: STAND.hy - b };
      }
    } else if (act.kind === 'move') {
      const u = clamp(t / act.time, 0, 1);
      fig.pose = blend(track.pose, act.to, ease(u));
      if (act.glow) fig.glow = Math.sin(u * Math.PI);
    } else if (act.kind === 'turn') {
      // Swivel on the spot: narrow to a sliver, then open out facing the other way.
      const u = clamp(t / TURN_TIME, 0, 1);
      const c = Math.cos(u * Math.PI);
      fig.k = face * Math.sign(c || 1) * Math.max(0.3, Math.abs(c));
      fig.front = Math.sin(u * Math.PI);
    } else {
      const dur = actTime(act);
      const tt = Math.min(t, dur);
      const s = this.stride(tt, act.by);
      // The body dips as the feet pass, easing in over the first step and out over the last.
      const settle = clamp(Math.min(tt, dur - tt) / STEP_TIME, 0, 1);
      const dip = (1 - Math.sin(s.u * Math.PI)) * settle;
      fig.pose = { ...track.pose, hy: track.pose.hy - dip };
      fig.x += face * s.hips;
      fig.near = s.near;
      fig.far = s.far;
      if (track.pose.handX < 6) fig.swing = 3 * Math.sin(s.u * Math.PI) * settle * (s.nearSwings ? -1 : 1);
    }
    return fig;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Drawing

  private px(x: number, y: number, c: Rgb, alpha = 1) {
    this.ctx.fillStyle = style(c, alpha);
    this.ctx.fillRect(Math.round(this.ox + this.k * (x + 0.5) - 0.5), this.gy - 1 - y, 1, 1);
  }

  private rect(x: number, y: number, w: number, h: number, c: Rgb) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }

  /** A rectangle `width` across, laid along the bone from `a` to `b`. Odd widths sit on half pixels to stay crisp. */
  private part(a: Point, b: Point, width: number, paint: Paint, cap = 0.5) {
    const snap = (n: number) => (width % 2 ? Math.floor(n) + 0.5 : Math.round(n));
    const ax = snap(a[0]);
    const ay = snap(a[1]);
    const dx = snap(b[0]) - ax;
    const dy = snap(b[1]) - ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const r = width / 2 + cap + 1;
    for (let y = Math.floor(Math.min(ay, ay + dy) - r); y <= Math.ceil(Math.max(ay, ay + dy) + r); y++) {
      for (let x = Math.floor(Math.min(ax, ax + dx) - r); x <= Math.ceil(Math.max(ax, ax + dx) + r); x++) {
        const qx = x + 0.5 - ax;
        const qy = y + 0.5 - ay;
        const u = qx * ux + qy * uy;
        const v = qy * ux - qx * uy;
        if (u < -cap || u > len + cap || Math.abs(v) >= width / 2) continue;
        const c = paint(u, v, len);
        if (c) this.px(x, y, c);
      }
    }
  }

  private disc(at: Point, r: number, paint: (d: number, dx: number, dy: number) => Rgb | null) {
    const cx = Math.round(at[0]);
    const cy = Math.round(at[1]);
    for (let y = -Math.ceil(r); y < Math.ceil(r); y++) {
      for (let x = -Math.ceil(r); x < Math.ceil(r); x++) {
        const d = Math.hypot(x + 0.5, y + 0.5);
        if (d >= r) continue;
        const c = paint(d, x + 0.5, y + 0.5);
        if (c) this.px(cx + x, cy + y, c);
      }
    }
  }

  private shadow(center: number, half: number, alpha: number) {
    const k = this.dark ? 3 : 1;
    this.ctx.fillStyle = style(BLACK, alpha * k);
    this.ctx.fillRect(Math.round(center - half), this.gy, Math.round(half * 2), 1);
    this.ctx.fillRect(Math.round(center - half) + 2, this.gy + 1, Math.round(half * 2) - 4, 1);
  }

  private drawBox(x: number, y: number) {
    const c = this.palette.parcel;
    const tape = mix(c, WHITE, 0.4);
    this.rect(x, y, BOX_W, BOX_H, c);
    this.rect(x, y + BOX_H - 1, BOX_W, 1, mix(c, WHITE, 0.2));
    this.rect(x, y, BOX_W, 1, shade(c, 0.72));
    this.rect(x, y + 1, 1, BOX_H - 2, shade(c, 0.84));
    this.rect(x + 6, y + 1, 2, BOX_H - 1, tape);
    this.rect(x + 10, y + 2, 3, 2, mix(c, WHITE, 0.75));
    this.px(x + 2, y + 6, shade(c, 0.6));
    this.px(x + 3, y + 7, shade(c, 0.6));
    this.px(x + 2, y + 7, shade(c, 0.6));
  }

  private hand(fig: Figure): Point {
    return [Math.round(fig.pose.handX), Math.round(fig.pose.handY)];
  }

  private render() {
    const { ctx, W, H, scene } = this;
    if (W === 0 || !scene) return;
    ctx.clearRect(0, 0, W, H);

    // Where everyone is at this moment of the routine.
    const t = ((this.time % scene.cycle) + scene.cycle) % scene.cycle;
    let beat = scene.beats[0];
    for (const b of scene.beats) if (b.at <= t) beat = b;
    const figs = beat.tracks.map((track, i) => this.figure(track, t - beat.at, i));
    const box = beat.box;

    // Shadows on the ground, under the robots and the box.
    for (const f of figs) this.shadow(f.x + f.k * 1.5, 9, 0.1);
    if ('holder' in box) {
      const f = figs[box.holder];
      this.shadow(f.x + f.k * (Math.round(f.pose.boxX) + 0.5), 5, 0.05);
    } else {
      this.shadow(box.ox + box.k * (box.lx + BOX_W / 2), BOX_W / 2, 0.1);
    }

    // Bodies, then the box, then the arms in front of it, so whoever holds it has their hand over it.
    figs.forEach((f, i) => this.drawRobot(f, this.look(i), 'body'));
    if ('holder' in box) {
      const f = figs[box.holder];
      this.ox = f.x;
      this.k = f.k;
      this.drawBox(Math.round(f.pose.boxX) - BOX_W / 2, this.hand(f)[1] - 6);
    } else {
      this.ox = box.ox;
      this.k = box.k;
      this.drawBox(box.lx, 0);
    }
    figs.forEach((f, i) => this.drawRobot(f, this.look(i), 'arm'));
  }

  private drawRobot(fig: Figure, look: Look, layer: 'body' | 'arm') {
    const { pose, front } = fig;
    this.ox = fig.x;
    this.k = fig.k;

    // Skeleton.
    const hip: Point = [pose.hx, pose.hy];
    const up: Point = [Math.sin(pose.lean), Math.cos(pose.lean)];
    const along = (d: number): Point => [hip[0] + up[0] * d, hip[1] + up[1] * d];
    const shoulder = along(SHOULDER);
    // The head stays more upright than the torso.
    const headLean = pose.lean * 0.55;
    const neck = along(SHOULDER + 2);
    const head: Point = [neck[0] + Math.sin(headLean) * 6, neck[1] + Math.cos(headLean) * 6];
    const hand = this.hand(fig);
    const nearHand: Point = [Math.round(hand[0] + fig.swing), hand[1]];
    const farHand: Point = [Math.round(hand[0] + 2 - fig.swing), hand[1]];
    const nearAnkle: Point = [fig.near.x, ANKLE + fig.near.lift];
    const farAnkle: Point = [fig.far.x + 2, ANKLE + fig.far.lift];

    // Colours: shells over steel, with dark joints.
    const p = this.palette;
    const dim = (c: Rgb) => shade(c, 0.7);
    const { shell, steel } = look;
    const dark = p.metalDark;
    const hub = p.metals[2];
    const eye = mix(look.eye, WHITE, fig.glow * 0.6);
    const plate = (c: Rgb, w: number): Paint => {
      const hi = mix(c, WHITE, 0.4);
      const lo = shade(c, 0.74);
      return (_, v) => (v >= w / 2 - 1 ? hi : v < 1 - w / 2 ? lo : c);
    };
    const motor = (r: number, back: boolean) => (at: Point) =>
      this.disc(at, r, (d) => {
        const c = d < 1 ? mix(hub, WHITE, 0.45) : d < r - 1.1 ? hub : dark;
        return back ? dim(c) : c;
      });

    const leg = (ankle: Point, back: boolean) => {
      const tint = back ? dim : (c: Rgb) => c;
      const knee = joint(hip, ankle, THIGH, SHIN, 1);
      this.part(hip, knee, 5, plate(tint(shell), 5));
      this.part(knee, ankle, 4, plate(tint(steel), 4));
      motor(2.6, back)(knee);
      // The foot stays flat on the ground.
      const fx = Math.round(ankle[0]);
      const fy = Math.round(ankle[1]) - ANKLE;
      this.rect(fx - 3, fy, 9, 1, tint(dark));
      this.rect(fx - 3, fy + 1, 8, 1, tint(steel));
      this.rect(fx - 2, fy + 2, 5, 1, tint(steel));
      this.px(fx + 4, fy + 1, tint(mix(steel, WHITE, 0.4)));
      motor(2, back)([fx, fy + ANKLE]);
    };
    const arm = (to: Point, back: boolean) => {
      const tint = back ? dim : (c: Rgb) => c;
      const elbow = joint(shoulder, to, UPPER_ARM, FOREARM, -1);
      this.part(shoulder, elbow, 4, plate(tint(shell), 4));
      this.part(elbow, to, 3, plate(tint(steel), 3));
      motor(2, back)(elbow);
      // A three-fingered gripper.
      const hx = Math.round(to[0]);
      const hy = Math.round(to[1]);
      this.rect(hx - 1, hy - 2, 3, 4, tint(dark));
      this.px(hx, hy, tint(hub));
    };

    if (layer === 'arm') {
      arm(nearHand, false);
      motor(2.6, false)(shoulder);
      return;
    }

    arm(farHand, true);
    leg(farAnkle, true);

    // Torso: a chest shell with a battery on its back, a narrow waist and a pelvis.
    this.part(along(SHOULDER + 2), along(-3), 10, (a, v, len) => {
      if (a < 1 && Math.abs(v) > 4) return null;
      if (a < 12) {
        if (a >= 3 && a < 6 && v >= 1 && v < 4) return a >= 4 && a < 5 && v >= 2 && v < 3 ? eye : dark;
        if (v < -2 && a >= 2 && a < 10) return v < -4 ? shade(steel, 0.74) : steel;
        if (v >= 4 || a < 1) return mix(shell, WHITE, 0.4);
        return v < -4 || a >= 11 ? shade(shell, 0.74) : shell;
      }
      if (a < 15) return Math.abs(v) < 3 ? dark : null;
      if (Math.abs(v) >= 4 || (a > len - 1 && Math.abs(v) > 3)) return null;
      return v < -3 ? shade(steel, 0.74) : v >= 3 ? mix(steel, WHITE, 0.4) : steel;
    });
    // Head: a round shell whose face plate, ringed with light, points the way the robot is going. In profile the
    // ring is a sliver at the front; mid-swivel the head comes round to face the viewer and the ring opens out.
    this.part(neck, head, 4, () => dark, 0);
    const k = this.k;
    this.ox = Math.round(fig.x + k * head[0]);
    this.k = Math.sign(k);
    const faceX = 2.2 * (1 - front);
    const faceR = lerp(1.7, 3.4, front);
    this.disc([0, head[1]], 4.4, (d, dx, dy) => {
      const fx = dx - faceX;
      if (Math.hypot(fx / faceR, dy / 3.4) < 1) {
        return Math.hypot(fx / Math.max(0.5, faceR - 1.2), dy / 2.2) < 1 ? dark : eye;
      }
      if (d >= 3.4 || front < 0.5) {
        return dx + dy > 3 ? mix(shell, WHITE, 0.4) : dx + dy < -3 ? shade(shell, 0.74) : shell;
      }
      return shell;
    });
    this.ox = fig.x;
    this.k = k;

    leg(nearAnkle, false);
    motor(3, false)(hip);
  }
}
