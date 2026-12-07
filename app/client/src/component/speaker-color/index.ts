import { createUseStyles, type Theme } from '@korzun/design/theme';

import { SPEAKER_COLOR_COUNT } from '~/theme';

const slots = Array.from({ length: SPEAKER_COLOR_COUNT }, (_, i) => i);

/**
 * One class per speaker colour, for text (`text0`…) and for fills
 * (`fill0`…): static, so a long transcript adds no rules per line. A
 * speaker's colour is keyed by first appearance (`speakerIndex`); past the
 * palette, colours repeat in order, as on the Mac.
 */
export const useSpeakerColor = createUseStyles((theme: Theme) =>
  Object.fromEntries<Record<string, string>>(
    slots.flatMap((i) => [
      [`text${i}`, { color: theme.scribe.speaker[i] }],
      [`fill${i}`, { backgroundColor: theme.scribe.speaker[i] }],
    ])
  )
);

type SpeakerClasses = Record<string, string>;

export const speakerText = (classes: SpeakerClasses, index: number): string =>
  classes[`text${index % SPEAKER_COLOR_COUNT}`] ?? '';

export const speakerFill = (classes: SpeakerClasses, index: number): string =>
  classes[`fill${index % SPEAKER_COLOR_COUNT}`] ?? '';
