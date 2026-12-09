import { Card, EmptyState, Heading, Page, Space, Spinner, Text } from '@korzun/design/component';
import { Button } from '@korzun/design/control';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';

import {
  MeetingTimeline,
  ReprocessMark,
  SpeakerRoster,
  TagChips,
  TranscriptLine,
  UnlockCard,
} from '~/component';
import { orderedTags, sameRef, type SpeakerRef, type TagListFile } from '~/lib/artifacts';
import { loadMeetingJobs, type Job } from '~/lib/dashboard';
import { loadMeeting, loadTagList, type MeetingDetail } from '~/lib/library';
import type { UnlockedLibrary } from '~/lib/library-unlock';
import { overrun, when } from '~/lib/meeting-list';
import {
  applyLabels,
  roster,
  summaryDisplay,
  type RosterEntry,
  type SummaryDisplay,
} from '~/lib/meeting-view';
import { recallSecretKey } from '~/lib/secret-key-store';
import {
  positionAt,
  segments as layOut,
  speakerTimelines,
  screenWindows,
  type Range,
} from '~/lib/timeline-rendering';
import { renderTranscript, rowShowing } from '~/lib/transcript-rendering';
import { useLibraryKey } from '~/provider/library-key';
import { path } from '~/router';

import { useStyle } from './style';

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | {
      status: 'loaded';
      detail: MeetingDetail & { manifest: NonNullable<MeetingDetail['manifest']> };
      tagList: TagListFile;
      summary: SummaryDisplay;
      /** Its open or failed reprocessing job, if any. */
      job: Job | undefined;
      now: Date;
    };

/** A gap or stray region on the bar narrower than this many pixels is noise. */
const NOISE_PX = 8;
/** How long a line a link points at stays marked. */
const HIGHLIGHT_MS = 2500;

/** Where a viewport edge falls through an element, 0 at its top to 1 at its bottom. */
const progress = (edge: number, box: { top: number; height: number }) =>
  box.height > 0 ? Math.min(Math.max((edge - box.top) / box.height, 0), 1) : 0;

type MeetingViewProps = {
  library: UnlockedLibrary;
  id: string;
  /** Told the meeting's title once it is read, for the tab. */
  onTitle: (title: string) => void;
};

const MeetingView = ({ library, id, onTitle }: MeetingViewProps) => {
  const styles = useStyle();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [searchParams] = useSearchParams();
  // The link whose mark has faded: the mark is derived, only its fading is state.
  const [faded, setFaded] = useState<string | null>(null);
  const [windows, setWindows] = useState<Range[]>([]);
  const timeline = useRef<HTMLDivElement>(null);
  const lineElements = useRef(new Map<number, HTMLDivElement>());

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadMeeting(library, id), loadTagList(library), loadMeetingJobs()]).then(
      async ([detail, tagList, jobs]) => {
        const { manifest } = detail;
        if (manifest === null) {
          if (!cancelled) setLoaded({ status: 'missing' });
          return;
        }
        const summary = await summaryDisplay(detail.summary, detail.transcript);
        if (cancelled) return;
        onTitle(manifest.title);
        setLoaded({
          status: 'loaded',
          detail: { ...detail, manifest },
          tagList,
          summary,
          job: jobs.get(id),
          now: new Date(),
        });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [library, id, onTitle]);

  const view = useMemo(() => {
    if (loaded.status !== 'loaded' || loaded.detail.transcript === null) return null;
    const labelled = applyLabels(loaded.detail.transcript, loaded.detail.labels);
    const rows = renderTranscript(labelled);
    const entries: RosterEntry[] = roster(labelled, loaded.detail.labels);
    return {
      rows,
      segments: layOut(rows),
      lanes: speakerTimelines(labelled),
      roster: entries,
      badgeOf: (ref: SpeakerRef) => entries.find((e) => sameRef(e.ref, ref))?.badge ?? 'generated',
      indexOf: (ref: SpeakerRef) => rows.find((r) => sameRef(r.ref, ref))?.speakerIndex,
    };
  }, [loaded]);

  /** The top of the part of the window the transcript shows in: under the stuck timeline. */
  const readingTop = useCallback(() => {
    const el = timeline.current;
    if (el === null) return 0;
    const stuckAt = Number.parseFloat(getComputedStyle(el).top) || 0;
    return Math.max(el.getBoundingClientRect().bottom, stuckAt + el.offsetHeight);
  }, []);

  // Which stretches of the meeting are on screen, for the bar's cursor.
  useEffect(() => {
    if (view === null) return;
    const pending = { frame: 0 };
    const measure = () => {
      pending.frame = 0;
      const top = timeline.current?.getBoundingClientRect().bottom ?? 0;
      const bottom = window.innerHeight;
      const width = timeline.current?.offsetWidth ?? 0;
      // Each line's box runs down to the next line's top, so the gap between
      // them (and any silence rule) is on screen as the quiet it stands for:
      // `screenWindows` maps it to the time up to the next line.
      const boxes = view.rows.map((row) =>
        lineElements.current.get(row.id)?.getBoundingClientRect()
      );
      const visible: Array<{ id: number; top: number; bottom: number }> = [];
      boxes.forEach((box, i) => {
        if (box === undefined) return;
        const end = boxes[i + 1]?.top ?? box.bottom;
        const span = { top: box.top, height: Math.max(end, box.bottom) - box.top };
        if (span.top + span.height > top && span.top < bottom) {
          visible.push({ id: i, top: progress(top, span), bottom: progress(bottom, span) });
        }
      });
      const noise = width > 0 ? NOISE_PX / width : 0;
      setWindows(screenWindows(view.rows, visible, noise, noise));
    };
    const schedule = () => {
      if (pending.frame === 0) pending.frame = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (pending.frame !== 0) cancelAnimationFrame(pending.frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [view]);

  /** Puts the point `within` of the way through line `lineId` at the top of the reading area. */
  const reveal = useCallback(
    (lineId: number, within: number) => {
      const el = lineElements.current.get(lineId);
      if (el === undefined) return;
      const box = el.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + box.top + within * box.height - readingTop() });
    },
    [readingTop]
  );

  const onScrub = useCallback(
    (fraction: number) => {
      if (view === null) return;
      const position = positionAt(fraction, view.segments);
      if (position !== null) reveal(position.segment.id, position.within);
    },
    [view, reveal]
  );

  // A link to one line (`?utterance=N`, the stored index) opens there, marked.
  const linked = searchParams.get('utterance');
  const linkedRow = view === null || linked === null ? null : rowShowing(Number(linked), view.rows);
  const highlighted = linked !== faded ? linkedRow : null;
  useEffect(() => {
    if (linkedRow === null) return;
    reveal(linkedRow, 0);
    const timer = setTimeout(() => setFaded(linked), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [linkedRow, linked, reveal]);

  if (loaded.status === 'loading') {
    return (
      <Space justify="center">
        <Spinner />
      </Space>
    );
  }
  if (loaded.status === 'missing') {
    return (
      <EmptyState title="Meeting not found">
        <Space direction="vertical" gap="md" align="center">
          <Text tone="muted">It may have been deleted, or it hasn't synced yet.</Text>
          <Button to={path.home()}>All meetings</Button>
        </Space>
      </EmptyState>
    );
  }

  const { manifest } = loaded.detail;
  const clock = { now: loaded.now };
  const late = overrun(manifest);
  const widest = view?.rows[view.rows.length - 1]?.timestamp ?? '00:00';

  return (
    <Space direction="vertical" gap="xl">
      {/* The meeting itself, in one card with no title, as Bookplate shows a book. */}
      <Card>
        <Space direction="vertical" gap="xl">
          <Space justify="between" align="start" gap="lg" wrap>
            <Space direction="vertical" gap="xs" className={styles.title}>
              <Heading level={1} size="xl" breakWords>
                {loaded.job !== undefined && (
                  <span className={styles.mark}>
                    <ReprocessMark job={loaded.job} now={loaded.now.getTime()} />
                  </span>
                )}
                {manifest.title}
              </Heading>
              <Text size="sm" tone="muted">
                {late === null ? when(manifest, clock) : `${when(manifest, clock)} · ${late}`}
              </Text>
              <TagChips
                tags={orderedTags(loaded.detail.tags, loaded.tagList)}
                list={loaded.tagList}
              />
            </Space>
            {view !== null && <SpeakerRoster entries={view.roster} indexOf={view.indexOf} />}
          </Space>
          {loaded.summary !== null && (
            <Text
              as="p"
              tone="secondary"
              className={
                loaded.summary.stale ? `${styles.summary} ${styles.stale}` : styles.summary
              }
              title={
                loaded.summary.stale ? 'Written before the transcript last changed' : undefined
              }
            >
              {loaded.summary.text}
            </Text>
          )}
        </Space>
      </Card>
      {view === null || view.rows.length === 0 ? (
        <EmptyState title="No transcript">This meeting has no transcript yet.</EmptyState>
      ) : (
        <>
          {view.segments.length > 0 && (
            <MeetingTimeline
              ref={timeline}
              segments={view.segments}
              lanes={view.lanes}
              duration={manifest.duration}
              windows={windows}
              onScrub={onScrub}
            />
          )}
          <Card title="Transcript">
            <Space direction="vertical" gap="sm">
              {view.rows.map((line) => (
                <TranscriptLine
                  key={line.id}
                  ref={(el) => {
                    if (el === null) lineElements.current.delete(line.id);
                    else lineElements.current.set(line.id, el);
                  }}
                  line={line}
                  widestTimestamp={widest}
                  badge={view.badgeOf(line.ref)}
                  highlighted={highlighted === line.id}
                />
              ))}
            </Space>
          </Card>
        </>
      )}
    </Space>
  );
};

/**
 * One meeting (web library design §4), after the Mac's library pane: the
 * title, when it was and any overrun, tags and the speaker tally; the
 * summary; the timeline, which stays in view and scrubs the transcript; and
 * the transcript itself. Read-only; decrypted in this tab's memory only.
 */
export const MeetingPage = () => {
  const { id = '' } = useParams();
  const { state } = useLibraryKey();
  const [title, setTitle] = useState<string | null>(null);
  return (
    <Page documentTitle={title ?? 'Meeting'} back={path.home()} backLabel="Meetings" bottomNav>
      {state.status === 'checking' && (
        <Space justify="center">
          <Spinner />
        </Space>
      )}
      {state.status === 'locked' && (
        <UnlockCard remembered={recallSecretKey()} reason={state.reason} />
      )}
      {state.status === 'unlocked' && (
        <MeetingView library={state.library} id={id} onTitle={setTitle} />
      )}
    </Page>
  );
};
