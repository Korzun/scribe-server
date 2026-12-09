import { createUseStyles, type Theme } from '@korzun/design/theme';

export const useStyle = createUseStyles((theme: Theme) => ({
  // The title takes the row; where it would get narrower than a form column
  // (a phone), the speaker tally wraps below it instead of squeezing it.
  title: { flex: 1, flexBasis: theme.layout.formWidth, minWidth: 0 },
  // A summary written before the transcript last changed still describes the
  // meeting, so it stays, dimmed, as on the Mac.
  stale: { opacity: 0.55 },
  summary: { whiteSpace: 'pre-wrap' },
  // The reprocess mark before the title, a small gap from it, sitting on the line.
  mark: { marginRight: theme.space.sm, verticalAlign: 'middle' },
}));
