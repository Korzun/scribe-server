/**
 * Reading the library in the browser (web library design §2), the twin of
 * the server's `mcp/library-reader.ts`: fetch ciphertext, open it under the
 * AAD the Mac sealed it with, parse the JSON. A blob that does not open (a
 * wrong key, a tampered byte, bad JSON) reads as absent, so one bad file
 * hides one artifact rather than the library.
 *
 * Plaintext stays in memory: nothing here writes to any browser storage.
 */
import { api, apiBlob, type ApiResult } from './api';
import {
  STARTER_TAG_LIST,
  type Manifest,
  type MeetingSummaryFile,
  type MeetingTagsFile,
  type SpeakerLabelsFile,
  type TagListFile,
  type Transcript,
} from './artifacts';
import { fromBase64 } from './bytes';
import type { UnlockedLibrary } from './library-unlock';
import { blobAad, open } from './seal';

const LIBRARY_SCOPE = 'library';
const decoder = new TextDecoder();

/** Opens and parses one blob; null for anything that does not. */
async function openJson<T>(
  { libraryId, libraryKey }: UnlockedLibrary,
  scope: string,
  kind: string,
  revision: number,
  bytes: Uint8Array
): Promise<T | null> {
  try {
    const plain = await open(libraryKey, bytes, blobAad(libraryId, scope, kind, revision));
    return JSON.parse(decoder.decode(plain)) as T;
  } catch {
    return null;
  }
}

/**
 * A manifest the list can place: a title and a start it can read. Scribe
 * always writes both; anything else (a test blob, a foreign file) is left
 * out rather than shown as "Invalid Date".
 */
const isManifest = (m: Manifest | null): m is Manifest =>
  m !== null &&
  typeof m.title === 'string' &&
  typeof m.startedAt === 'string' &&
  !Number.isNaN(Date.parse(m.startedAt)) &&
  typeof m.duration === 'number';

/** One meeting as the list shows it. */
export type MeetingListEntry = {
  id: string;
  manifest: Manifest;
  summary: MeetingSummaryFile | null;
  tags: MeetingTagsFile | null;
};

type BatchPage = {
  meetings: Array<{ id: string; blobs: Array<{ kind: string; revision: number; data: string }> }>;
  nextAfter: string | null;
};

/**
 * Every live meeting with a manifest that opens, in vault order (the caller
 * sorts: only it can read the dates). Null when the vault could not be read.
 */
export async function loadMeetingList(
  library: UnlockedLibrary
): Promise<MeetingListEntry[] | null> {
  const out: MeetingListEntry[] = [];
  let after: string | null = null;
  do {
    const res: ApiResult<BatchPage> = await api<BatchPage>('/api/v1/meetings/blobs', {
      method: 'POST',
      body: JSON.stringify({ kinds: ['manifest', 'summary', 'tags'], ...(after ? { after } : {}) }),
    });
    if (!res.ok) return null;
    const opened = await Promise.all(
      res.body.meetings.map(async ({ id, blobs }) => {
        const read = <T>(kind: string) => {
          const blob = blobs.find((b) => b.kind === kind);
          return blob === undefined
            ? Promise.resolve(null)
            : openJson<T>(library, id, kind, blob.revision, fromBase64(blob.data));
        };
        const [manifest, summary, tags] = await Promise.all([
          read<Manifest>('manifest'),
          read<MeetingSummaryFile>('summary'),
          read<MeetingTagsFile>('tags'),
        ]);
        return isManifest(manifest) ? { id, manifest, summary, tags } : null;
      })
    );
    for (const entry of opened) if (entry !== null) out.push(entry);
    after = res.body.nextAfter;
  } while (after !== null);
  return out;
}

/**
 * Every live meeting's title by id, for naming meetings a log refers to.
 * Manifests only, a page at a time; null when the vault could not be read.
 */
export async function loadMeetingTitles(
  library: UnlockedLibrary
): Promise<Map<string, string> | null> {
  const titles = new Map<string, string>();
  let after: string | null = null;
  do {
    const res: ApiResult<BatchPage> = await api<BatchPage>('/api/v1/meetings/blobs', {
      method: 'POST',
      body: JSON.stringify({ kinds: ['manifest'], ...(after ? { after } : {}) }),
    });
    if (!res.ok) return null;
    await Promise.all(
      res.body.meetings.map(async ({ id, blobs }) => {
        const blob = blobs.find((b) => b.kind === 'manifest');
        if (blob === undefined) return;
        const manifest = await openJson<Manifest>(
          library,
          id,
          'manifest',
          blob.revision,
          fromBase64(blob.data)
        );
        if (typeof manifest?.title === 'string') titles.set(id, manifest.title);
      })
    );
    after = res.body.nextAfter;
  } while (after !== null);
  return titles;
}

/** The library's tag list, or Scribe's starter list before the owner has one. */
export async function loadTagList(library: UnlockedLibrary): Promise<TagListFile> {
  const res = await apiBlob(`/api/v1/library/blobs/tag-list`);
  if (!res.ok) return STARTER_TAG_LIST;
  return (
    (await openJson<TagListFile>(library, LIBRARY_SCOPE, 'tag-list', res.revision, res.bytes)) ??
    STARTER_TAG_LIST
  );
}

/** One meeting artifact by kind, or null when it is missing or does not open. */
async function loadMeetingBlob<T>(
  library: UnlockedLibrary,
  meetingId: string,
  kind: string
): Promise<T | null> {
  const res = await apiBlob(`/api/v1/meetings/${meetingId}/blobs/${kind}`);
  if (!res.ok) return null;
  return openJson<T>(library, meetingId, kind, res.revision, res.bytes);
}

/** Everything the meeting page shows. Null manifest: no such meeting (or not readable). */
export type MeetingDetail = {
  manifest: Manifest | null;
  transcript: Transcript | null;
  labels: SpeakerLabelsFile | null;
  summary: MeetingSummaryFile | null;
  tags: MeetingTagsFile | null;
};

export async function loadMeeting(
  library: UnlockedLibrary,
  meetingId: string
): Promise<MeetingDetail> {
  const [manifest, transcript, labels, summary, tags] = await Promise.all([
    loadMeetingBlob<Manifest>(library, meetingId, 'manifest'),
    loadMeetingBlob<Transcript>(library, meetingId, 'transcript'),
    loadMeetingBlob<SpeakerLabelsFile>(library, meetingId, 'labels'),
    loadMeetingBlob<MeetingSummaryFile>(library, meetingId, 'summary'),
    loadMeetingBlob<MeetingTagsFile>(library, meetingId, 'tags'),
  ]);
  return { manifest, transcript, labels, summary, tags };
}
