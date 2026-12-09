/**
 * Scribe's own theme tokens, merged over the design system's through
 * `ThemeProvider extend` (light and dark each): the chip tones for its kinds
 * of tag and for attendees, and the speaker colours, which come from the Mac
 * app (`SpeakerColor`) so a meeting reads the same in both. Components read
 * them from the theme, never as literals.
 */
import { labelTone, type ChipColourway, type ThemeExtension } from '@korzun/design/theme';

import type { TagColor } from './lib/artifacts';

/** How many speaker colours there are; speakers past this reuse them in order. */
export const SPEAKER_COLOR_COUNT = 6;

type ScribeTokens = {
  /** Speaker colours in order of first appearance. */
  speaker: string[];
};

declare module '@korzun/design/theme' {
  interface ChipTones {
    /** A Format tag (standup, 1:1, interview). */
    tagFormat: ChipColourway;
    /** A Topic tag (technical, hiring, roadmap). */
    tagTopic: ChipColourway;
    /** A Context tag, in the colour its owner gave it on the Mac (gray is `neutral`). */
    contextRed: ChipColourway;
    contextOrange: ChipColourway;
    contextBrown: ChipColourway;
    contextGreen: ChipColourway;
    contextTeal: ChipColourway;
    contextBlue: ChipColourway;
    contextPurple: ChipColourway;
    /** A meeting's attendee, as a search filter: a person who was invited. */
    attendee: ChipColourway;
  }
  interface Theme {
    scribe: ScribeTokens;
  }
}

/**
 * A Context's colour at the OKLCH hue of the Mac's own swatch (`TagChips.swift`),
 * so "blue" reads blue in both apps; gray has no hue and takes `neutral`.
 * The library's rule sets lightness and chroma, so brown reads as a dark amber.
 */
export const CONTEXT_HUE: Record<Exclude<TagColor, 'gray'>, number> = {
  red: 25,
  orange: 45,
  brown: 69,
  green: 148,
  teal: 213,
  blue: 260,
  purple: 305,
};

// Format, Topic and attendees sit in the gaps between the Context hues, at
// least 32° from each, so a Format never reads as a Context: 108 between
// brown and green, 180 between green and teal, 345 between purple and red.
const tones = {
  tagFormat: labelTone(108),
  tagTopic: labelTone(180),
  attendee: labelTone(345),
  contextRed: labelTone(CONTEXT_HUE.red),
  contextOrange: labelTone(CONTEXT_HUE.orange),
  contextBrown: labelTone(CONTEXT_HUE.brown),
  contextGreen: labelTone(CONTEXT_HUE.green),
  contextTeal: labelTone(CONTEXT_HUE.teal),
  contextBlue: labelTone(CONTEXT_HUE.blue),
  contextPurple: labelTone(CONTEXT_HUE.purple),
};

const chips = (mode: 'light' | 'dark') =>
  Object.fromEntries(Object.entries(tones).map(([key, tone]) => [key, tone[mode]]));

const light: ScribeTokens = {
  speaker: ['#006DCC', '#A35A19', '#B12AC4', '#007981', '#D12546', '#217D38'],
};

const dark: ScribeTokens = {
  speaker: ['#0F98FF', '#FF9230', '#E159F4', '#00D2E0', '#FF597A', '#30D158'],
};

export const scribeTheme: { light: ThemeExtension; dark: ThemeExtension } = {
  light: { color: { chip: chips('light') }, scribe: light },
  dark: { color: { chip: chips('dark') }, scribe: dark },
};
