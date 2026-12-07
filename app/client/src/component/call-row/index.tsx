import { CardRow, Chip, MetaLine, Space, Text } from '@korzun/design/component';
import { Button, TextLink } from '@korzun/design/control';
import { useState } from 'react';

import {
  describeCall,
  meetingLink,
  type Call,
  type CallDetails,
  type ReturnedMeeting,
} from '~/lib/activity';
import { formatBytes } from '~/lib/format';
import { path } from '~/router';

import { useStyle } from './style';

export type CallRowProps = {
  call: Call;
};

/** An argument's value as it was sent: text quoted, lists joined. */
const shown = (value: unknown): string => {
  if (typeof value === 'string') return `“${value}”`;
  if (Array.isArray(value)) return value.map(shown).join(', ');
  return String(value);
};

/** "3 hits", "lines 4–9": what one returned meeting adds, or null. */
const aboutMeeting = (meeting: ReturnedMeeting, details: CallDetails): string | null => {
  const hits = meeting.hits ?? meeting.utterances?.length ?? 0;
  if (hits > 0) return hits === 1 ? '1 hit' : `${hits} hits`;
  if (details.lines !== undefined) return `lines ${details.lines.first}–${details.lines.last}`;
  return null;
};

const hasMore = (d: CallDetails) =>
  Object.keys(d.arguments).length > 0 || d.returned.length > 0 || d.error !== undefined;

/**
 * One assistant call: its time, what it did in words, a Failed chip when it
 * did not succeed, and Details, which opens the exact arguments and the
 * meetings it got back, each a link to the meeting at its first hit.
 */
export const CallRow = ({ call }: CallRowProps) => {
  const styles = useStyle();
  const [open, setOpen] = useState(false);
  const d = call.details;
  const time = new Date(call.at).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const sentence = describeCall(call);

  return (
    <CardRow>
      <Space justify="between" align="baseline" gap="md">
        <Text size="sm" tone="muted" className={styles.time}>
          {time}
        </Text>
        <Text className={styles.sentence} breakWords>
          {sentence}
        </Text>
        {call.outcome !== 'ok' && (
          <Chip tone="danger" size="sm">
            Failed
          </Chip>
        )}
        {d !== null && hasMore(d) && (
          <Button
            type="link"
            ariaLabel={`${open ? 'Hide' : 'Show'} details of ${sentence}`}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide' : 'Details'}
          </Button>
        )}
      </Space>
      {open && d !== null && (
        <Space direction="vertical" gap="sm" className={styles.details}>
          {d.error !== undefined && (
            <Text size="sm" tone="danger">
              {d.error}
            </Text>
          )}
          {call.outcome === 'failed' && (
            <Text size="sm" tone="danger">
              Something went wrong in the vault while answering.
            </Text>
          )}
          {Object.keys(d.arguments).length > 0 && (
            <Space direction="vertical" gap="xxs">
              <Text size="sm" weight="medium">
                Asked with
              </Text>
              {Object.entries(d.arguments).map(([key, value]) => (
                <Text key={key} size="sm" tone="secondary" breakWords>
                  <Text as="span" size="sm" mono>
                    {key}
                  </Text>{' '}
                  {shown(value)}
                </Text>
              ))}
            </Space>
          )}
          {d.returned.length > 0 && (
            <Space direction="vertical" gap="xxs">
              <Text size="sm" weight="medium">
                Got back
              </Text>
              {d.returned.map((meeting) => {
                const link = meetingLink(meeting);
                const about = aboutMeeting(meeting, d);
                return (
                  <Text key={meeting.meetingId} size="sm" tone="secondary">
                    <TextLink
                      to={
                        link.utterance === null
                          ? path.meeting(link.id)
                          : `${path.meeting(link.id)}?utterance=${link.utterance}`
                      }
                    >
                      {meeting.title}
                    </TextLink>
                    {about !== null && ` · ${about}`}
                  </Text>
                );
              })}
              {d.counts.meetings > d.returned.length && (
                <Text size="sm" tone="muted">
                  and {d.counts.meetings - d.returned.length} more
                </Text>
              )}
            </Space>
          )}
          <Text size="sm" tone="faint">
            <MetaLine
              separator="·"
              items={[
                `Took ${Math.round(call.durationMs)} ms`,
                d.bytes !== undefined && `Sent ${formatBytes(d.bytes)}`,
              ]}
            />
          </Text>
        </Space>
      )}
    </CardRow>
  );
};
