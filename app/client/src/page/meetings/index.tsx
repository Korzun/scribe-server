import { EmptyState, Heading, Page, Space } from '@korzun/design/component';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';

import { ListEnd, LoadingState, MeetingRow, MeetingSearchBar, UnreachableState } from '~/component';
import { orderedTags, STARTER_TAG_LIST, type TagListFile } from '~/lib/artifacts';
import { loadMeetingJobs, reprocessState, type Job, type ReprocessState } from '~/lib/dashboard';
import {
  BATCH_MAX_MEETINGS,
  loadMeetingDetails,
  loadMeetingManifests,
  loadTagList,
  type ListedManifest,
  type MeetingDetails,
  type MeetingListEntry,
} from '~/lib/library';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { newestFirst, sections } from '~/lib/meeting-list';
import {
  filterFromParams,
  filterMeetings,
  filterToParams,
  isFiltering,
  queryWords,
  type MeetingFilter,
} from '~/lib/meeting-search';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

/** Rows shown at first, and added each time the end of the list scrolls near. */
export const PAGE_SIZE = 25;

type Loaded =
  | { status: 'loading' }
  | { status: 'failed' }
  | {
      status: 'loaded';
      /** Every meeting, newest first: manifests only, so the list can sort and group. */
      meetings: ListedManifest[];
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
const NO_DETAILS: MeetingDetails = { summary: null, tags: null };
const NO_MEETINGS: ListedManifest[] = [];

/** Whether a filter reads summaries or tags, so every meeting's must be loaded first. */
const readsDetails = (filter: MeetingFilter) =>
  queryWords(filter.query).length > 0 || filter.tags.length > 0;

const loadedList = (
  meetings: ListedManifest[],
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

/** Every meeting's manifest and the tag list, decrypted in this tab; nothing while locked. */
function useMeetingList(library: UnlockedLibrary | null): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  useEffect(() => {
    if (library === null) return;
    let cancelled = false;
    void Promise.all([loadMeetingManifests(library), loadTagList(library), loadMeetingJobs()]).then(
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

type Details = {
  /** Each meeting's summary and tags, by id, for those read so far. */
  byId: ReadonlyMap<string, MeetingDetails>;
  /** The last read failed; nothing more is asked for until `retry`. */
  failed: boolean;
  retry: () => void;
};

/**
 * The summaries and tags of the meetings `wanted` names, read as they are
 * wanted, at most a batch at a time, and kept for the life of the page.
 */
function useMeetingDetails(library: UnlockedLibrary | null, wanted: string[]): Details {
  const [byId, setById] = useState<ReadonlyMap<string, MeetingDetails>>(new Map());
  const [failed, setFailed] = useState(false);
  const next = wanted.filter((id) => !byId.has(id)).slice(0, BATCH_MAX_MEETINGS);
  // A string, so the read starts once per set of ids, not once per render.
  const key = next.join(',');
  useEffect(() => {
    if (library === null || key === '' || failed) return;
    let cancelled = false;
    void loadMeetingDetails(library, key.split(',')).then((read) => {
      if (cancelled) return;
      if (read === null) setFailed(true);
      else setById((prev) => new Map([...prev, ...read]));
    });
    return () => {
      cancelled = true;
    };
  }, [library, key, failed]);
  const retry = useCallback(() => setFailed(false), []);
  return { byId, failed, retry };
}

type MeetingListProps = {
  loaded: Extract<Loaded, { status: 'loaded' }>;
  /** The meetings with what is known of their details, in list order. */
  entries: MeetingListEntry[];
  details: Details;
  filter: MeetingFilter;
  /** How many of the matching meetings to show. */
  limit: number;
  onShowMore: () => void;
};

const MeetingList = ({ loaded, entries, details, filter, limit, onShowMore }: MeetingListProps) => {
  const found = useMemo(
    () => filterMeetings(entries, filter, loaded.tagList, loaded.reprocessing),
    [entries, filter, loaded]
  );

  if (loaded.meetings.length === 0) {
    return (
      <EmptyState title="No meetings yet">Meetings recorded on your Macs show up here.</EmptyState>
    );
  }
  // A search through summaries and tags waits for every meeting's.
  const searching = readsDetails(filter) && loaded.meetings.some((m) => !details.byId.has(m.id));
  if (searching) {
    return details.failed ? (
      <EmptyState danger title="Couldn't search meetings">
        Check your connection and reload.
      </EmptyState>
    ) : (
      <LoadingState />
    );
  }
  if (found.length === 0) {
    return (
      <EmptyState title="No meetings match your search">
        Search looks through titles, summaries, tags and attendees.
      </EmptyState>
    );
  }
  // Rows wait for their summary and tags, so the list grows without shifting.
  const page = found.slice(0, limit);
  const ready = page.findIndex((m) => !details.byId.has(m.id));
  const shown = ready === -1 ? page : page.slice(0, ready);
  if (shown.length === 0 && !details.failed) return <LoadingState />;
  // Read once per load: every heading is a claim about "now".
  const clock = { now: loaded.now };
  return (
    <Space direction="vertical" gap="xxxl">
      {sections(shown, clock).map((section) => (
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
      <ListEnd
        hasMore={shown.length < found.length}
        loading={shown.length < page.length && !details.failed}
        failed={details.failed}
        onLoadMore={details.failed ? details.retry : onShowMore}
        what="older meetings"
      />
    </Space>
  );
};

/**
 * The landing page (web library design §3): every meeting, newest first,
 * grouped the way the Mac's sidebar groups them, with a search at the top
 * that narrows it by words, tags and attendees. Every manifest is read up
 * front, as only this tab can sort them; the rows' summaries and tags are
 * read a page at a time as the end of the list scrolls near, and all of them
 * once the search is used. Locked, it asks for the password instead;
 * everything is decrypted here, in this tab's memory.
 */
export const MeetingsPage = () => {
  const { state } = useLibraryKey();
  const library = state.status === 'unlocked' ? state.library : null;
  const loaded = useMeetingList(library);
  // In the address, so going back to the list from a meeting keeps the search.
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => filterFromParams(params), [params]);
  const setFilter = (next: MeetingFilter) => setParams(filterToParams(next), { replace: true });

  // How many matches to show, for the filter it was counted under: a new
  // search starts again from the first page.
  const filterKey = params.toString();
  const [shown, setShown] = useState({ filterKey, limit: PAGE_SIZE });
  const limit = shown.filterKey === filterKey ? shown.limit : PAGE_SIZE;
  const showMore = useCallback(
    () => setShown({ filterKey, limit: limit + PAGE_SIZE }),
    [filterKey, limit]
  );
  // Once the search is touched, every meeting's tags feed its suggestions.
  const [searchUsed, setSearchUsed] = useState(false);

  const meetings = loaded.status === 'loaded' ? loaded.meetings : NO_MEETINGS;
  const wantAll = searchUsed || readsDetails(filter);
  // Without a search through details, the filter reads manifests only, so
  // the rows it would show are known before their details are.
  const visible = useMemo(
    () =>
      wantAll || loaded.status !== 'loaded'
        ? meetings
        : filterMeetings(
            meetings.map((m) => ({ ...m, ...NO_DETAILS })),
            filter,
            loaded.tagList,
            loaded.reprocessing
          ).slice(0, limit),
    [wantAll, loaded, meetings, filter, limit]
  );
  const details = useMeetingDetails(
    library,
    useMemo(() => visible.map((m) => m.id), [visible])
  );
  const entries = useMemo(
    () => meetings.map((m) => ({ ...m, ...(details.byId.get(m.id) ?? NO_DETAILS) })),
    [meetings, details.byId]
  );

  const search = state.status === 'unlocked' && (
    <MeetingSearchBar
      meetings={entries}
      tagList={loaded.status === 'loaded' ? loaded.tagList : STARTER_TAG_LIST}
      reprocessing={loaded.status === 'loaded' ? loaded.reprocessing : NO_REPROCESSING}
      filter={filter}
      onChange={setFilter}
      onFocus={() => setSearchUsed(true)}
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
      {state.status === 'checking' && <LoadingState />}
      {state.status === 'unreachable' && <UnreachableState />}
      {state.status === 'unlocked' && loaded.status === 'loading' && <LoadingState />}
      {state.status === 'unlocked' && loaded.status === 'failed' && (
        <EmptyState danger title="Couldn't load meetings">
          Check your connection and reload.
        </EmptyState>
      )}
      {state.status === 'unlocked' && loaded.status === 'loaded' && (
        <MeetingList
          loaded={loaded}
          entries={entries}
          details={details}
          filter={filter}
          limit={limit}
          onShowMore={showMore}
        />
      )}
    </Page>
  );
};
