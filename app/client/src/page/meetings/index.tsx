import { EmptyState, Heading, Page, Space, Spinner } from '@korzun/design/component';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';

import { MeetingRow, MeetingSearchBar, UnlockCard } from '~/component';
import { orderedTags, STARTER_TAG_LIST, type TagListFile } from '~/lib/artifacts';
import { loadMeetingJobs, reprocessState, type Job, type ReprocessState } from '~/lib/dashboard';
import { loadMeetingList, loadTagList, type MeetingListEntry } from '~/lib/library';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { newestFirst, sections } from '~/lib/meeting-list';
import {
  filterFromParams,
  filterMeetings,
  filterToParams,
  isFiltering,
  type MeetingFilter,
} from '~/lib/meeting-search';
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
      /** Each meeting's reprocessing state as of `now`, for the search. */
      reprocessing: Map<string, ReprocessState>;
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

const NO_REPROCESSING: ReadonlyMap<string, ReprocessState> = new Map();

const loadedList = (
  meetings: MeetingListEntry[],
  tagList: TagListFile,
  jobs: Map<string, Job>
): Loaded => {
  const now = new Date();
  const reprocessing = new Map<string, ReprocessState>();
  for (const [id, job] of jobs) {
    const state = reprocessState(job, now.getTime());
    if (state !== null) reprocessing.set(id, state);
  }
  return { status: 'loaded', meetings: newestFirst(meetings), tagList, jobs, reprocessing, now };
};

/** Every meeting and the tag list, decrypted in this tab; nothing while locked. */
function useMeetingList(library: UnlockedLibrary | null): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  useEffect(() => {
    if (library === null) return;
    let cancelled = false;
    void Promise.all([loadMeetingList(library), loadTagList(library), loadMeetingJobs()]).then(
      ([meetings, tagList, jobs]) => {
        if (cancelled) return;
        setLoaded(meetings === null ? { status: 'failed' } : loadedList(meetings, tagList, jobs));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [library]);
  return loaded;
}

const MeetingList = ({ loaded, filter }: { loaded: Loaded; filter: MeetingFilter }) => {
  const found = useMemo(
    () =>
      loaded.status === 'loaded'
        ? filterMeetings(loaded.meetings, filter, loaded.tagList, loaded.reprocessing)
        : [],
    [loaded, filter]
  );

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
  if (found.length === 0) {
    return (
      <EmptyState title="No meetings match your search">
        Search looks through titles, summaries, tags and attendees.
      </EmptyState>
    );
  }
  // Read once per load: every heading is a claim about "now".
  const clock = { now: loaded.now };
  return (
    <Space direction="vertical" gap="xxxl">
      {sections(found, clock).map((section) => (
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
 * grouped the way the Mac's sidebar groups them, with a search at the top
 * that narrows it by words, tags and attendees. Locked, it asks for the
 * password instead; everything is decrypted here, in this tab's memory.
 */
export const MeetingsPage = () => {
  const { state } = useLibraryKey();
  const loaded = useMeetingList(state.status === 'unlocked' ? state.library : null);
  // In the address, so going back to the list from a meeting keeps the search.
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => filterFromParams(params), [params]);
  const setFilter = (next: MeetingFilter) => setParams(filterToParams(next), { replace: true });

  const search = state.status === 'unlocked' && (
    <MeetingSearchBar
      meetings={loaded.status === 'loaded' ? loaded.meetings : []}
      tagList={loaded.status === 'loaded' ? loaded.tagList : STARTER_TAG_LIST}
      reprocessing={loaded.status === 'loaded' ? loaded.reprocessing : NO_REPROCESSING}
      filter={filter}
      onChange={setFilter}
    />
  );
  return (
    // The search goes in the header slot, where other pages put their actions
    // (as on Bookplate's library), so the list starts on the same line as theirs.
    <Page
      documentTitle={isFiltering(filter) ? 'Search meetings' : 'Meetings'}
      header={search || undefined}
      bottomNav
    >
      {state.status === 'checking' && (
        <Space justify="center">
          <Spinner />
        </Space>
      )}
      {state.status === 'locked' && (
        <UnlockCard remembered={recallSecretKey()} reason={state.reason} />
      )}
      {state.status === 'unlocked' && <MeetingList loaded={loaded} filter={filter} />}
    </Page>
  );
};
