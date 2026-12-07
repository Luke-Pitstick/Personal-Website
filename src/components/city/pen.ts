import type { Rgb } from './env';

const styles = new Map<number, string>();

/** A cached CSS colour string for an RGB triple and alpha. */
export function style(c: Rgb, alpha = 1) {
  const a = Math.round(clamp(alpha, 0, 1) * 100);
  const key = ((c[0] << 16) | (c[1] << 8) | c[2]) * 101 + a;
  let s = styles.get(key);
  if (!s) {
    s = a === 100 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a / 100})`;
    styles.set(key, s);
  }
  return s;
}

export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * Draws a sprite in its own pixel space: (0, 0) is the sprite's top-left, and every sprite is drawn facing right.
 * Facing left mirrors it about its own width.
 */
export class Pen {
  ctx!: CanvasRenderingContext2D;
  ox = 0;
  oy = 0;
  w = 0;
  face: 1 | -1 = 1;
  alpha = 1;

  at(ctx: CanvasRenderingContext2D, ox: number, oy: number, w: number, face: 1 | -1, alpha = 1) {
    this.ctx = ctx;
    this.ox = Math.round(ox);
    this.oy = Math.round(oy);
    this.w = w;
    this.face = face;
    this.alpha = alpha;
    return this;
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb, alpha = 1) {
    if (w <= 0 || h <= 0) return;
    const sx = this.face > 0 ? x : this.w - x - w;
    this.ctx.fillStyle = style(c, alpha * this.alpha);
    this.ctx.fillRect(this.ox + sx, this.oy + y, w, h);
  }

  dot(x: number, y: number, c: Rgb, alpha = 1) {
    this.rect(x, y, 1, 1, c, alpha);
  }

  /** A limb from one point to another, `thick` pixels wide. */
  line(x0: number, y0: number, x1: number, y1: number, c: Rgb, thick = 1) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps);
      const y = Math.round(y0 + ((y1 - y0) * i) / steps);
      this.rect(x, y, thick, 1, c);
    }
  }
}

/** A 3×5 pixel font for speech bubbles and signs. */
const FONT: Record<string, string> = {
  a: '010101111101101',
  b: '110101110101110',
  c: '111100100100111',
  d: '110101101101110',
  e: '111100110100111',
  f: '111100110100100',
  g: '111100101101111',
  h: '101101111101101',
  i: '111010010010111',
  k: '101101110101101',
  l: '100100100100111',
  m: '101111111101101',
  n: '111101101101101',
  o: '111101101101111',
  p: '110101110100100',
  q: '111101101111001',
  r: '110101110101101',
  s: '111100111001111',
  t: '111010010010010',
  u: '101101101101111',
  w: '101101111111101',
  x: '101101010101101',
  y: '101101010010010',
  z: '111001010100111',
  '0': '111101101101111',
  '1': '010110010010111',
  '3': '111001011001111',
  '!': '010010010000010',
  '?': '111001011000010',
  '.': '000000000000010',
  ':': '000010000010000',
  ')': '010001001001010',
  '<': '001010100010001',
  '/': '001001010100100',
  ' ': '000000000000000',
};

export function textWidth(text: string) {
  return text.length * 4 - 1;
}

export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, c: Rgb, alpha = 1) {
  ctx.fillStyle = style(c, alpha);
  for (let k = 0; k < text.length; k++) {
    const bits = FONT[text[k].toLowerCase()] ?? FONT[' '];
    for (let b = 0; b < 15; b++) {
      if (bits[b] === '1') ctx.fillRect(x + k * 4 + (b % 3), y + Math.floor(b / 3), 1, 1);
    }
  }
}
