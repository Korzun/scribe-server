import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // A session's heading starts where its rows' text does: past a large
  // CardRow's border and padding.
  session: {
    paddingLeft: `calc(${String(theme.recipe.card.shell.borderWidth)} + ${theme.space.xl})`,
  },
}));
