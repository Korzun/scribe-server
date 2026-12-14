import type { PixelNoise } from '@korzun/design/component';

/**
 * The plate's modes, as (n, m) pairs, in the order the field moves through
 * them. Each is one resonance of a square plate; neighbours differ enough that
 * the figure visibly reforms, and none is so fine that its lines crowd.
 */
const MODES: readonly (readonly [number, number])[] = [
  [3, 7],
  [5, 9],
  [2, 9],
  [4, 9],
  [3, 8],
  [5, 8],
  [1, 8],
  [6, 9],
];

/** The plate's side in pattern units (≈ 460px each), centred on the box. */
const PLATE = 2.6;

/** Field time to morph from one mode into the next (≈ 14s). */
const MODE_TIME = 0.5;

/** Field time per second at `speed` 1, as `PixelBackground` documents it. */
const FIELD_TIME_PER_SECOND = 0.035;

/** Wall-clock milliseconds one morph takes, to turn a start time into a place in the cycle. */
const MS_PER_MODE = (MODE_TIME / FIELD_TIME_PER_SECOND) * 1000;

/** How far from a nodal line, in plate amplitude, the sand still gathers. */
const LINE_WIDTH = 0.22;

const chladni = ([n, m]: readonly [number, number], px: number, py: number) =>
  Math.cos(n * px) * Math.cos(m * py) - Math.cos(m * px) * Math.cos(n * py);

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/**
 * Cymatics: the figures sand draws on a plate played at one of its resonant
 * frequencies (Chladni figures). The plate shakes everywhere except along its
 * nodal lines, so the sand gathers there; those lines are the bright cells,
 * fading out within `LINE_WIDTH` of them. The field is always morphing from one
 * mode into the next, as if the tone were sliding through pitches; it eases
 * through each mode, so every figure is briefly clear on the way.
 *
 * `startedAt` (epoch milliseconds, `Date.now()` when the field mounts) picks
 * where in the cycle it opens, as if the plate had been playing all along: each
 * visit starts on a different figure, or partway between two.
 */
export const createCymatics = (startedAt: number): PixelNoise => {
  const start = (startedAt / MS_PER_MODE) % MODES.length;
  return (x, y, time) => {
    const phase = start + time / MODE_TIME;
    const index = Math.floor(phase);
    const progress = phase - index;
    const from = MODES[index % MODES.length]!;
    const to = MODES[(index + 1) % MODES.length]!;
    const blend = smoothstep(progress);

    const px = (x / PLATE + 0.5) * Math.PI;
    const py = (y / PLATE + 0.5) * Math.PI;
    const amplitude = (1 - blend) * chladni(from, px, py) + blend * chladni(to, px, py);

    const sand = 1 - Math.min(1, Math.abs(amplitude) / LINE_WIDTH);
    return sand * 2 - 1;
  };
};
