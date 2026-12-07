/**
 * Scribe's own theme tokens, merged over the design system's through
 * `ThemeProvider extend` (light and dark each). The two palettes come from
 * the Mac app so a meeting reads the same in both: Context tag dots
 * (`TagChips.swift`) and speaker colours (`SpeakerColor`). Components read
 * them from `theme.scribe`, never as literals.
 */
import { labelTone, type ChipColourway, type ThemeExtension } from '@korzun/design/theme';

import type { TagColor } from './lib/artifacts';

/** How many speaker colours there are; speakers past this reuse them in order. */
export const SPEAKER_COLOR_COUNT = 6;

type ScribeTokens = {
  /** A Context tag's dot, by its colour name. */
  tagColor: Record<TagColor, string>;
  /** Speaker colours in order of first appearance. */
  speaker: string[];
};

declare module '@korzun/design/theme' {
  interface ChipTones {
    /** A meeting's tag: a label tone of Scribe's own, clear of the library's hues. */
    tag: ChipColourway;
  }
  interface Theme {
    scribe: ScribeTokens;
  }
}

// 188: at least 25° from every library tone (author 160, book 215).
const tag = labelTone(188);

const light: ScribeTokens = {
  tagColor: {
    blue: '#0A5BD6',
    green: '#1E7F3A',
    orange: '#B84A00',
    purple: '#7B3FB0',
    red: '#C8232C',
    teal: '#00788A',
    brown: '#7A5A36',
    gray: '#5E5E66',
  },
  speaker: ['#006DCC', '#A35A19', '#B12AC4', '#007981', '#D12546', '#217D38'],
};

const dark: ScribeTokens = {
  tagColor: {
    blue: '#5AA2FF',
    green: '#3DDC6A',
    orange: '#FFA23A',
    purple: '#CB8BFF',
    red: '#FF6B6B',
    teal: '#3DD6E8',
    brown: '#C9A27A',
    gray: '#B4B4BC',
  },
  speaker: ['#0F98FF', '#FF9230', '#E159F4', '#00D2E0', '#FF597A', '#30D158'],
};

export const scribeTheme: { light: ThemeExtension; dark: ThemeExtension } = {
  light: { color: { chip: { tag: tag.light } }, scribe: light },
  dark: { color: { chip: { tag: tag.dark } }, scribe: dark },
};
