import { EmptyState, Heading, Page, Space, Spinner } from '@korzun/design/component';
import { useEffect, useState } from 'react';

import { MeetingRow, UnlockCard } from '~/component';
import { orderedTags, type TagListFile } from '~/lib/artifacts';
import { loadMeetingJobs, type Job } from '~/lib/dashboard';
import { loadMeetingList, loadTagList, type MeetingListEntry } from '~/lib/library';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { newestFirst, sections } from '~/lib/meeting-list';
import { recallSecretKey } from '~/lib/secret-key-store';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

type Loaded =
  | { status: 'loading' }
  | { status: 'failed' }
  | {
      status: 'loaded';
      meetings: MeetingListEntry[];
      tagList: TagListFile;
      /** Each meeting's open or failed reprocessing job. */
      jobs: Map<string, Job>;
      now: Date;
    };

/**
 * A summary's first line of prose, as the row has room for one: headings
 * skipped, list marks dropped.
 */
export const firstLine = (text: string): string | null => {
  const line = text
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/^\s*([-*]|\d+\.)\s+/, '').trim())
    .find((l) => l !== '');
  return line ?? null;
};

/** Every meeting, the tag list and each meeting's reprocessing, decrypted in this tab. */
function useMeetingList(library: UnlockedLibrary): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadMeetingList(library), loadTagList(library), loadMeetingJobs()]).then(
      ([meetings, tagList, jobs]) => {
        if (cancelled) return;
        setLoaded(
          meetings === null
            ? { status: 'failed' }
            : { status: 'loaded', meetings: newestFirst(meetings), tagList, jobs, now: new Date() }
        );
      }
    );
    return () => {
      cancelled = true;
    };
  }, [library]);
  return loaded;
}

const MeetingList = ({ library }: { library: UnlockedLibrary }) => {
  const loaded = useMeetingList(library);

  if (loaded.status === 'loading') {
    return (
      <Space justify="center">
        <Spinner />
      </Space>
    );
  }
  if (loaded.status === 'failed') {
    return (
      <EmptyState danger title="Couldn't load meetings">
        Check your connection and reload.
      </EmptyState>
    );
  }
  if (loaded.meetings.length === 0) {
    return (
      <EmptyState title="No meetings yet">Meetings recorded on your Macs show up here.</EmptyState>
    );
  }
  // Read once per load: every heading is a claim about "now".
  const clock = { now: loaded.now };
  return (
    <Space direction="vertical" gap="xxxl">
      {sections(loaded.meetings, clock).map((section) => (
        <Space
          as="section"
          key={section.key}
          direction="vertical"
          gap="md"
          aria-label={section.title}
        >
          <Heading level={2} size="sm" tone="muted" uppercase>
            {section.title}
          </Heading>
          {section.meetings.map((meeting) => (
            <MeetingRow
              key={meeting.id}
              manifest={meeting.manifest}
              summary={meeting.summary === null ? null : firstLine(meeting.summary.text)}
              tags={orderedTags(meeting.tags, loaded.tagList)}
              tagList={loaded.tagList}
              showTheDay={section.rowsShowTheDay}
              clock={clock}
              to={path.meeting(meeting.id)}
              job={loaded.jobs.get(meeting.id)}
            />
          ))}
        </Space>
      ))}
    </Space>
  );
};

/**
 * The landing page (web library design §3): every meeting, newest first,
 * grouped the way the Mac's sidebar groups them. Locked, it asks for the
 * password instead; everything is decrypted here, in this tab's memory.
 */
export const MeetingsPage = () => {
  const { state } = useLibraryKey();
  return (
    <Page documentTitle="Meetings" bottomNav>
      {state.status === 'checking' && (
        <Space justify="center">
          <Spinner />
        </Space>
      )}
      {state.status === 'locked' && (
        <UnlockCard remembered={recallSecretKey()} reason={state.reason} />
      )}
      {state.status === 'unlocked' && <MeetingList library={state.library} />}
    </Page>
  );
};
