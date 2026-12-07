import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // The timestamp column: as wide as the meeting's widest timestamp, so a
  // short meeting gets a snug "06:30" and the column widens past an hour.
  gutter: {
    flexShrink: 0,
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
    // Lines the timestamp up with the speaker's name rather than its top.
    paddingTop: theme.space.xxs,
  },
  // The widest timestamp sits hidden in the same cell, sizing the column.
  sizer: {
    display: 'grid',
    '& > *': { gridArea: '1 / 1' },
  },
  hidden: { visibility: 'hidden' },
  body: { flex: 1, minWidth: 0 },
  // The words keep the transcript's own line breaks and stay selectable.
  words: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  // A line a link points at, briefly marked.
  highlighted: {
    backgroundColor: theme.color.bg.selected,
    borderRadius: theme.radius.sm,
  },
  line: {
    padding: [theme.space.xs, theme.space.sm],
    transition: `background-color ${theme.transition.slow}`,
  },
  // The quiet between lines: a rule each side of the phrase.
  rule: {
    flex: 1,
    borderTop: `1px solid ${theme.color.border.light}`,
  },
  crosstalk: { fontStyle: 'italic' },
}));
