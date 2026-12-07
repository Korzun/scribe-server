import { createContext } from 'react';

import type { ApiResult } from '../../lib/api';
import type { UnlockedLibrary } from '../../lib/library-unlock';

/**
 * Why the library is locked, for the Unlock screen to say:
 * - `new`: this browser has not unlocked under this sign-in (signed in
 *   elsewhere, or a sign-in from before the browser could unlock);
 * - `idle`: an hour passed with no activity in any Scribe tab;
 * - `manual`: Lock now, in this tab or another;
 * - `ended`: the vault no longer holds this browser's key for another reason.
 */
export type LockReason = 'new' | 'idle' | 'manual' | 'ended';

export type LibraryKeyState =
  /** Asking the vault for this browser's parked key (a reload, a new tab). */
  | { status: 'checking' }
  /** No key in this tab: the meeting pages ask for the password, saying why. */
  | { status: 'locked'; reason: LockReason }
  /** The Library Key, in this tab's memory only. */
  | { status: 'unlocked'; library: UnlockedLibrary };

export interface LibraryKeyContext {
  state: LibraryKeyState;
  /** The Unlock screen: derive from the password, unwrap, park for reloads. */
  unlock: (password: string, secretKey: Uint8Array) => Promise<ApiResult<void>>;
  /** Sign-in hands over the kek it already derived, so unlocking costs no second derivation. */
  adoptKek: (kek: Uint8Array) => Promise<void>;
  /** Locks every tab of this browser now (Lock now). */
  lock: () => Promise<void>;
}

export const Context = createContext<LibraryKeyContext>({
  state: { status: 'locked', reason: 'new' },
  unlock: async () => ({ ok: false, status: 0, error: 'No provider' }),
  adoptKek: async () => undefined,
  lock: async () => undefined,
});
