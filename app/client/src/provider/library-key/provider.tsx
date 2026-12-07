import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { indexedDbDeviceKeyStore, type DeviceKeyStore } from '../../lib/device-key';
import {
  lockLibrary,
  reportActivity,
  resumeUnlock,
  unlockWithKek,
  unlockWithPassword,
  type UnlockedLibrary,
} from '../../lib/library-unlock';
import { useAuth } from '../auth';
import { Context, type LibraryKeyContext, type LibraryKeyState, type LockReason } from './context';

/** How long a browser stays unlocked with no input from the owner (the vault's limit too). */
export const IDLE_LOCK_MS = 60 * 60 * 1000;
/**
 * The owner's last input in any Scribe tab, shared through localStorage so
 * one busy tab keeps its idle siblings unlocked. A time, not a secret.
 */
export const LAST_ACTIVITY_KEY = 'scribe:last-activity';
const CHANNEL = 'scribe:library-key';
// Input is noted in storage at most this often, and reported to the vault at
// most every five minutes: the vault may lock up to that much early, never late.
const NOTE_EVERY_MS = 15_000;
const REPORT_EVERY_MS = 5 * 60_000;
const CHECK_EVERY_MS = 60_000;
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/**
 * Why this browser last locked, kept across reloads and shared by its tabs so
 * the Unlock screen can say so. Cleared on unlocking and on signing out.
 */
export const LOCK_REASON_KEY = 'scribe:lock-reason';

const locked = (reason: LockReason): LibraryKeyState => ({ status: 'locked', reason });
const NEW_SIGN_IN = locked('new');

const rememberReason = (reason: LockReason) => localStorage.setItem(LOCK_REASON_KEY, reason);
const forgetReason = () => localStorage.removeItem(LOCK_REASON_KEY);
const rememberedReason = (): LockReason | null => {
  const value = localStorage.getItem(LOCK_REASON_KEY);
  return value === 'idle' || value === 'manual' || value === 'ended' ? value : null;
};

type Message = { type: 'locked'; reason: LockReason } | { type: 'unlocked' };

const readLastActivity = (): number => Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0;

export type LibraryKeyProviderProps = {
  children: ReactNode;
  /** Where the device key lives; IndexedDB in the browser. */
  store?: DeviceKeyStore;
  /** For tests. */
  now?: () => number;
};

/**
 * Holds the Library Key for this tab (web library design §1): unlocked from
 * the password, or resumed from the bundle the vault parks for this browser
 * session; dropped on sign-out, on Lock, and after an hour with no input in
 * any tab. Tabs keep each other in step over a BroadcastChannel.
 */
export const LibraryKeyProvider = ({
  children,
  store = indexedDbDeviceKeyStore,
  now = Date.now,
}: LibraryKeyProviderProps) => {
  const { signedIn, loading } = useAuth();
  const [state, setState] = useState<LibraryKeyState>({ status: 'checking' });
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
  // A sign-in handing over its kek; the resume its new session triggers yields to it.
  const adopting = useRef(false);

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

  const resume = useCallback(() => {
    if (adopting.current) return;
    const mine = ++generation.current;
    void (async () => {
      // Whether this browser held a key to resume with: without one it never
      // unlocked under this sign-in; with one the vault refused it.
      const hadKey = (await store.get()) !== null;
      const library = await resumeUnlock(store);
      if (mine !== generation.current) return;
      if (library !== null) {
        forgetReason();
        setState({ status: 'unlocked', library });
        return;
      }
      const idle = now() - readLastActivity() >= IDLE_LOCK_MS;
      const reason: LockReason = rememberedReason() ?? (!hadKey ? 'new' : idle ? 'idle' : 'ended');
      if (reason !== 'new') rememberReason(reason);
      setState(locked(reason));
    })();
  }, [store, now]);

  const lockFor = useCallback(
    async (reason: LockReason) => {
      ++generation.current;
      rememberReason(reason);
      setState(locked(reason));
      post({ type: 'locked', reason });
      await lockLibrary(store);
    },
    [store]
  );
  const lock = useCallback(() => lockFor('manual'), [lockFor]);

  const unlock = useCallback<LibraryKeyContext['unlock']>(
    async (password, secretKey) => {
      const result = await unlockWithPassword(store, password, secretKey);
      if (!result.ok) return result;
      ++generation.current;
      forgetReason();
      becomeUnlocked(result.body);
      post({ type: 'unlocked' });
      return { ok: true, status: 200, body: undefined };
    },
    [store, becomeUnlocked]
  );

  const adoptKek = useCallback(
    async (kek: Uint8Array) => {
      const mine = ++generation.current;
      adopting.current = true;
      setState({ status: 'checking' });
      let library;
      try {
        library = await unlockWithKek(store, kek);
      } finally {
        adopting.current = false;
      }
      if (mine !== generation.current) return;
      if (library === null) {
        setState(NEW_SIGN_IN);
        return;
      }
      forgetReason();
      becomeUnlocked(library);
      post({ type: 'unlocked' });
    },
    [store, becomeUnlocked]
  );

  // Signed in: ask the vault for the parked key. Signed out: the session and
  // its bundle are gone; the device key can never open anything again.
  useEffect(() => {
    if (loading) return;
    if (signedIn) {
      resume();
      return;
    }
    const mine = ++generation.current;
    // The next sign-in starts fresh: it unlocks by itself.
    forgetReason();
    void store.delete().then(() => {
      if (mine === generation.current) setState(NEW_SIGN_IN);
    });
  }, [signedIn, loading, resume, store]);

  // Sibling tabs: a lock anywhere locks here; an unlock anywhere is worth a resume.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (event: MessageEvent<Message>) => {
      if (event.data.type === 'locked') {
        ++generation.current;
        setState(locked(event.data.reason));
      } else if (event.data.type === 'unlocked' && stateRef.current.status !== 'unlocked') {
        resume();
      }
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, [resume]);

  // Input keeps the library unlocked: noted for every tab, reported to the vault.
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

  // An open tab locks itself after the idle hour, without waiting for a request.
  useEffect(() => {
    if (state.status !== 'unlocked') return;
    const check = () => {
      if (now() - readLastActivity() >= IDLE_LOCK_MS) void lockFor('idle');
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
  }, [state.status, lockFor, now]);

  // Signed out reads as locked at once; the key leaves memory as soon as the
  // device key is gone (the effect above).
  const visible: LibraryKeyState = !loading && !signedIn ? NEW_SIGN_IN : state;
  const value = useMemo<LibraryKeyContext>(
    () => ({ state: visible, unlock, adoptKek, lock }),
    [visible, unlock, adoptKek, lock]
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
};
