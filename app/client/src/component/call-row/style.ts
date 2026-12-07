import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // The sentence takes what the time and actions leave, and wraps.
  sentence: {
    flex: 1,
    minWidth: 0,
  },
  // Times line up down a day's card.
  time: {
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
  },
  // The opened details sit under the sentence, past the time.
  details: {
    paddingTop: theme.space.sm,
  },
}));
