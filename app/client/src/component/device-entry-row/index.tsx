import { Card, Chip, Divider, MetaLine, Space, Text } from '@korzun/design/component';
import { TextLink } from '@korzun/design/control';

import { describeEntry, entrySize, kindLabel, type DeviceEntry } from '~/lib/device-activity';
import { formatBytes } from '~/lib/format';
import { path } from '~/router';

import { useStyle } from './style';

export type DeviceEntryRowProps = {
  entry: DeviceEntry;
  /** The meeting's title, or null when it can no longer be read. */
  title: string | null;
};

/**
 * One line of a Mac's log as a collapsible card: what it did in words in the
 * header, with a Failed chip for a job that did not finish well; opened, each
 * file it wrote with its revision and size, a link to the meeting while it
 * still exists, then when, and how much it wrote.
 */
export const DeviceEntryRow = ({ entry, title }: DeviceEntryRowProps) => {
  const styles = useStyle();
  const time = new Date(entry.at).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const size = entrySize(entry);
  const failed =
    entry.outcome !== undefined && entry.outcome !== 'ok' ? (
      <Chip tone="danger" size="sm">
        {entry.outcome === 'lapsed' ? 'Lapsed' : 'Failed'}
      </Chip>
    ) : undefined;
  const meta = (
    <Text size="sm" tone="faint">
      <MetaLine
        separator="·"
        items={[time, size !== null && entry.kind !== 'deleted' && `Wrote ${formatBytes(size)}`]}
      />
    </Text>
  );
  const link = entry.meetingId !== null && title !== null && entry.kind !== 'deleted' && (
    <Text size="sm" tone="secondary">
      <TextLink to={path.meeting(entry.meetingId)}>Open “{title}”</TextLink>
    </Text>
  );
  const writes = entry.writes.filter((w) => !w.deleted);

  return (
    <Card isCollapsible title={describeEntry(entry, title)} headerAction={failed}>
      {writes.length === 0 && !link ? (
        meta
      ) : (
        <Space direction="vertical" gap="sm">
          {writes.length > 0 && (
            <Space direction="vertical" gap="xxs">
              {[...writes].reverse().map((w) => (
                <Text key={w.seq} size="sm" tone="secondary">
                  <MetaLine
                    separator="·"
                    items={[
                      kindLabel(w.kind),
                      `revision ${w.revision}`,
                      w.size !== null && formatBytes(w.size),
                    ]}
                  />
                </Text>
              ))}
            </Space>
          )}
          {link}
          <Space direction="vertical" gap="xl" className={styles.footer}>
            <Divider bleed={false} compact />
            {meta}
          </Space>
        </Space>
      )}
    </Card>
  );
};
