import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // Where an empty state would stand, so the list that replaces it doesn't jump far.
  root: { padding: [theme.space.xxxxl, theme.space.xxl] },
  // The spinner on its own, so it centres on the line's letters rather than
  // sitting on the text's baseline, nudged down a touch to meet them.
  spinner: {
    display: 'inline-flex',
    position: 'relative',
    top: theme.space.xxxs,
  },
}));
