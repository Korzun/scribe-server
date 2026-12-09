import { CardRow, Space, Text } from '@korzun/design/component';

import type { Manifest, Tag, TagListFile } from '~/lib/artifacts';
import type { Job } from '~/lib/dashboard';
import { durationLine, startTime, type Clock } from '~/lib/meeting-list';

import { ReprocessMark } from '../reprocess-mark';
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
  /** The meeting's latest reprocessing job, when it is open or failed. */
  job?: Job | undefined;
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
  job,
}: MeetingRowProps) => {
  const styles = useStyle();
  return (
    <CardRow size="large" to={to} linkLabel={`Open ${manifest.title}`}>
      <Space direction="vertical" gap="xs" className={styles.info}>
        <Space justify="between" align="baseline" gap="md">
          <Space align="center" gap="xs" className={styles.title}>
            {job !== undefined && <ReprocessMark job={job} now={clock.now.getTime()} />}
            <Text weight="medium" truncate>
              {manifest.title}
            </Text>
          </Space>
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
