import { CardRow, Space, Text } from '@korzun/design/component';

import type { Manifest, Tag, TagListFile } from '~/lib/artifacts';
import { durationLine, startTime, type Clock } from '~/lib/meeting-list';

import { TagChips } from '../tag-chips';
import { useStyle } from './style';

export type MeetingRowProps = {
  manifest: Manifest;
  /** The summary's first paragraph, or null. */
  summary: string | null;
  tags: Tag[];
  tagList: TagListFile;
  /** The section heading leaves the day unsaid, so the row says it. */
  showTheDay: boolean;
  clock: Clock;
  to: string;
};

/**
 * One meeting in the list, in Bookplate's book-row shape and the Mac
 * sidebar's lines: the title with its start time, the length (and any
 * overrun), the tags, and the summary's first line. The whole row is the link.
 */
export const MeetingRow = ({
  manifest,
  summary,
  tags,
  tagList,
  showTheDay,
  clock,
  to,
}: MeetingRowProps) => {
  const styles = useStyle();
  return (
    <CardRow size="large" to={to} linkLabel={`Open ${manifest.title}`}>
      <Space direction="vertical" gap="xs" className={styles.info}>
        <Space justify="between" align="baseline" gap="md">
          <Text weight="medium" truncate>
            {manifest.title}
          </Text>
          <Text size="sm" tone="muted" className={styles.time}>
            {startTime(manifest, showTheDay, clock)}
          </Text>
        </Space>
        <Text size="sm" tone="muted">
          {durationLine(manifest)}
        </Text>
        <TagChips tags={tags} list={tagList} />
        {summary !== null && (
          <Text size="sm" tone="secondary" truncate>
            {summary}
          </Text>
        )}
      </Space>
    </CardRow>
  );
};
