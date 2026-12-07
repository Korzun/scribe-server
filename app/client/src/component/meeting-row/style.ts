import { createUseStyles } from '@korzun/design/theme';

export const useStyle = createUseStyles({
  // Lets the title and summary truncate instead of widening the row.
  info: { flex: 1, minWidth: 0 },
  // The clock keeps its width; the title gives way.
  time: { flexShrink: 0 },
});
