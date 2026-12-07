import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // Room above the divider before the time, duration and size, on top of the stack's gap.
  footer: {
    paddingTop: theme.space.sm,
  },
}));
