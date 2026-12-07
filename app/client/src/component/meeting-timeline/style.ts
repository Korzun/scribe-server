import { applyTransparency } from '@korzun/design';
import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // Stays in view while the transcript scrolls; the page-coloured band above
  // it hides the lines passing behind, up to the top of the window (below the
  // phone's pinned back button). Only while stuck: at rest it would cover the
  // summary. The offset leaves the desktop card clear of the browser chrome.
  sticky: {
    '--sticky-top': theme.space.xl,
    position: 'sticky',
    top: 'var(--sticky-top)',
    zIndex: theme.zIndex.header,
    [theme.breakpoint.mobile]: {
      '--sticky-top': `calc(${theme.layout.floatingControlTopBase} + ${theme.layout.controlHeight} + ${theme.space.xxxl})`,
    },
    // Behind the card's top, from the top of the window down past its top
    // corners, so nothing shows above it or through them. The bottom corners
    // stay open: the transcript is seen passing under them.
    '&[data-stuck]::before': {
      content: '""',
      position: 'absolute',
      zIndex: theme.zIndex.behind,
      left: 0,
      right: 0,
      bottom: `calc(100% - ${theme.radius.lg})`,
      top: 'calc(-1 * var(--sticky-top))',
      backgroundColor: theme.color.bg.page,
    },
  },
  // The scrub area: taller than the bar so the cursor can overhang it.
  scrub: {
    position: 'relative',
    userSelect: 'none',
    height: theme.space.xxl,
    cursor: 'pointer',
    touchAction: 'none',
    ...theme.recipe.focusRing,
    outlineOffset: theme.space.xxs,
    '&:focus-visible': { outlineColor: theme.color.border.focus },
  },
  laneScrub: {
    position: 'relative',
    userSelect: 'none',
    height: theme.space.md,
    cursor: 'pointer',
    touchAction: 'none',
  },
  // The track: silence shows as bare track, inset so the cursor stands taller.
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: theme.space.xs,
    bottom: theme.space.xs,
    overflow: 'hidden',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.bg.track,
  },
  lane: {
    position: 'absolute',
    top: theme.space.xxs,
    bottom: theme.space.xxs,
    left: 0,
    right: 0,
    overflow: 'hidden',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.bg.track,
  },
  // One utterance; never thinner than a hairline, since it happened.
  segment: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    minWidth: theme.space.xxxs,
  },
  // The parts of the meeting not on screen recede.
  dim: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: applyTransparency(theme.color.bg.card, 0.6),
  },
  // The stretch on screen, outlined over the full scrub height.
  cursor: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    minWidth: theme.space.xs,
    transform: `translateX(-${theme.space.xxs})`,
    padding: [0, theme.space.xxs],
    boxSizing: 'content-box',
    border: `1px solid ${applyTransparency(theme.color.text.primary, 0.7)}`,
    borderRadius: theme.radius.sm,
    pointerEvents: 'none',
  },
  tally: { fontVariantNumeric: 'tabular-nums', flexShrink: 0 },
}));
