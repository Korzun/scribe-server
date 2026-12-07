import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // Shown only where the page puts its actions in the menu.
  phoneOnly: {
    [theme.breakpoint.normal]: { display: 'none' },
  },
}));
