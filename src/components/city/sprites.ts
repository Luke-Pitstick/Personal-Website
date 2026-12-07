/**
 * Sprites are drawn on the same character grid as the city. Each row is a pair of strings of equal length:
 * a material per cell and a glyph per cell. A lowercase material is a filled tile in that colour with the glyph
 * etched on it; an uppercase one is the glyph alone, drawn in that colour over whatever is behind. A space is empty.
 *
 *   h hair   k skin (glyph in hair colour)   s shirt   p pants   m metal   n dark metal   e eye (glowing glyph)
 *   b beacon   c car body   g glass   l headlight   t taillight   x parcel   w wheel
 *
 * Every sprite faces right; facing left mirrors it.
 */
export type SpriteRow = [materials: string, glyphs: string];
export type Frame = SpriteRow[];

export type WalkerKind = 'person' | 'kid' | 'biped' | 'roller' | 'dog';
export type Kind = WalkerKind | 'drone' | 'car' | 'robotaxi';

export interface SpriteSet {
  frames: Frame[];
  /** The frame held while standing still. */
  stand: number;
  /** Pixels travelled per animation frame, as a share of a cell's width. */
  stride: number;
}

export const SPRITES: Record<Kind, SpriteSet> = {
  person: {
    frames: [
      [
        [' hhh ', ' ~~~ '],
        [' kkk ', "   ' "],
        ['SsssS', '/ # \\'],
        [' sss ', '  #  '],
        [' ppp ', '  =  '],
        [' P P ', ' / \\ '],
        ['P   P', '/   \\'],
      ],
      [
        [' hhh ', ' ~~~ '],
        [' kkk ', "   ' "],
        ['SsssS', '| # |'],
        [' sss ', '  #  '],
        [' ppp ', '  =  '],
        [' P P ', ' | | '],
        [' P P ', ' | | '],
      ],
    ],
    stand: 1,
    stride: 0.8,
  },
  kid: {
    frames: [
      [
        [' hhh ', ' ~~~ '],
        [' kkk ', "   ' "],
        ['SsssS', '/ # \\'],
        [' ppp ', '  =  '],
        [' P P ', ' / \\ '],
      ],
      [
        [' hhh ', ' ~~~ '],
        [' kkk ', "   ' "],
        ['SsssS', '| # |'],
        [' ppp ', '  =  '],
        [' P P ', ' | | '],
      ],
    ],
    stand: 1,
    stride: 0.6,
  },
  biped: {
    frames: [
      [
        ['  B  ', '  *  '],
        ['  N  ', '  |  '],
        [' mme ', ' [=o '],
        ['NmmmN', '-[#]-'],
        [' mmm ', ' =#= '],
        ['  n  ', '  =  '],
        [' N N ', ' | | '],
        [' n n ', ' = = '],
      ],
      [
        ['  B  ', '  *  '],
        ['  N  ', '  |  '],
        [' mme ', ' [=o '],
        ['NmmmN', '/[#]\\'],
        [' mmm ', ' =#= '],
        ['  n  ', '  =  '],
        [' N N ', ' / \\ '],
        ['n   n', '=   ='],
      ],
    ],
    stand: 0,
    stride: 0.7,
  },
  roller: {
    frames: ['-', '\\', '|', '/'].map((spoke) => [
      ['  m  ', '  ^  '],
      [' mme ', ' (-o '],
      ['NmmmN', '-[#]-'],
      [' mmm ', ' [=] '],
      ['  n  ', '  |  '],
      [' nwn ', ` (${spoke}) `],
    ]),
    stand: 0,
    stride: 0.45,
  },
  dog: {
    frames: [
      [
        ['    N ', '    ^ '],
        ['   mme', '   [=o'],
        ['Nmmmm ', '~[==] '],
        [' N  N ', ' /  / '],
      ],
      [
        ['    N ', '    ^ '],
        ['   mme', '   [=o'],
        ['Nmmmm ', '~[==] '],
        [' N  N ', ' |  | '],
      ],
    ],
    stand: 1,
    stride: 0.45,
  },
  drone: {
    frames: [
      [
        ['NNNnNNN', '--=+=--'],
        ['  mem  ', '  [o]  '],
      ],
      [
        ['NNNnNNN', '~~=+=~~'],
        ['  mem  ', '  [o]  '],
      ],
    ],
    stand: 0,
    stride: 0.25,
  },
  car: {
    frames: ['o', '0'].map((wheel) => [
      ['   gggg    ', '   /--\\    '],
      ['tcccccccccl', ']========->'],
      ['  W     W  ', `  ${wheel}     ${wheel}  `],
    ]),
    stand: 0,
    stride: 0.6,
  },
  robotaxi: {
    frames: ['o', '0'].map((wheel) => [
      ['   ggBg    ', '   /-^\\    '],
      ['tcccccccccl', ']========->'],
      ['  W     W  ', `  ${wheel}     ${wheel}  `],
    ]),
    stand: 0,
    stride: 0.6,
  },
};

/** A parcel slung under a delivery drone. */
export const PARCEL: SpriteRow = ['   x   ', '   #   '];

const MIRROR: Record<string, string> = { '/': '\\', '\\': '/', '(': ')', ')': '(', '[': ']', ']': '[', '<': '>', '>': '<' };

/** Facing left: each row read backwards, with slanted glyphs flipped. */
export function mirror(frame: Frame): Frame {
  return frame.map(([m, g]) => [
    [...m].reverse().join(''),
    [...g]
      .reverse()
      .map((ch) => MIRROR[ch] ?? ch)
      .join(''),
  ]);
}

export const width = (frame: Frame) => frame[0][0].length;
