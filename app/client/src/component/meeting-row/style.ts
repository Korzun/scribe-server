import { createUseStyles } from '@korzun/design/theme';

export const useStyle = createUseStyles({
  // Lets the title and summary truncate instead of widening the row.
  info: { flex: 1, minWidth: 0 },
  // The title and any reprocess mark before it; the title truncates, not the mark.
  title: { minWidth: 0 },
  // The clock keeps its width; the title gives way.
  time: { flexShrink: 0 },
});
