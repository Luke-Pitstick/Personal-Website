import type { Rgb } from './env';
import { mix, shade, type Palette } from './palette';
import type { Pen } from './pen';

/**
 * Pixel-art people, robots and vehicles. Each is drawn procedurally so limbs, wheels and rotors move smoothly
 * through a cycle instead of flipping between a couple of fixed frames. Everything is drawn facing right.
 */

export type WalkerKind = 'person' | 'kid' | 'biped' | 'roller' | 'dog' | 'courier';
export type VehicleKind = 'car' | 'robotaxi' | 'bus';
export type Kind = WalkerKind | VehicleKind | 'drone';

export interface Look {
  skin: Rgb;
  hair: Rgb;
  shirt: Rgb;
  pants: Rgb;
  metal: Rgb;
  paint: Rgb;
  body: Rgb;
  extra: Rgb;
  hairStyle: number;
  backpack: boolean;
  parcel: boolean;
}

export interface Pose {
  /** Walk cycle, 0 to 1. */
  t: number;
  moving: boolean;
  time: number;
  phase: number;
  /** Wheel turn, in radians. */
  spin: number;
  /** It's raining: people put their umbrellas up. */
  rain: boolean;
}

/** Sprite size in pixels, and how many pixels of travel make one full walk cycle. */
export const SIZE: Record<Kind, { w: number; h: number; cycle: number }> = {
  person: { w: 9, h: 17, cycle: 14 },
  kid: { w: 9, h: 13, cycle: 10 },
  biped: { w: 10, h: 19, cycle: 12 },
  roller: { w: 9, h: 14, cycle: 16 },
  dog: { w: 12, h: 9, cycle: 8 },
  courier: { w: 11, h: 11, cycle: 10 },
  drone: { w: 15, h: 11, cycle: 1 },
  car: { w: 28, h: 12, cycle: 1 },
  robotaxi: { w: 28, h: 12, cycle: 1 },
  bus: { w: 46, h: 16, cycle: 1 },
};

const TAU = Math.PI * 2;
const WHITE: Rgb = [255, 255, 255];

export function drawSprite(pen: Pen, kind: Kind, look: Look, pose: Pose, p: Palette) {
  switch (kind) {
    case 'person':
      return human(pen, look, pose, p, false);
    case 'kid':
      return human(pen, look, pose, p, true);
    case 'biped':
      return biped(pen, look, pose, p);
    case 'roller':
      return roller(pen, look, pose, p);
    case 'dog':
      return dog(pen, look, pose, p);
    case 'courier':
      return courier(pen, look, pose, p);
    case 'drone':
      return drone(pen, look, pose, p);
    case 'car':
    case 'robotaxi':
      return car(pen, look, pose, p, kind === 'robotaxi');
    case 'bus':
      return bus(pen, look, pose, p);
  }
}

function human(pen: Pen, l: Look, pose: Pose, p: Palette, kid: boolean) {
  const s = pose.moving ? Math.sin(pose.t * TAU) : 0;
  // The body rises a pixel as the legs pass each other.
  const bob = pose.moving && Math.abs(s) < 0.45 ? -1 : 0;
  const torsoH = kid ? 3 : 5;
  const hipY = 5 + torsoH + bob;
  const footY = kid ? 11 : 15;
  const stride = kid ? 1.8 : 2.4;
  const shirtShade = shade(l.shirt, 0.72);
  const pantsShade = shade(l.pants, 0.7);
  const skinShade = shade(l.skin, 0.82);

  const backFoot = 4 - Math.round(stride * s);
  const frontFoot = 4 + Math.round(stride * s);
  const hand = (k: number) => 4 + Math.round(2 * k * s);

  // Back limbs first, in shadow.
  pen.line(4, 6 + bob, hand(1), 4 + torsoH + bob, shirtShade);
  pen.dot(hand(1), 5 + torsoH + bob, skinShade);
  pen.line(4, hipY + 1, backFoot, footY, pantsShade, 2);
  pen.rect(backFoot, footY + 1, 3, 1, shade(p.shoes, 0.8));

  if (l.backpack) {
    pen.rect(1, 5 + bob, 2, torsoH, l.extra);
    pen.dot(1, 5 + bob, mix(l.extra, WHITE, 0.25));
  }
  pen.rect(3, 5 + bob, 4, torsoH, l.shirt);
  pen.rect(3, 5 + bob, 1, torsoH, shirtShade);
  pen.rect(3, hipY, 4, 1, l.pants);

  pen.line(5, hipY + 1, frontFoot + 1, footY, l.pants, 2);
  pen.rect(frontFoot + 1, footY + 1, 3, 1, p.shoes);

  // Standing still, some people check their phone.
  if (!pose.moving && l.hairStyle % 3 === 0) {
    pen.line(5, 6, 6, 8, l.shirt);
    pen.dot(7, 7, l.skin);
    pen.dot(8, 6, p.eye, 0.9);
  } else {
    pen.line(5, 6 + bob, hand(-1) + 1, 4 + torsoH + bob, l.shirt);
    pen.dot(hand(-1) + 1, 5 + torsoH + bob, l.skin);
  }

  if (pose.rain && l.hairStyle % 4 !== 3) {
    // An umbrella, held up in the front hand.
    pen.rect(6, -4 + bob, 1, 10, p.metalDark);
    pen.rect(1, -5 + bob, 11, 1, shade(l.extra, 0.8));
    pen.rect(2, -6 + bob, 9, 1, l.extra);
    pen.rect(4, -7 + bob, 5, 1, l.extra);
  }

  // Head.
  pen.rect(3, 1 + bob, 4, 4, l.skin);
  pen.dot(3, 4 + bob, skinShade);
  pen.dot(6, 2 + bob, p.eyeDark);
  pen.dot(7, 3 + bob, l.skin);
  switch (l.hairStyle % 5) {
    case 0: // short
      pen.rect(3, bob, 4, 1, l.hair);
      pen.rect(3, 1 + bob, 2, 1, l.hair);
      pen.dot(3, 2 + bob, l.hair);
      break;
    case 1: // long
      pen.rect(3, bob, 4, 1, l.hair);
      pen.rect(2, 1 + bob, 3, 1, l.hair);
      pen.rect(2, 2 + bob, 2, 4, l.hair);
      break;
    case 2: // cap
      pen.rect(3, bob, 4, 1, l.extra);
      pen.rect(3, 1 + bob, 5, 1, l.extra);
      pen.dot(8, 1 + bob, shade(l.extra, 0.75));
      pen.dot(3, 2 + bob, l.hair);
      break;
    case 3: // curly
      pen.rect(2, bob, 5, 1, l.hair);
      pen.rect(2, 1 + bob, 3, 2, l.hair);
      pen.dot(6, 1 + bob, l.hair);
      pen.dot(2, 3 + bob, l.hair);
      break;
    default: // bun
      pen.rect(3, bob, 4, 1, l.hair);
      pen.rect(3, 1 + bob, 1, 2, l.hair);
      pen.rect(1, 1 + bob, 2, 2, l.hair);
  }
}

function biped(pen: Pen, l: Look, pose: Pose, p: Palette) {
  const s = pose.moving ? Math.sin(pose.t * TAU) : 0;
  const m = l.metal;
  const hi = mix(m, WHITE, 0.35);
  const lo = shade(m, 0.7);
  const dark = p.metalDark;
  const blink = Math.sin(pose.time * 3 + pose.phase) > 0.5;
  const lift = (k: number) => (s * k > 0.2 ? 1 : 0);

  // Antenna with a blinking light.
  pen.rect(4, 1, 1, 2, dark);
  pen.dot(4, 0, blink ? p.beacon : shade(p.beacon, 0.5));
  // Head, with a visor whose light sweeps side to side.
  pen.rect(2, 3, 6, 5, m);
  pen.rect(2, 3, 6, 1, hi);
  pen.rect(2, 7, 6, 1, lo);
  pen.dot(2, 5, dark);
  pen.rect(5, 5, 3, 1, shade(p.eye, 0.45));
  pen.dot(5 + Math.round(1 + Math.sin(pose.time * 2.4 + pose.phase)), 5, p.eye);
  pen.rect(4, 8, 2, 1, dark);
  // Body with a chest light, arms swinging.
  pen.rect(1, 10 - lift(1), 1, 4, dark);
  pen.rect(2, 9, 6, 5, m);
  pen.rect(2, 9, 1, 5, lo);
  pen.rect(2, 9, 6, 1, hi);
  pen.rect(4, 10, 2, 2, dark);
  pen.dot(5, 10, blink ? p.eye : p.beacon);
  pen.rect(8, 10 - lift(-1), 1, 4, dark);
  pen.rect(3, 14, 4, 1, dark);
  // Stiff legs: each lifts a pixel in turn.
  pen.rect(3, 15, 2, 3 - lift(1), lo);
  pen.rect(2, 18 - lift(1), 3, 1, dark);
  pen.rect(5, 15, 2, 3 - lift(-1), m);
  pen.rect(5, 18 - lift(-1), 3, 1, dark);
}

function roller(pen: Pen, l: Look, pose: Pose, p: Palette) {
  const m = l.metal;
  const hi = mix(m, WHITE, 0.35);
  const lo = shade(m, 0.72);
  const blink = Math.sin(pose.time * 0.9 + pose.phase) > 0.96;
  // Dome.
  pen.rect(3, 0, 3, 1, m);
  pen.rect(2, 1, 5, 1, m);
  pen.rect(1, 2, 7, 3, m);
  pen.dot(3, 1, hi);
  pen.rect(2, 2, 2, 1, hi);
  pen.rect(1, 4, 7, 1, lo);
  pen.rect(5, 3, 2, 1, blink ? lo : p.eye);
  // Body with a painted stripe.
  pen.rect(2, 5, 5, 5, m);
  pen.rect(2, 5, 1, 5, lo);
  pen.rect(2, 7, 5, 1, l.paint);
  pen.rect(7, 6, 1, 2, p.metalDark);
  // One big wheel with a turning hub.
  pen.rect(3, 10, 3, 1, p.tire);
  pen.rect(2, 11, 5, 2, p.tire);
  pen.rect(3, 13, 3, 1, p.tire);
  pen.dot(4, 11, p.rim);
  pen.dot(4 + Math.round(Math.cos(pose.spin) * 1.4), 12 + Math.round(Math.sin(pose.spin) * 0.6), p.rim);
}

function dog(pen: Pen, l: Look, pose: Pose, p: Palette) {
  const s = pose.moving ? Math.sin(pose.t * TAU) : 0;
  const m = l.metal;
  const lo = shade(m, 0.72);
  const dark = p.metalDark;
  const wag = Math.sin(pose.time * (pose.moving ? 10 : 16) + pose.phase) > 0 ? 0 : 1;
  pen.dot(0, 1 + wag, dark);
  pen.dot(1, 2, dark);
  pen.rect(2, 3, 7, 3, m);
  pen.rect(2, 3, 7, 1, mix(m, WHITE, 0.3));
  pen.rect(2, 5, 7, 1, lo);
  pen.rect(4, 4, 3, 1, l.paint);
  pen.rect(8, 1, 4, 3, m);
  pen.dot(9, 0, dark);
  pen.dot(10, 2, p.eye);
  pen.dot(11, 3, dark);
  // Four legs, stepping in diagonal pairs.
  const a = pose.moving && s > 0 ? 1 : 0;
  const b = pose.moving && s <= 0 ? 1 : 0;
  pen.rect(3, 6, 1, 3 - a, lo);
  pen.rect(5, 6, 1, 3 - b, dark);
  pen.rect(7, 6, 1, 3 - b, lo);
  pen.rect(9, 6, 1, 3 - a, dark);
}

/** A six-wheeled delivery robot with a flag on a whip. */
function courier(pen: Pen, l: Look, pose: Pose, p: Palette) {
  const m = p.metals[4];
  const lo = shade(m, 0.8);
  const flutter = Math.sin(pose.time * 8 + pose.phase) > 0 ? 3 : 2;
  pen.rect(2, 0, 1, 4, p.metalDark);
  pen.rect(3, 0, flutter, 2, p.beacon);
  pen.rect(1, 4, 9, 5, m);
  pen.rect(1, 5, 9, 1, lo);
  pen.rect(1, 8, 9, 1, lo);
  pen.rect(2, 6, 3, 1, l.paint);
  pen.rect(7, 6, 3, 2, p.eyeDark);
  if (Math.sin(pose.time * 1.3 + pose.phase) < 0.95) {
    pen.dot(8, 6, p.eye);
    pen.dot(9, 6, p.eye);
  }
  const turn = Math.floor(pose.spin * 1.5) % 2;
  for (const x of [1, 4, 7]) {
    pen.rect(x, 9, 3, 2, p.tire);
    pen.dot(x + 1, 9 + turn, p.rim);
  }
}

function drone(pen: Pen, l: Look, pose: Pose, p: Palette) {
  const fast = Math.floor(pose.time * 30 + pose.phase) % 2 === 0;
  const blade = mix(p.metalDark, p.ink, 0.25);
  pen.rect(fast ? 0 : 1, 0, fast ? 6 : 4, 1, blade, 0.75);
  pen.rect(fast ? 9 : 10, 0, fast ? 6 : 4, 1, blade, 0.75);
  pen.dot(2, 1, p.metalDark);
  pen.dot(12, 1, p.metalDark);
  pen.rect(2, 2, 11, 1, p.metalDark);
  pen.rect(5, 2, 5, 3, l.metal);
  pen.rect(5, 2, 5, 1, mix(l.metal, WHITE, 0.35));
  pen.dot(8, 3, p.eye);
  pen.dot(7, 5, Math.sin(pose.time * 5 + pose.phase) > 0 ? p.beacon : p.metalDark);
  if (l.parcel) {
    pen.dot(6, 6, p.metalDark);
    pen.dot(8, 6, p.metalDark);
    pen.rect(5, 7, 5, 4, p.parcel);
    pen.rect(7, 7, 1, 4, shade(p.parcel, 0.75));
  }
}

function wheel(pen: Pen, cx: number, top: number, spin: number, p: Palette) {
  pen.rect(cx - 1, top, 3, 1, p.tire);
  pen.rect(cx - 2, top + 1, 5, 2, p.tire);
  pen.rect(cx - 1, top + 3, 3, 1, p.tire);
  pen.dot(cx, top + 1 + (Math.floor(spin * 2) % 2), p.rim);
}

function car(pen: Pen, l: Look, pose: Pose, p: Palette, robotaxi: boolean) {
  const body = l.body;
  const hi = mix(body, WHITE, 0.3);
  const lo = shade(body, 0.72);
  // Cabin.
  pen.rect(9, 1, 10, 1, body);
  pen.rect(8, 2, 13, 3, body);
  pen.rect(9, 2, 4, 3, p.carGlass);
  pen.rect(14, 2, 6, 3, p.carGlass);
  pen.dot(15, 2, mix(p.carGlass, WHITE, 0.45));
  pen.dot(10, 2, mix(p.carGlass, WHITE, 0.3));
  if (robotaxi) {
    // A spinning sensor on the roof.
    pen.rect(12, 0, 4, 1, p.metalDark);
    pen.dot(12 + (Math.floor(pose.time * 6) % 4), 0, p.eye);
  }
  // Body.
  pen.rect(1, 5, 26, 4, body);
  pen.rect(0, 6, 28, 3, body);
  pen.rect(1, 5, 26, 1, hi);
  pen.rect(0, 8, 28, 1, lo);
  pen.rect(13, 5, 1, 3, lo);
  pen.dot(11, 6, lo);
  pen.dot(16, 6, lo);
  if (robotaxi) pen.rect(2, 7, 24, 1, p.eye, 0.8);
  pen.rect(0, 9, 28, 1, p.metalDark);
  pen.rect(26, 6, 2, 1, p.headlight);
  pen.rect(0, 6, 2, 1, p.taillight);
  wheel(pen, 6, 8, pose.spin, p);
  wheel(pen, 21, 8, pose.spin, p);
}

function bus(pen: Pen, l: Look, pose: Pose, p: Palette) {
  const body = l.body;
  const lo = shade(body, 0.75);
  pen.rect(2, 1, 42, 1, lo);
  pen.rect(1, 2, 44, 12, body);
  pen.rect(1, 2, 44, 1, mix(body, WHITE, 0.3));
  // A row of windows, some with passengers.
  for (let x = 4; x < 36; x += 6) {
    pen.rect(x, 4, 5, 4, p.carGlass);
    const seat = (x * 7 + Math.floor(pose.phase * 10)) % 3;
    if (seat !== 0) {
      pen.rect(x + seat, 6, 2, 2, p.skins[(x + seat) % p.skins.length]);
      pen.rect(x + seat, 5, 2, 1, p.hairs[(x * 3) % p.hairs.length]);
    }
  }
  pen.rect(41, 3, 4, 6, p.carGlass);
  pen.rect(36, 4, 4, 9, shade(p.carGlass, 0.7));
  pen.rect(38, 4, 1, 9, lo);
  pen.rect(37, 2, 7, 1, p.lamp);
  pen.rect(1, 10, 35, 1, l.paint);
  pen.rect(0, 13, 46, 1, p.metalDark);
  pen.rect(44, 10, 2, 1, p.headlight);
  pen.rect(0, 10, 1, 2, p.taillight);
  wheel(pen, 9, 12, pose.spin, p);
  wheel(pen, 36, 12, pose.spin, p);
}
