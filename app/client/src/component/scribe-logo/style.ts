import { createUseStyles, type Theme } from '@korzun/design/theme';

// `1.75` times the largest space step: Context's 56px mark, which the theme has
// no size token for.
export const useStyle = createUseStyles((theme: Theme) => ({
  logo: {
    alignSelf: 'center',
    width: `calc(${theme.space.xxxxxl} * 1.75)`,
    height: `calc(${theme.space.xxxxxl} * 1.75)`,
  },
}));
