import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fromBase64, toBase64 } from './bytes';
import { memoryDeviceKeyStore } from './device-key';
import {
  parkLibraryKey,
  resumeUnlock,
  unlockWithKek,
  type UnlockedLibrary,
} from './library-unlock';
import { keyWrapAad, seal } from './seal';
import { makeJwt } from './test-jwt';
import { setToken } from './token';

// A fake vault: the unlock routes, keyed by the session in the bearer, and
// the password wrap. It stores only what it is sent, as the real one does.

const LIBRARY_ID = 'lib-1';
const libraryKey = new Uint8Array(32).fill(9);
const kek = new Uint8Array(32).fill(4);
let passwordWrap: Uint8Array;
let bundles: Map<string, string>;

const tokenFor = (sid: string) =>
  makeJwt({ owner: true, sid, exp: Math.floor(Date.now() / 1000) + 900 });
const sidOf = (auth: string | null) =>
  auth === null
    ? null
    : (
        JSON.parse(atob(auth.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as {
          sid: string;
        }
      ).sid;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  passwordWrap = await seal(kek, libraryKey, keyWrapAad(LIBRARY_ID, 'password'));
  bundles = new Map();
  setToken(tokenFor('s1'));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const sid = sidOf(new Headers(init?.headers).get('Authorization')?.slice(7) ?? null);
      if (path === '/api/v1/library') {
        return json(200, { id: LIBRARY_ID, passwordWrap: toBase64(passwordWrap) });
      }
      if (path === '/api/v1/session/unlock' && sid !== null) {
        if (method === 'PUT') {
          bundles.set(sid, (JSON.parse(init!.body as string) as { bundle: string }).bundle);
          return new Response(null, { status: 204 });
        }
        if (method === 'DELETE') {
          bundles.delete(sid);
          return new Response(null, { status: 204 });
        }
        const bundle = bundles.get(sid);
        return bundle === undefined ? json(404, { error: 'Locked' }) : json(200, { bundle });
      }
      return json(404, { error: 'Not found' });
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const same = (a: UnlockedLibrary | null) => {
  expect(a?.libraryId).toBe(LIBRARY_ID);
  expect(Array.from(a!.libraryKey)).toEqual(Array.from(libraryKey));
};

describe('library unlock', () => {
  it('sign-in unwraps with its kek, parks the key, and a reload gets it back', async () => {
    const store = memoryDeviceKeyStore();
    same(await unlockWithKek(store, kek));
    expect(store.current).not.toBeNull();
    expect(store.current!.extractable).toBe(false);
    const resumed = await resumeUnlock(store);
    expect(resumed.kind).toBe('unlocked');
    same(resumed.kind === 'unlocked' ? resumed.library : null);
  });

  it('parks only ciphertext: the vault never sees the key', async () => {
    const store = memoryDeviceKeyStore();
    await parkLibraryKey(store, { libraryId: LIBRARY_ID, libraryKey });
    const parked = fromBase64(bundles.get('s1')!);
    expect(parked.length).toBe(65);
    expect(toBase64(parked)).not.toContain(toBase64(libraryKey));
  });

  it('a wrong kek unlocks nothing and parks nothing', async () => {
    const store = memoryDeviceKeyStore();
    expect(await unlockWithKek(store, new Uint8Array(32))).toBeNull();
    expect(bundles.size).toBe(0);
  });

  it('is refused with no device key (a new browser), even with a bundle parked', async () => {
    await parkLibraryKey(memoryDeviceKeyStore(), { libraryId: LIBRARY_ID, libraryKey });
    expect(await resumeUnlock(memoryDeviceKeyStore())).toEqual({ kind: 'refused' });
  });

  it('a bundle the vault no longer holds is refused', async () => {
    const store = memoryDeviceKeyStore();
    await unlockWithKek(store, kek);
    bundles.clear(); // the vault ended the session (idle hour)
    expect(await resumeUnlock(store)).toEqual({ kind: 'refused' });
  });

  it("another session's bundle does not open here", async () => {
    const store = memoryDeviceKeyStore();
    await unlockWithKek(store, kek);
    // The vault (wrongly) hands session s2 the bundle sealed for s1.
    bundles.set('s2', bundles.get('s1')!);
    setToken(tokenFor('s2'));
    expect(await resumeUnlock(store)).toEqual({ kind: 'refused' });
  });

  it('parks nothing for a token from before sessions', async () => {
    setToken(makeJwt({ owner: true, exp: Math.floor(Date.now() / 1000) + 900 }));
    const store = memoryDeviceKeyStore();
    expect(await parkLibraryKey(store, { libraryId: LIBRARY_ID, libraryKey })).toBe(false);
    expect(bundles.size).toBe(0);
  });
});

describe('signing in', () => {
  it('fails when the key cannot be parked, since a reload could not get it back', async () => {
    setToken(makeJwt({ owner: true, exp: Math.floor(Date.now() / 1000) + 900 })); // no session
    expect(await unlockWithKek(memoryDeviceKeyStore(), kek)).toBeNull();
  });
});
