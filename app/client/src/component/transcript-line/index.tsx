import { Space, Text } from '@korzun/design/component';
import { InfoCircleFilledIcon } from '@korzun/design/icon/filled';
import classNames from 'classnames';
import type { ReactNode, Ref } from 'react';

import type { SpeakerBadge } from '~/lib/meeting-view';
import {
  displayName,
  silenceBeforePhrase,
  type DisplayedUtterance,
} from '~/lib/transcript-rendering';

import { speakerText, useSpeakerColor } from '../speaker-color';
import { useStyle } from './style';

export type TranscriptLineProps = {
  line: DisplayedUtterance;
  /** The meeting's widest timestamp: sizes the gutter. */
  widestTimestamp: string;
  /** Where this speaker's name came from; a generated one is marked. */
  badge: SpeakerBadge;
  highlighted: boolean;
  /** The line's own element, for the timeline's scroll tracking. */
  ref?: Ref<HTMLDivElement>;
};

/**
 * One line of the transcript, as the Mac draws it: the timestamp in a gutter,
 * then the speaker (in their colour, or dimmed with "(?)" when the
 * attribution is weak) over the words. Overlap shows as "⇄" before the name
 * and "~" before the words, a cut-off turn ends with "—" and its resumption
 * says "continues", murmured asides sit where they landed, and speech the
 * recognizer could not separate reads "[crosstalk]". A long pause before the
 * line is a rule with its length on it.
 */
export const TranscriptLine = ({
  line,
  widestTimestamp,
  badge,
  highlighted,
  ref,
}: TranscriptLineProps) => {
  const styles = useStyle();
  const colors = useSpeakerColor();
  const silence = silenceBeforePhrase(line);
  return (
    <>
      {silence !== null && (
        <Space align="center" gap="sm" aria-label={silence}>
          <span className={styles.rule} />
          <Text size="xs" tone="faint">
            {silence}
          </Text>
          <span className={styles.rule} />
        </Space>
      )}
      <Space
        ref={ref}
        gap="md"
        align="start"
        data-line={line.id}
        className={classNames(styles.line, highlighted && styles.highlighted)}
      >
        <Text size="xs" tone="faint" mono className={classNames(styles.gutter, styles.sizer)}>
          <span className={styles.hidden} aria-hidden>
            {widestTimestamp}
          </span>
          <span>{line.timestamp}</span>
        </Text>
        <Space direction="vertical" gap="xxs" className={styles.body}>
          <Space gap="xs" align="baseline" wrap>
            {line.beginsOverlapping && (
              <Text size="xs" tone="muted" title="Started while the previous turn was still going">
                ⇄
              </Text>
            )}
            {badge === 'generated' && (
              <Text size="xs" tone="muted" title="Scribe generated this name">
                <InfoCircleFilledIcon width={12} height={12} aria-hidden />
              </Text>
            )}
            <Text
              size="sm"
              weight="semibold"
              tone={line.isUncertain ? 'muted' : undefined}
              className={line.isUncertain ? undefined : speakerText(colors, line.speakerIndex)}
            >
              {displayName(line)}
            </Text>
            {line.continuesPrevious && (
              <Text size="xs" tone="faint" as="em">
                continues
              </Text>
            )}
          </Space>
          <Words line={line} />
        </Space>
      </Space>
    </>
  );
};

const Words = ({ line }: { line: DisplayedUtterance }) => {
  const styles = useStyle();
  const colors = useSpeakerColor();
  if (line.isCrosstalk) {
    return (
      <Text tone="muted" className={styles.crosstalk}>
        [crosstalk]
      </Text>
    );
  }
  const parts: Array<{ key: string; node: ReactNode }> = [];
  if (line.isOverlapped) parts.push({ key: 'overlap', node: '~' });
  line.runs.forEach((run, i) => {
    if (run.kind === 'speech') {
      parts.push({ key: `s${i}`, node: run.text });
    } else {
      const { aside } = run;
      parts.push({
        key: `a${i}`,
        node: (
          <Text
            size="xs"
            tone={aside.isUncertain ? 'muted' : undefined}
            className={aside.isUncertain ? undefined : speakerText(colors, aside.speakerIndex)}
          >
            ({aside.speaker}: {aside.text})
          </Text>
        ),
      });
    }
  });
  if (line.endsCutOff) parts.push({ key: 'cut', node: '—' });
  return (
    <Text as="p" className={styles.words}>
      {parts.map((part, i) => (
        <span key={part.key}>
          {i > 0 && ' '}
          {part.node}
        </span>
      ))}
    </Text>
  );
};
