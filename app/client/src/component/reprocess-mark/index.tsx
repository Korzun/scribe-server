import { Text } from '@korzun/design/component';
import { RefreshAlertIcon, RefreshIcon } from '@korzun/design/icon/outline';

import { reprocessState, type Job, type ReprocessState } from '~/lib/dashboard';
import { formatRelative } from '~/lib/format';

import { StatusTip } from '../status-tip';
import { useStyle } from './style';

export const REPROCESS_LABEL: Record<ReprocessState, string> = {
  waiting: 'Waiting to reprocess',
  running: 'Reprocessing',
  failed: 'Reprocessing failed',
};

/** A Mac's note as a sentence: its own words, ending in a full stop. */
const sentence = (note: string) => note.trim().replace(/[.!?]?$/, '.');

/** What the tip says about a job, past its one-word status. */
export const reprocessDetail = (job: Job, now: number): string => {
  const asked = `Asked ${formatRelative(job.createdAt, now)} (${job.reason}).`;
  switch (reprocessState(job, now)) {
    case 'waiting':
      return `${asked} A Mac picks it up the next time Scribe is open on one.`;
    case 'running':
      return `${asked} A Mac started on it ${formatRelative(job.startedAt, now)}.`;
    case 'failed':
      return job.outcome === 'lapsed'
        ? `${asked} No Mac finished it after ${job.attempts} tries, so the vault gave up. The meeting is unchanged.`
        : `${asked} The Mac reported it failed${job.note ? `: ${sentence(job.note)}` : '.'} The meeting is unchanged.`;
    default:
      return asked;
  }
};

export type ReprocessMarkProps = {
  job: Job;
  now: number;
};

/**
 * Where a meeting's reprocessing stands, as an icon before its title: a
 * refresh arrow, turning and blue while a Mac runs it and still and grey
 * while it waits, or the refresh alert in red once it failed. Nothing once it
 * succeeded. Hovering it, focusing it or tapping it says more. It is sized to
 * the text around it, so it goes inside the title's own element.
 */
export const ReprocessMark = ({ job, now }: ReprocessMarkProps) => {
  const styles = useStyle();
  const state = reprocessState(job, now);
  if (state === null) return null;
  return (
    <StatusTip title={REPROCESS_LABEL[state]} detail={reprocessDetail(job, now)}>
      {state === 'failed' ? (
        <Text tone="danger">
          <RefreshAlertIcon aria-hidden className={styles.mark} />
        </Text>
      ) : (
        <Text tone={state === 'running' ? 'brand' : 'muted'}>
          <RefreshIcon
            aria-hidden
            className={state === 'running' ? `${styles.mark} ${styles.spinning}` : styles.mark}
          />
        </Text>
      )}
    </StatusTip>
  );
};
