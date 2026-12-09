import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // Sized to the text it sits in front of, like a button's prefix icon.
  mark: {
    width: '1em',
    height: '1em',
    flexShrink: 0,
  },
  // A reprocess under way turns, as the library's spinner does, but the way
  // Tabler's refresh arrows point (anticlockwise); still for anyone who asked
  // for less motion.
  spinning: {
    ...theme.recipe.spinner,
    animationDirection: 'reverse',
    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
  },
}));
