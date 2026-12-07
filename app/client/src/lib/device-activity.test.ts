import { describe, expect, it } from 'vitest';

import {
  describeEntry,
  entrySize,
  foldActivity,
  FOLD_GAP_MS,
  type DeviceChange,
} from './device-activity';

let seq = 1000;
const write = (over: Partial<DeviceChange>): DeviceChange => ({
  seq: seq--,
  meetingId: 'm1',
  kind: 'manifest',
  revision: 1,
  size: 100,
  deleted: false,
  at: 1_000_000,
  ...over,
});

describe('foldActivity', () => {
  it('folds a recording into one Added entry', () => {
    const at = 1_000_000;
    const entries = foldActivity(
      [
        write({ kind: 'summary', at: at + 3000 }),
        write({ kind: 'transcript', at: at + 2000 }),
        write({ kind: 'manifest', at }),
      ],
      []
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'added', meetingId: 'm1', at: at + 3000 });
    expect(describeEntry(entries[0]!, 'Weekly sync')).toBe('Added “Weekly sync”');
    expect(entrySize(entries[0]!)).toBe(300);
  });

  it('splits on another meeting or a long gap', () => {
    const at = 1_000_000;
    const entries = foldActivity(
      [
        write({ kind: 'tags', revision: 2, at: at + FOLD_GAP_MS + 2000 }),
        write({ kind: 'tags', revision: 1, meetingId: 'm2', at: at + 1000 }),
        write({ kind: 'summary', revision: 3, at }),
      ],
      []
    );
    expect(entries.map((e) => e.meetingId)).toEqual(['m1', 'm2', 'm1']);
  });

  it('names updates, audio, deletions and library writes', () => {
    const [updated] = foldActivity(
      [write({ kind: 'summary', revision: 2 }), write({ kind: 'tags', revision: 4 })],
      []
    );
    expect(describeEntry(updated!, 'Weekly sync')).toBe('Updated “Weekly sync”: tags, summary');

    const [audio] = foldActivity([write({ kind: 'audio-mic', size: 5_000_000 })], []);
    expect(describeEntry(audio!, null)).toBe('Uploaded audio for a meeting');

    const [gone] = foldActivity([write({ kind: 'manifest', deleted: true, size: null })], []);
    expect(describeEntry(gone!, null)).toBe('Deleted a meeting');

    const [library] = foldActivity(
      [
        write({ meetingId: null, kind: 'voice/a' }),
        write({ meetingId: null, kind: 'voice/b' }),
        write({ meetingId: null, kind: 'tag-list' }),
      ],
      []
    );
    expect(describeEntry(library!, null)).toBe('Updated the tag list and 2 voices');

    const [removed] = foldActivity(
      [write({ meetingId: null, kind: 'voice/a', deleted: true })],
      []
    );
    expect(describeEntry(removed!, null)).toBe('Removed a voice');
  });

  it('places jobs among the writes by time', () => {
    const entries = foldActivity(
      [write({ kind: 'tags', revision: 2, at: 3000 }), write({ meetingId: 'm9', at: 1000 })],
      [{ id: 'j1', meetingId: 'm1', outcome: 'failed', finishedAt: 2000 }]
    );
    expect(entries.map((e) => e.kind)).toEqual(['updated', 'reprocessed', 'added']);
    expect(entries[1]).toMatchObject({ key: 'jj1', outcome: 'failed' });
    expect(describeEntry(entries[1]!, 'Weekly sync')).toBe('Reprocessed “Weekly sync”');
  });
});
