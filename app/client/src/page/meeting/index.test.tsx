import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { blobAad, seal } from '~/lib/seal';
import { renderWithProviders } from '~/test-utils';

import { MeetingPage } from './index';

const library = { libraryId: 'lib', libraryKey: new Uint8Array(32).fill(5) };
const unlocked = { state: { status: 'unlocked' as const, library } };
const enc = new TextEncoder();

const me = { stream: 'microphone', cluster: 'a' };
const them = { stream: 'system', cluster: 'b' };
const line = (speaker: object, start: number, end: number, text: string, extra = {}) => ({
  speaker,
  start,
  end,
  text,
  speakerConfidence: 0.9,
  overlapped: false,
  ...extra,
});

let blobs: Record<string, unknown>;
beforeEach(() => {
  blobs = {
    manifest: {
      meetingID: 'm1',
      title: 'Design review',
      startedAt: '2026-12-03T19:15:00Z',
      duration: 600,
    },
    transcript: {
      meetingID: 'm1',
      speakers: [
        { ref: me, label: 'Room 1' },
        { ref: them, label: 'Remote 1' },
      ],
      utterances: [
        line(me, 0, 10, 'Shall we start?'),
        line(them, 12, 20, 'Yes, the timeline first.'),
        line(me, 200, 210, 'Back after the break.'),
        line(them, 211, 215, 'mumble', { overlapped: true, textConfidence: 0.1 }),
        line(me, 220, 230, 'Low confidence line', { speakerConfidence: 0.2 }),
      ],
    },
    labels: { entries: [{ ref: me, name: 'Simon' }] },
    tags: { applied: [{ tagID: 'starter-work', origin: 'auto' }], taggerVersion: 1 },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const kind = /\/api\/v1\/meetings\/m1\/blobs\/(\w+)$/.exec(path)?.[1];
      const value = kind === undefined ? undefined : blobs[kind];
      if (value === undefined) return new Response('{}', { status: 404 });
      const bytes = await seal(
        library.libraryKey,
        enc.encode(JSON.stringify(value)),
        blobAad('lib', 'm1', kind!, 3)
      );
      return new Response(new Uint8Array(bytes), { status: 200, headers: { ETag: '"3"' } });
    })
  );
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});
afterEach(() => vi.unstubAllGlobals());

const renderAt = (url: string) =>
  renderWithProviders(
    <Routes>
      <Route path="/meetings/:id" element={<MeetingPage />} />
    </Routes>,
    { libraryKey: unlocked, initialEntries: [url] }
  );

describe('MeetingPage', () => {
  it('shows the meeting: title, tags, speakers, and the transcript with its markers', async () => {
    renderAt('/meetings/m1');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Design review' })
    ).toBeInTheDocument();
    expect(screen.getByText('Work')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 speakers · 1 unidentified' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Position in the meeting' })).toBeInTheDocument();

    expect(screen.getAllByText('Simon')).toHaveLength(2);
    expect(screen.getAllByText('Remote 1')).toHaveLength(2);
    expect(screen.getByText('3 min of silence')).toBeInTheDocument();
    expect(screen.getByText('[crosstalk]')).toBeInTheDocument();
    expect(screen.getByText('Simon (?)')).toBeInTheDocument();
    expect(screen.getByText('00:12')).toBeInTheDocument();
  });

  it('opens the speaker roster, with where each name came from', async () => {
    renderAt('/meetings/m1');
    await userEvent.click(
      await screen.findByRole('button', { name: '2 speakers · 1 unidentified' })
    );
    const roster = await screen.findByRole('dialog', { name: 'Speakers' });
    expect(within(roster).getByText('Named by you')).toBeInTheDocument();
    expect(within(roster).getByText('Unidentified')).toBeInTheDocument();
    expect(within(roster).getByText('3 lines')).toBeInTheDocument();
  });

  it('scrubbing does not start a text selection', async () => {
    renderAt('/meetings/m1');
    const slider = await screen.findByRole('slider', { name: 'Position in the meeting' });
    // fireEvent returns false when a handler prevented the default.
    expect(fireEvent.pointerDown(slider, { clientX: 0, pointerId: 1 })).toBe(false);
    expect(slider).toHaveFocus();
  });

  it('shows the speaker lanes on request', async () => {
    renderAt('/meetings/m1');
    await userEvent.click(await screen.findByRole('button', { name: 'Speakers' }));
    expect(screen.getByRole('button', { name: 'Hide speakers' })).toBeInTheDocument();
    expect(screen.getByText(/30sec · 71%/)).toBeInTheDocument();
  });

  it('marks the line a link points at', async () => {
    renderAt('/meetings/m1?utterance=1');
    await screen.findByText('Yes, the timeline first.');
    expect(document.querySelector('[data-line="1"]')!.className).toMatch(/highlighted/);
    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('says so when the meeting does not exist', async () => {
    blobs = {};
    renderAt('/meetings/m1');
    expect(await screen.findByText('Meeting not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All meetings' })).toHaveAttribute('href', '/');
  });
});
