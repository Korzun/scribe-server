import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { IDLE_LOCK_MS } from '../services/browser-session';
import { signAccessToken } from '../services/jwt';
import { createHarness, HARNESS_JWT_SECRET, type Harness } from '../test-support/harness';
import { createOwner, VaultClient, writeSetupCode, type Owner } from '../test-support/vault-client';

vi.mock('../logger');

// The unlock bundle (web library design §1): stored per browser session,
// released only to that session within the idle hour, gone on lock, sign-out
// and password change.

let h: Harness;
let owner: Owner;
beforeAll(async () => {
  h = await createHarness();
  writeSetupCode(h.dataDir, 'test-setup-code');
  owner = await createOwner(new VaultClient(h.app), { setupCode: 'test-setup-code' });
}, 60_000);
afterAll(async () => {
  await h.close();
});

// 30 min apart, so sign-ins never share a rate-limit window.
let window = 0;
const freshWindow = () => {
  window += 1;
  h.now.value = 1_700_000_000_000 + window * 30 * 60_000 * 4;
};

const signedIn = async () => {
  freshWindow();
  const client = new VaultClient(h.app);
  const res = await client.login({ password: owner.password, secretKey: owner.secretKey });
  expect(res.status).toBe(200);
  return client;
};

// Moves the fake clock the way a browser lives through time: the access token
// (15 min) is renewed in the background, which is not owner activity.
const advance = async (client: VaultClient, ms: number) => {
  h.now.value += ms;
  expect((await client.refresh()).status).toBe(200);
};

const BUNDLE = Buffer.alloc(65, 7).toString('base64');
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const putBundle = (token: string, bundle = BUNDLE) =>
  request(h.app).put('/api/v1/session/unlock').set(bearer(token)).send({ bundle });
const getBundle = (token: string) =>
  request(h.app).get('/api/v1/session/unlock').set(bearer(token));
const activity = (token: string) =>
  request(h.app).post('/api/v1/session/activity').set(bearer(token));

describe('unlock bundle', () => {
  it('is stored for the session and handed back, uncached', async () => {
    const client = await signedIn();
    expect((await putBundle(client.asSession())).status).toBe(204);
    const res = await getBundle(client.asSession());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ bundle: BUNDLE });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('survives refresh-token rotation, which keeps the session', async () => {
    const client = await signedIn();
    await putBundle(client.asSession());
    expect((await client.refresh()).status).toBe(200);
    expect((await getBundle(client.asSession())).body).toEqual({ bundle: BUNDLE });
  });

  it('is not handed to another browser session', async () => {
    const a = await signedIn();
    await putBundle(a.asSession());
    const b = await signedIn();
    expect((await getBundle(b.asSession())).status).toBe(404);
  });

  it('is never handed to a device token or a token from before sessions', async () => {
    const client = await signedIn();
    await putBundle(client.asSession());
    expect((await getBundle(owner.deviceToken)).status).toBe(403);
    const old = signAccessToken(HARNESS_JWT_SECRET, { owner: true }, h.now.value / 1000);
    expect((await getBundle(old)).status).toBe(403);
    expect((await putBundle(owner.deviceToken)).status).toBe(403);
  });

  it('locks after an hour without activity, and stays deleted', async () => {
    const client = await signedIn();
    await putBundle(client.asSession());
    await advance(client, IDLE_LOCK_MS - 1);
    expect((await getBundle(client.asSession())).status).toBe(200);
    await advance(client, 1);
    expect((await getBundle(client.asSession())).status).toBe(404);
    // Activity afterwards cannot bring it back.
    expect((await activity(client.asSession())).status).toBe(204);
    expect((await getBundle(client.asSession())).status).toBe(404);
  });

  it('activity moves the idle hour; a token refresh does not', async () => {
    const client = await signedIn();
    await putBundle(client.asSession());
    await advance(client, IDLE_LOCK_MS - 60_000);
    expect((await activity(client.asSession())).status).toBe(204);
    await advance(client, IDLE_LOCK_MS - 60_000);
    expect((await getBundle(client.asSession())).status).toBe(200);
    await advance(client, 60_001);
    expect((await getBundle(client.asSession())).status).toBe(404);
  });

  it('Lock deletes it but keeps the browser signed in', async () => {
    const client = await signedIn();
    await putBundle(client.asSession());
    const res = await request(h.app)
      .delete('/api/v1/session/unlock')
      .set(bearer(client.asSession()));
    expect(res.status).toBe(204);
    expect((await getBundle(client.asSession())).status).toBe(404);
    expect((await client.refresh()).status).toBe(200);
  });

  it('sign-out ends the session: the bundle and every token of it go', async () => {
    const client = await signedIn();
    const token = client.asSession();
    await putBundle(token);
    const cookie = client.refreshCookie;
    expect((await client.logout()).status).toBe(204);
    expect((await getBundle(token)).status).toBe(404);
    expect(await h.prisma.unlockBundle.count()).toBe(0);
    expect((await client.refresh(cookie)).status).toBe(401);
  });

  it('refuses a malformed bundle', async () => {
    const client = await signedIn();
    expect((await putBundle(client.asSession(), 'not base64!')).status).toBe(400);
    expect((await putBundle(client.asSession(), Buffer.alloc(10).toString('base64'))).status).toBe(
      400
    );
  });

  // Last: it changes the shared owner's password.
  it('a password change signs every browser out and deletes every bundle', async () => {
    const client = await signedIn();
    await putBundle(client.asSession());
    const res = await client.changePassword({
      token: client.asSession(),
      password: owner.password,
      newPassword: 'a different password',
      secretKey: owner.secretKey,
    });
    expect(res.status).toBe(204);
    owner.password = 'a different password';
    expect(await h.prisma.unlockBundle.count()).toBe(0);
    expect(await h.prisma.browserSession.count()).toBe(0);
    expect((await client.refresh()).status).toBe(401);
  });
});
