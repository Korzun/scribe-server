import { Space, Text } from '@korzun/design/component';
import { Popover } from '@korzun/design/control';
import { useId, useRef, useState, type ReactNode } from 'react';

import { useStyle } from './style';

export type StatusTipProps = {
  /** The tip's first line, in bold: the status in a word or two. */
  title: string;
  /** A sentence or two more. */
  detail?: ReactNode;
  /** The mark the tip explains, usually an icon. */
  children: ReactNode;
};

/**
 * A status mark that explains itself: hovering it, focusing it with the
 * keyboard or tapping it shows a small floating tip, and moving away, Escape
 * or a tap elsewhere hides it. The library has no tooltip yet, so this is
 * built on its `Popover` from its tokens. The mark is announced by `title`.
 */
export const StatusTip = ({ title, detail, children }: StatusTipProps) => {
  const styles = useStyle();
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <span
        ref={anchor}
        className={styles.anchor}
        tabIndex={0}
        role="img"
        aria-label={title}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        {children}
      </span>
      <Popover
        anchorRef={anchor}
        open={open}
        onClose={() => setOpen(false)}
        matchWidth={false}
        side="top"
      >
        <div id={id} role="tooltip" className={styles.tip}>
          <Space direction="vertical" gap="xxs">
            <Text size="sm" weight="semibold">
              {title}
            </Text>
            {detail !== undefined && (
              <Text size="sm" tone="secondary">
                {detail}
              </Text>
            )}
          </Space>
        </div>
      </Popover>
    </>
  );
};
