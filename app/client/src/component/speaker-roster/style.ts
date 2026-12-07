import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  panel: {
    backgroundColor: theme.color.bg.card,
    border: `1px solid ${theme.color.border.strong}`,
    borderRadius: theme.radius.md,
    boxShadow: theme.shadow.hoverLift,
    padding: [theme.space.md, theme.space.lg],
    minWidth: theme.layout.controlHeight,
  },
  count: { fontVariantNumeric: 'tabular-nums' },
}));
