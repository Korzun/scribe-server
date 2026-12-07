import { randomUUID } from 'crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { blobAad, seal } from '../crypto/seal';
import { DEVICE_ACTIVITY_RETENTION_MS } from '../services/device-activity';
import { createHarness, type Harness } from '../test-support/harness';
import { createOwner, VaultClient, writeSetupCode, type Owner } from '../test-support/vault-client';

vi.mock('../logger');

const DAY = 24 * 60 * 60 * 1000;

/** The activity endpoint's body; the shared `ClientBody` types the assistant one. */
type Activity = {
  changes: Array<{ seq: number; kind: string; meetingId: string | null; deleted: boolean }>;
  jobs: unknown[];
  nextCursor: number | null;
};
const activity = async (
  id: string,
  query: { before?: number | string; limit?: number | string } = {}
) => {
  const res = await client.deviceActivity(owner.deviceToken, id, query);
  return { status: res.status, body: res.body as unknown as Activity };
};

let h: Harness;
let client: VaultClient;
let owner: Owner;
let second: { token: string; id: string };
beforeAll(async () => {
  h = await createHarness();
  client = new VaultClient(h.app);
  writeSetupCode(h.dataDir, 'test-setup-code');
  owner = await createOwner(client, { setupCode: 'test-setup-code', name: 'First Mac' });
  const res = await client.enrol({
    password: owner.password,
    secretKey: owner.secretKey,
    name: 'Second Mac',
  });
  second = { token: res.body.deviceToken!, id: res.body.deviceId! };
}, 60_000);
afterAll(async () => {
  await h.close();
});

/** Writes one sealed meeting blob as `token`'s Mac, a second after the last. */
async function write(token: string, meetingId: string, kind: string, revision = 1) {
  h.now.value += 1000;
  const bytes = seal(
    owner.libraryKey,
    Buffer.from(kind),
    blobAad(owner.libraryId, meetingId, kind, revision)
  );
  const res = await client.putMeetingBlob({
    token,
    meetingId,
    kind,
    bytes,
    ifMatch: revision === 1 ? null : revision - 1,
  });
  expect(res.status).toBeLessThan(300);
}

describe('GET /api/v1/devices/:id/activity', () => {
  it("lists only that Mac's writes, newest first, paged by seq", async () => {
    const mine = randomUUID();
    const theirs = randomUUID();
    await write(second.token, mine, 'manifest');
    await write(second.token, mine, 'transcript');
    await write(owner.deviceToken, theirs, 'manifest');
    await write(second.token, mine, 'tags');

    const first = await activity(second.id, { limit: 2 });
    expect(first.status).toBe(200);
    expect(first.body.changes.map((c) => c.kind)).toEqual(['tags', 'transcript']);
    expect(first.body.changes[0]).toEqual({
      seq: expect.any(Number),
      meetingId: mine,
      kind: 'tags',
      revision: 1,
      size: expect.any(Number),
      deleted: false,
      at: h.now.value,
    });
    expect(first.body.nextCursor).toBe(first.body.changes[1]!.seq);

    const next = await activity(second.id, {
      before: first.body.nextCursor ?? undefined,
      limit: 2,
    });
    expect(next.body.changes.map((c) => c.kind)).toEqual(['manifest']);
    expect(next.body.nextCursor).toBeNull();
    expect(next.body.jobs).toEqual([]);
  });

  it('includes deletions and the jobs the Mac finished', async () => {
    const id = randomUUID();
    await write(second.token, id, 'manifest');
    expect(
      (await client.enqueueJob(owner.deviceToken, { meetingId: id, reason: 'new model' })).status
    ).toBe(201);
    const claimed = await client.claimJob(second.token);
    expect(claimed.status).toBe(200);
    const jobId = claimed.body.job!.id;
    h.now.value += 1000;
    expect((await client.completeJob(second.token, jobId, { outcome: 'ok' })).status).toBe(200);
    expect((await client.deleteMeeting(second.token, id)).status).toBe(204);

    const res = await activity(second.id);
    expect(res.body.changes[0]).toMatchObject({ meetingId: id, deleted: true });
    expect(res.body.jobs).toEqual([
      { id: jobId, meetingId: id, outcome: 'ok', finishedAt: h.now.value },
    ]);
  });

  it('reaches back 90 days only', async () => {
    const old = randomUUID();
    await write(second.token, old, 'manifest');
    const before = (await activity(second.id)).body.changes.length;
    h.now.value += DEVICE_ACTIVITY_RETENTION_MS + DAY;
    const after = await activity(second.id);
    expect(before).toBeGreaterThan(0);
    expect(after.body.changes).toEqual([]);
  });

  it('is 404 for an unknown Mac and 400 for a malformed cursor', async () => {
    expect((await client.deviceActivity(owner.deviceToken, 'nope')).status).toBe(404);
    for (const before of ['0', '-1', 'x', '1.5']) {
      expect((await client.deviceActivity(owner.deviceToken, second.id, { before })).status).toBe(
        400
      );
    }
    expect((await client.deviceActivity(owner.deviceToken, second.id, { limit: '0' })).status).toBe(
      400
    );
  });
});

describe('GET /api/v1/devices', () => {
  it("counts each Mac's changes this week and in 90 days", async () => {
    const id = randomUUID();
    await write(second.token, id, 'manifest');
    h.now.value += 8 * DAY;
    await write(second.token, id, 'tags');

    const res = await client.devices(owner.deviceToken);
    const mac = res.body.devices!.find((d: { id: string }) => d.id === second.id);
    expect(mac).toMatchObject({ changesThisWeek: 1, changesIn90Days: 2 });
  });

  it('forgets a Mac revoked more than 90 days ago', async () => {
    const res = await client.enrol({
      password: owner.password,
      secretKey: owner.secretKey,
      name: 'Old Mac',
    });
    const id = res.body.deviceId!;
    expect((await client.revokeDevice(owner.deviceToken, id)).status).toBe(204);
    const listed = async () =>
      (await client.devices(owner.deviceToken)).body.devices!.some(
        (d: { id: string }) => d.id === id
      );

    h.now.value += DEVICE_ACTIVITY_RETENTION_MS - DAY;
    expect(await listed()).toBe(true);
    h.now.value += 2 * DAY;
    expect(await listed()).toBe(false);
    expect((await client.deviceActivity(owner.deviceToken, id)).status).toBe(404);
  });
});
