import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { indexedDbDeviceKeyStore, type DeviceKeyStore } from '../../lib/device-key';
import {
  reportActivity,
  resumeUnlock,
  unlockWithKek,
  type UnlockedLibrary,
} from '../../lib/library-unlock';
import { useAuth } from '../auth';
import { Context, type LibraryKeyContext, type LibraryKeyState } from './context';

/** How long a browser stays signed in, and so unlocked, with no input (the vault's limit too). */
export const SESSION_IDLE_MS = 60 * 60 * 1000;
/**
 * The owner's last input in any Scribe tab, shared through localStorage so
 * one busy tab keeps its idle siblings signed in. A time, not a secret.
 */
export const LAST_ACTIVITY_KEY = 'scribe:last-activity';
/**
 * Set by the tab that is signing in until its key is parked, so a sibling
 * tab that sees the new token waits for it rather than asking the vault for a
 * key that is not there yet (which would end the new session).
 */
export const SIGNING_IN_KEY = 'scribe:signing-in';
const SIGNING_IN_GRACE_MS = 60_000;
const CHANNEL = 'scribe:library-key';
// Input is noted in storage at most this often, and reported to the vault at
// most every five minutes: the vault may sign out up to that much early, never late.
const NOTE_EVERY_MS = 15_000;
const REPORT_EVERY_MS = 5 * 60_000;
const CHECK_EVERY_MS = 60_000;
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

type Message = { type: 'unlocked' };

const CHECKING: LibraryKeyState = { status: 'checking' };
const readLastActivity = (): number => Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0;

export type LibraryKeyProviderProps = {
  children: ReactNode;
  /** Where the device key lives; IndexedDB in the browser. */
  store?: DeviceKeyStore;
  /** For tests. */
  now?: () => number;
};

/**
 * Holds the Library Key for this tab (web library design §1), and makes being
 * signed in and having it one state: sign-in unlocks, a reload resumes from
 * the bundle the vault parks for this browser session, and whenever the key
 * cannot be had (refused on resume, or an hour with no input in any tab) the
 * browser is signed out. Tabs follow each other through the stored token and
 * a BroadcastChannel.
 */
export const LibraryKeyProvider = ({
  children,
  store = indexedDbDeviceKeyStore,
  now = Date.now,
}: LibraryKeyProviderProps) => {
  const { signedIn, loading, signIn: storeToken, signOut } = useAuth();
  const [state, setState] = useState<LibraryKeyState>(CHECKING);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  // Every change of mind bumps the generation; an async result from an older
  // one (a resume that a sign-in overtook) is dropped.
  const generation = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const lastReport = useRef(0);
  const lastNote = useRef(0);
  // This tab is signing in; the resume its new token triggers yields to it.
  const signingIn = useRef(false);

  const post = (message: Message) => channel.current?.postMessage(message);

  const becomeUnlocked = useCallback(
    (library: UnlockedLibrary) => {
      // Unlocking is the owner acting; the vault counted it too.
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now()));
      lastReport.current = now();
      setState({ status: 'unlocked', library });
    },
    [now]
  );

  /** Signs this browser out for `reason`: every tab follows the cleared token. */
  const endSession = useCallback(async () => {
    const mine = ++generation.current;
    setState(CHECKING);
    await store.delete();
    // A sign-in that started meanwhile owns the browser now: signing out
    // here would end its new session, not the one that was refused.
    if (mine !== generation.current) return;
    // Signed out by the vault or the idle hour, not by choice: signing in
    // again returns to the page the owner was on.
    await signOut({ keepPlace: true });
  }, [store, signOut]);

  const resume = useCallback(() => {
    if (signingIn.current) return;
    const mine = ++generation.current;
    setState(CHECKING);
    void (async () => {
      const result = await resumeUnlock(store);
      if (mine !== generation.current) return;
      if (result.kind === 'unlocked') {
        setState({ status: 'unlocked', library: result.library });
        return;
      }
      if (result.kind === 'unreachable') {
        setState({ status: 'unreachable' });
        return;
      }
      await endSession();
    })();
  }, [store, endSession]);

  const signIn = useCallback<LibraryKeyContext['signIn']>(
    async (accessToken, kek) => {
      const mine = ++generation.current;
      signingIn.current = true;
      localStorage.setItem(SIGNING_IN_KEY, String(now()));
      setState(CHECKING);
      storeToken(accessToken);
      let library: UnlockedLibrary | null;
      try {
        library = await unlockWithKek(store, kek);
      } finally {
        signingIn.current = false;
        localStorage.removeItem(SIGNING_IN_KEY);
      }
      if (mine !== generation.current) return false;
      if (library === null) {
        await endSession();
        return false;
      }
      becomeUnlocked(library);
      post({ type: 'unlocked' });
      return true;
    },
    [storeToken, store, now, endSession, becomeUnlocked]
  );

  // Signed in: get the key, unless another tab is still parking it (its
  // broadcast brings this tab along). Signed out: the device key can never
  // open anything again.
  useEffect(() => {
    if (loading) return;
    if (signedIn) {
      // Already holding the key (this tab just signed in): nothing to resume.
      if (stateRef.current.status === 'unlocked') return;
      const since = Number(localStorage.getItem(SIGNING_IN_KEY)) || 0;
      const wait = since + SIGNING_IN_GRACE_MS - now();
      if (!signingIn.current && wait > 0) {
        setState(CHECKING);
        const timer = setTimeout(resume, wait);
        return () => clearTimeout(timer);
      }
      resume();
      return;
    }
    const mine = ++generation.current;
    void store.delete().then(() => {
      if (mine === generation.current) setState(CHECKING);
    });
  }, [signedIn, loading, resume, store, now]);

  // Sibling tabs: an unlock anywhere is worth a resume here.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (event: MessageEvent<Message>) => {
      if (event.data.type === 'unlocked' && stateRef.current.status !== 'unlocked') resume();
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, [resume]);

  // Input keeps the browser signed in: noted for every tab, reported to the vault.
  useEffect(() => {
    if (!signedIn) return;
    const onInput = () => {
      const t = now();
      if (t - lastNote.current >= NOTE_EVERY_MS) {
        lastNote.current = t;
        localStorage.setItem(LAST_ACTIVITY_KEY, String(t));
      }
      if (stateRef.current.status === 'unlocked' && t - lastReport.current >= REPORT_EVERY_MS) {
        lastReport.current = t;
        void reportActivity();
      }
    };
    for (const type of INPUT_EVENTS) {
      window.addEventListener(type, onInput, { capture: true, passive: true });
    }
    return () => {
      for (const type of INPUT_EVENTS) window.removeEventListener(type, onInput, { capture: true });
    };
  }, [signedIn, now]);

  // An open tab signs itself out after the idle hour, without waiting for a request.
  useEffect(() => {
    if (state.status !== 'unlocked') return;
    const check = () => {
      if (now() - readLastActivity() >= SESSION_IDLE_MS) void endSession();
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    // A background tab's timers are throttled: check again on coming back.
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [state.status, endSession, now]);

  // Signed out, the key is gone from this tab at once.
  const visible: LibraryKeyState = !loading && !signedIn ? CHECKING : state;
  const value = useMemo<LibraryKeyContext>(() => ({ state: visible, signIn }), [visible, signIn]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
};
