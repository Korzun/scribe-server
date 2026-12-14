import { applyTransparency } from '@korzun/design';
import { PixelBackground, pixelPalette } from '@korzun/design/component';
import { useTheme } from '@korzun/design/theme';
import type { ReactNode } from 'react';

import { cymatics } from './cymatics';

/** How strongly the field shows over the page colour. */
const FIELD_OPACITY = 0.5;

/** Cell side in CSS pixels: fine enough for the figure's thin nodal lines to read as lines. */
const CELL_SIZE = 12;

export type SignInBackgroundProps = {
  children: ReactNode;
};

/**
 * The animated field behind the signed-out screens (sign-in, recovery):
 * cymatics, the figures sand draws on a vibrating plate, slowly morphing from
 * one resonance to the next, in four bands (see `cymatics`). One component, so
 * the screens match.
 *
 * The palette is the library's default greys at half strength: a translucent
 * colour is blended over `bg.page`, which reads as the field at 50% opacity
 * without fading the form drawn over it.
 */
export const SignInBackground = ({ children }: SignInBackgroundProps) => {
  const theme = useTheme();
  const colors = pixelPalette({ page: theme.color.bg.page, surface: theme.color.bg.card }).map(
    (color) => applyTransparency(color, FIELD_OPACITY)
  );
  return (
    <PixelBackground noise={cymatics} cellSize={CELL_SIZE} levels={4} colors={colors}>
      {children}
    </PixelBackground>
  );
};
