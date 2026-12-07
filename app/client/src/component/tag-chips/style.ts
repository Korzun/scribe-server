import { createUseStyles, type Theme } from '@korzun/design/theme';

import type { TagColor } from '~/lib/artifacts';

export type DotProps = { color: TagColor };

// A Context's colour, as the Mac marks it: a small dot before the name.
export const useStyle = createUseStyles((theme: Theme) => ({
  dot: {
    width: theme.space.sm,
    height: theme.space.sm,
    flexShrink: 0,
    borderRadius: theme.radius.circle,
    background: ({ color }: DotProps) => theme.scribe.tagColor[color],
  },
}));
