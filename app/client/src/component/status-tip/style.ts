import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // The thing the tip explains. Raised above a link row's overlay, as the
  // library raises a row's own controls, so hovering it reaches it.
  anchor: {
    position: 'relative',
    zIndex: theme.zIndex.base,
    display: 'inline-flex',
    cursor: 'help',
    borderRadius: theme.radius.sm,
    ...theme.recipe.focusRing,
    '&:focus-visible': { outlineColor: theme.color.border.focus },
  },
  // A floating layer, as the library's dropdowns draw theirs.
  tip: {
    maxWidth: `calc(${theme.layout.controlHeight} * 9)`,
    padding: [theme.space.sm, theme.space.md],
    background: theme.color.bg.card,
    border: `1px solid ${theme.color.border.default}`,
    borderRadius: theme.radius.md,
    boxShadow: theme.shadow.hoverLift,
  },
}));
