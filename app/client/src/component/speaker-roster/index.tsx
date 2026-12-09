import { Space, Text } from '@korzun/design/component';
import { Button, Popover } from '@korzun/design/control';
import { ChevronRightIcon } from '@korzun/design/icon/outline';
import { useRef, useState } from 'react';

import type { SpeakerRef } from '~/lib/artifacts';
import { speakerSummary, type RosterEntry, type SpeakerBadge } from '~/lib/meeting-view';

import { speakerText, useSpeakerColor } from '../speaker-color';
import { useStyle } from './style';

/** Who chose each name, in the Mac roster's vocabulary. */
const ORIGIN: Record<SpeakerBadge, string> = {
  named: 'Named by you',
  recognised: 'Recognised voice',
  inferred: 'Heard in the meeting',
  generated: 'Unidentified',
};

export type SpeakerRosterProps = {
  entries: RosterEntry[];
  /** First-appearance order, for each speaker's colour. */
  indexOf: (ref: SpeakerRef) => number | undefined;
};

/**
 * The speaker tally beside the title ("4 speakers · 1 unidentified"),
 * opening the roster: each speaker in their colour, how many lines they
 * have, and where their name came from. Read-only on the web.
 */
export const SpeakerRoster = ({ entries, indexOf }: SpeakerRosterProps) => {
  const styles = useStyle();
  const colors = useSpeakerColor();
  const anchor = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;
  return (
    <>
      <Button
        ref={anchor}
        type="text"
        suffix={ChevronRightIcon}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        {speakerSummary(entries)}
      </Button>
      <Popover anchorRef={anchor} open={open} align="end" onClose={() => setOpen(false)}>
        <div className={styles.panel} role="dialog" aria-label="Speakers">
          <Space as="ul" direction="vertical" gap="sm">
            {entries.map((entry) => {
              const index = indexOf(entry.ref);
              return (
                <Space
                  as="li"
                  key={`${entry.ref.stream}/${entry.ref.cluster ?? ''}`}
                  justify="between"
                  align="baseline"
                  gap="xl"
                >
                  <Space direction="vertical">
                    <Text
                      size="sm"
                      weight="semibold"
                      className={index === undefined ? undefined : speakerText(colors, index)}
                    >
                      {entry.name}
                    </Text>
                    <Text size="xs" tone="muted">
                      {ORIGIN[entry.badge]}
                    </Text>
                  </Space>
                  <Text size="xs" tone="muted" className={styles.count}>
                    {entry.utteranceCount === 1 ? '1 line' : `${entry.utteranceCount} lines`}
                  </Text>
                </Space>
              );
            })}
          </Space>
        </div>
      </Popover>
    </>
  );
};
