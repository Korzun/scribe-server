import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toBase64 } from '../../lib/bytes';
import { memoryDeviceKeyStore } from '../../lib/device-key';
import { keyWrapAad, seal } from '../../lib/seal';
import { makeJwt } from '../../lib/test-jwt';
import { setToken } from '../../lib/token';
import { Context as AuthContext, type AuthContext as AuthState } from '../auth/context';
import { useLibraryKey } from './hook';
import { IDLE_LOCK_MS, LAST_ACTIVITY_KEY, LibraryKeyProvider, LOCK_REASON_KEY } from './provider';

const LIBRARY_ID = 'lib-1';
const kek = new Uint8Array(32).fill(4);
const libraryKey = new Uint8Array(32).fill(9);
let bundles: Map<string, string>;
let activityReports: number;
let clock: number;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  const passwordWrap = await seal(kek, libraryKey, keyWrapAad(LIBRARY_ID, 'password'));
  bundles = new Map();
  activityReports = 0;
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
        if (method === 'DELETE') {
          bundles.delete('s1');
          return new Response(null, { status: 204 });
        }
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

const auth = (signedIn: boolean): AuthState => ({
  signedIn,
  loading: false,
  signIn: () => undefined,
  signOut: async () => undefined,
});

// The latest context, for driving the provider from tests.
const latest = {} as { current: ReturnType<typeof useLibraryKey> };
const Probe = () => {
  const ctx = useLibraryKey();
  useEffect(() => {
    latest.current = ctx;
  });
  return <p>{ctx.state.status}</p>;
};

const renderProvider = (store = memoryDeviceKeyStore(), signedIn = true) => {
  const ui = (signed: boolean) => (
    <AuthContext.Provider value={auth(signed)}>
      <LibraryKeyProvider store={store} now={() => clock}>
        <Probe />
      </LibraryKeyProvider>
    </AuthContext.Provider>
  );
  const view = render(ui(signedIn));
  return { store, setSignedIn: (s: boolean) => view.rerender(ui(s)) };
};

const unlocked = async () => {
  const { store, setSignedIn } = renderProvider();
  expect(await screen.findByText('locked')).toBeInTheDocument();
  await act(() => latest.current.adoptKek(kek));
  expect(screen.getByText('unlocked')).toBeInTheDocument();
  return { store, setSignedIn };
};

const becomeVisible = () => act(() => document.dispatchEvent(new Event('visibilitychange')));

describe('LibraryKeyProvider', () => {
  it('is locked in a browser with no device key', async () => {
    renderProvider();
    expect(await screen.findByText('locked')).toBeInTheDocument();
  });

  it('sign-in unlocks, and a reload resumes from the parked bundle', async () => {
    const { store } = await unlocked();
    expect(
      latest.current.state.status === 'unlocked' &&
        Array.from(latest.current.state.library.libraryKey)
    ).toEqual(Array.from(libraryKey));
    // A new tab: same browser (store), same session.
    render(
      <AuthContext.Provider value={auth(true)}>
        <LibraryKeyProvider store={store} now={() => clock}>
          <p>second</p>
          <Probe />
        </LibraryKeyProvider>
      </AuthContext.Provider>
    );
    await waitFor(() => expect(latest.current.state.status).toBe('unlocked'));
  });

  it('locks itself after an hour without input, dropping the device key and the bundle', async () => {
    const { store } = await unlocked();
    clock += IDLE_LOCK_MS - 1;
    await becomeVisible();
    expect(screen.getByText('unlocked')).toBeInTheDocument();
    clock += 1;
    await becomeVisible();
    await waitFor(() => expect(screen.getByText('locked')).toBeInTheDocument());
    await waitFor(() => expect(bundles.size).toBe(0));
    expect(store.current).toBeNull();
  });

  it('input in any tab moves the idle hour', async () => {
    await unlocked();
    clock += IDLE_LOCK_MS - 60_000;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(clock)); // a sibling tab saw input
    clock += 120_000;
    await becomeVisible();
    expect(screen.getByText('unlocked')).toBeInTheDocument();
  });

  it('reports input to the vault at most every five minutes', async () => {
    await unlocked();
    const press = () => act(() => window.dispatchEvent(new KeyboardEvent('keydown')));
    await press();
    expect(activityReports).toBe(0); // unlocking just told the vault
    clock += 5 * 60_000;
    await press();
    await press();
    expect(activityReports).toBe(1);
    expect(Number(localStorage.getItem(LAST_ACTIVITY_KEY))).toBe(clock);
  });

  it('a sign-in handover is not overruled by the resume its new session starts', async () => {
    const { setSignedIn } = renderProvider(memoryDeviceKeyStore(), false);
    expect(screen.getByText('locked')).toBeInTheDocument();
    let handover!: Promise<void>;
    act(() => {
      handover = latest.current.adoptKek(kek);
      setSignedIn(true);
    });
    await act(() => handover);
    await waitFor(() => expect(screen.getByText('unlocked')).toBeInTheDocument());
  });

  it('Lock drops the key here and tells the vault', async () => {
    const { store } = await unlocked();
    await act(() => latest.current.lock());
    expect(screen.getByText('locked')).toBeInTheDocument();
    expect(bundles.size).toBe(0);
    expect(store.current).toBeNull();
  });

  it('signing out reads as locked at once and deletes the device key', async () => {
    const { store, setSignedIn } = await unlocked();
    setSignedIn(false);
    expect(screen.getByText('locked')).toBeInTheDocument();
    await waitFor(() => expect(store.current).toBeNull());
  });

  it('the password unlock reports a wrong password and stays locked', async () => {
    renderProvider();
    expect(await screen.findByText('locked')).toBeInTheDocument();
    // The salts route is missing from the fake vault: the unlock fails cleanly.
    const result = await act(() => latest.current.unlock('wrong', new Uint8Array(26)));
    expect(result.ok).toBe(false);
    expect(screen.getByText('locked')).toBeInTheDocument();
  });

  describe('why it is locked', () => {
    const reason = () =>
      latest.current.state.status === 'locked' ? latest.current.state.reason : null;
    const reload = (store: ReturnType<typeof memoryDeviceKeyStore>) =>
      render(
        <AuthContext.Provider value={auth(true)}>
          <LibraryKeyProvider store={store} now={() => clock}>
            <Probe />
          </LibraryKeyProvider>
        </AuthContext.Provider>
      );

    it('new: this browser has not unlocked under this sign-in', async () => {
      renderProvider();
      await screen.findByText('locked');
      expect(reason()).toBe('new');
    });

    it('idle: after the idle hour, and still after a reload', async () => {
      const { store } = await unlocked();
      clock += IDLE_LOCK_MS;
      await becomeVisible();
      await waitFor(() => expect(reason()).toBe('idle'));
      cleanup();
      reload(store);
      await waitFor(() => expect(reason()).toBe('idle'));
    });

    it('manual: Lock now, and still after a reload', async () => {
      const { store } = await unlocked();
      await act(() => latest.current.lock());
      expect(reason()).toBe('manual');
      cleanup();
      reload(store);
      await waitFor(() => expect(reason()).toBe('manual'));
    });

    it('ended: the vault refused the key while the browser was active', async () => {
      const { store } = await unlocked();
      bundles.clear();
      cleanup();
      reload(store);
      await waitFor(() => expect(reason()).toBe('ended'));
    });

    it('idle: the vault refused the key after an hour without activity', async () => {
      const { store } = await unlocked();
      bundles.clear();
      clock += IDLE_LOCK_MS;
      cleanup();
      reload(store);
      await waitFor(() => expect(reason()).toBe('idle'));
    });

    it('is forgotten on unlocking and on signing out', async () => {
      const { setSignedIn } = await unlocked();
      await act(() => latest.current.lock());
      expect(localStorage.getItem(LOCK_REASON_KEY)).toBe('manual');
      await act(() => latest.current.adoptKek(kek));
      expect(localStorage.getItem(LOCK_REASON_KEY)).toBeNull();
      await act(() => latest.current.lock());
      setSignedIn(false);
      await waitFor(() => expect(reason()).toBe('new'));
      expect(localStorage.getItem(LOCK_REASON_KEY)).toBeNull();
    });
  });
});
