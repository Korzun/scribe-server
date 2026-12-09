import { createContext } from 'react';

import type { UnlockedLibrary } from '../../lib/library-unlock';

export type LibraryKeyState =
  /** Signing in, or asking the vault for this browser's parked key (a reload, a new tab). */
  | { status: 'checking' }
  /** The vault could not be asked; nothing is lost, and a reload tries again. */
  | { status: 'unreachable' }
  /** The Library Key, in this tab's memory only. */
  | { status: 'unlocked'; library: UnlockedLibrary };

export interface LibraryKeyContext {
  state: LibraryKeyState;
  /**
   * Sign-in and setup: stores the access token and unlocks with the kek the
   * caller already derived. Signed in and unlocked are one state, so when the
   * library does not unlock the browser is signed out again; false then.
   */
  signIn: (accessToken: string, kek: Uint8Array) => Promise<boolean>;
}

export const Context = createContext<LibraryKeyContext>({
  state: { status: 'checking' },
  signIn: async () => false,
});
