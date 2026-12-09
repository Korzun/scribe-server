import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toBase64 } from '../../lib/bytes';
import { memoryDeviceKeyStore } from '../../lib/device-key';
import { keyWrapAad, seal } from '../../lib/seal';
import { makeJwt } from '../../lib/test-jwt';
import { setToken } from '../../lib/token';
import { Context as AuthContext, type AuthContext as AuthState } from '../auth/context';
import { useLibraryKey } from './hook';
import { LAST_ACTIVITY_KEY, LibraryKeyProvider, SESSION_IDLE_MS, SIGNING_IN_KEY } from './provider';

const LIBRARY_ID = 'lib-1';
const kek = new Uint8Array(32).fill(4);
const libraryKey = new Uint8Array(32).fill(9);
let bundles: Map<string, string>;
let activityReports: number;
let unlockReads: number;
let unlockStatus: number | null;
let clock: number;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  const passwordWrap = await seal(kek, libraryKey, keyWrapAad(LIBRARY_ID, 'password'));
  bundles = new Map();
  activityReports = 0;
  unlockReads = 0;
  unlockStatus = null;
  signOuts = 0;
  clock = 1_800_000_000_000;
  setToken(makeJwt({ owner: true, sid: 's1', exp: Math.floor(Date.now() / 1000) + 900 }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (path === '/api/v1/library') {
        return json(200, { id: LIBRARY_ID, passwordWrap: toBase64(passwordWrap) });
      }
      if (path === '/api/v1/session/activity') {
        activityReports += 1;
        return new Response(null, { status: 204 });
      }
      if (path === '/api/v1/session/unlock') {
        if (method === 'PUT') {
          bundles.set('s1', (JSON.parse(init!.body as string) as { bundle: string }).bundle);
          return new Response(null, { status: 204 });
        }
        unlockReads += 1;
        if (unlockStatus !== null) return json(unlockStatus, { error: 'Down' });
        const bundle = bundles.get('s1');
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

const SESSION_TOKEN = makeJwt({ owner: true, sid: 's1', exp: Math.floor(Date.now() / 1000) + 900 });
let signOuts: number;
/** What the last sign-out asked for: the vault and the idle hour keep the owner's place. */
let lastKeepPlace: boolean | undefined;

/** A stand-in for AuthProvider: signing in and out flips `signedIn`, as the token would. */
const FakeAuth = ({ initial, children }: { initial: boolean; children: ReactNode }) => {
  const [signedIn, setSignedIn] = useState(initial);
  // Stable, as AuthProvider's are.
  const signIn = useCallback((token: string) => {
    setToken(token);
    setSignedIn(true);
  }, []);
  const signOut = useCallback(async (options?: { keepPlace?: boolean }) => {
    signOuts += 1;
    lastKeepPlace = options?.keepPlace;
    setSignedIn(false);
  }, []);
  const value = useMemo<AuthState>(
    () => ({ signedIn, loading: false, signIn, signOut, signedOutOnPurpose: false }),
    [signedIn, signIn, signOut]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// The latest context, for driving the provider from tests.
const latest = {} as { current: ReturnType<typeof useLibraryKey> };
const Probe = () => {
  const ctx = useLibraryKey();
  useEffect(() => {
    latest.current = ctx;
  });
  return <p>{ctx.state.status}</p>;
};

const renderProvider = (store = memoryDeviceKeyStore(), signedIn = false) => {
  render(
    <FakeAuth initial={signedIn}>
      <LibraryKeyProvider store={store} now={() => clock}>
        <Probe />
      </LibraryKeyProvider>
    </FakeAuth>
  );
  return store;
};

/** Signed in through the provider, as the sign-in page does. */
const signedIn = async () => {
  const store = renderProvider();
  let ok = false;
  await act(async () => {
    ok = await latest.current.signIn(SESSION_TOKEN, kek);
  });
  expect(ok).toBe(true);
  expect(screen.getByText('unlocked')).toBeInTheDocument();
  return store;
};

/** The same browser opened again: a reload, or a new tab. */
const reload = (store: ReturnType<typeof memoryDeviceKeyStore>) => {
  cleanup();
  renderProvider(store, true);
};

const becomeVisible = () => act(() => document.dispatchEvent(new Event('visibilitychange')));

describe('LibraryKeyProvider: signed in and unlocked are one state', () => {
  it('sign-in unlocks, and a reload resumes from the parked bundle', async () => {
    const store = await signedIn();
    expect(
      latest.current.state.status === 'unlocked' &&
        Array.from(latest.current.state.library.libraryKey)
    ).toEqual(Array.from(libraryKey));
    expect(bundles.size).toBe(1);
    reload(store);
    await waitFor(() => expect(latest.current.state.status).toBe('unlocked'));
    expect(signOuts).toBe(0);
  });

  it('a sign-in that cannot unlock signs straight back out', async () => {
    renderProvider();
    let ok = true;
    await act(async () => {
      ok = await latest.current.signIn(SESSION_TOKEN, new Uint8Array(32).fill(1));
    });
    expect(ok).toBe(false);
    expect(signOuts).toBe(1);
    expect(lastKeepPlace).toBe(true);
  });

  it('a reload the vault refuses signs out', async () => {
    const store = await signedIn();
    bundles.clear();
    reload(store);
    await waitFor(() => expect(signOuts).toBe(1));
    expect(store.current).toBeNull();
  });

  it('a reload after the idle hour signs out', async () => {
    const store = await signedIn();
    bundles.clear();
    clock += SESSION_IDLE_MS;
    reload(store);
    await waitFor(() => expect(signOuts).toBe(1));
  });

  it('a browser signed in without a device key signs out', async () => {
    renderProvider(memoryDeviceKeyStore(), true);
    await waitFor(() => expect(signOuts).toBe(1));
  });

  it('an open tab signs itself out after an hour without input', async () => {
    const store = await signedIn();
    clock += SESSION_IDLE_MS - 1;
    await becomeVisible();
    expect(screen.getByText('unlocked')).toBeInTheDocument();
    clock += 1;
    await becomeVisible();
    await waitFor(() => expect(signOuts).toBe(1));
    expect(store.current).toBeNull();
    expect(screen.queryByText('unlocked')).not.toBeInTheDocument();
  });

  it('input in any tab moves the idle hour', async () => {
    await signedIn();
    clock += SESSION_IDLE_MS - 60_000;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(clock)); // a sibling tab saw input
    clock += 120_000;
    await becomeVisible();
    expect(screen.getByText('unlocked')).toBeInTheDocument();
    expect(signOuts).toBe(0);
  });

  it('reports input to the vault at most every five minutes', async () => {
    await signedIn();
    const press = () => act(() => window.dispatchEvent(new KeyboardEvent('keydown')));
    await press();
    expect(activityReports).toBe(0); // signing in just told the vault
    clock += 5 * 60_000;
    await press();
    await press();
    expect(activityReports).toBe(1);
    expect(Number(localStorage.getItem(LAST_ACTIVITY_KEY))).toBe(clock);
  });

  it('an unreachable vault keeps the browser signed in and its key', async () => {
    const store = await signedIn();
    unlockStatus = 503;
    reload(store);
    await waitFor(() => expect(latest.current.state.status).toBe('unreachable'));
    expect(signOuts).toBe(0);
    expect(store.current).not.toBeNull();
  });

  it('a tab that sees another tab signing in waits rather than ask for a key not parked yet', async () => {
    const store = await signedIn();
    const before = unlockReads;
    localStorage.setItem(SIGNING_IN_KEY, String(clock - 60_000 + 50));
    reload(store);
    expect(screen.getByText('checking')).toBeInTheDocument();
    expect(unlockReads).toBe(before);
    // After the grace it asks after all.
    await waitFor(() => expect(latest.current.state.status).toBe('unlocked'));
    expect(unlockReads).toBe(before + 1);
  });
});

describe('LibraryKeyProvider: a sign-in overtakes a sign-out in flight', () => {
  it('a refused resume does not sign out the session a new sign-in just made', async () => {
    let release!: () => void;
    const slow = memoryDeviceKeyStore();
    const del = slow.delete.bind(slow);
    // Deleting the old device key stalls until the new sign-in has started.
    slow.delete = () => new Promise<void>((resolve) => (release = () => void del().then(resolve)));
    renderProvider(slow, true); // signed in, but this browser holds no key: refused
    await waitFor(() => expect(release).toBeDefined());
    let ok = false;
    const signing = act(async () => {
      ok = await latest.current.signIn(SESSION_TOKEN, kek);
    });
    release();
    await signing;
    expect(ok).toBe(true);
    expect(signOuts).toBe(0);
  });
});
