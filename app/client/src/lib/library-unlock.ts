/**
 * Unlocking the library in this browser (web library design §1). The Library
 * Key never touches storage here: after a password unlock it is sealed under
 * a fresh, non-extractable device key and parked with the vault against this
 * browser session; a reload or a new tab asks the vault for it back and opens
 * it with the device key. The vault holds a bundle it cannot open, this
 * browser a key that opens nothing without the vault, and the vault releases
 * the bundle only to this session, only while it is live. Signed in and
 * unlocked are one state: a browser that cannot get its key back is signed
 * out, and the idle hour that signs it out also locks it.
 *
 * No logging lives here: nothing may ever emit a key.
 */
import { api, type ApiResult } from './api';
import { fromBase64, toBase64 } from './bytes';
import { newDeviceKey, type DeviceKeyStore } from './device-key';
import { keyWrapAad, open, seal, unlockBundleAad } from './seal';
import { decodeClaims, getToken } from './token';

export type UnlockedLibrary = { libraryId: string; libraryKey: Uint8Array };

const UNLOCK_PATH = '/api/v1/session/unlock';

/** The browser session the stored access token belongs to, or null (signed out, or a pre-session token). */
const currentSessionId = (): string | null => {
  const token = getToken();
  return token === null ? null : (decodeClaims(token)?.sid ?? null);
};

/**
 * Seals the key under a new device key and parks it with this session. False
 * when it could not: a session without its bundle cannot reload, so sign-in
 * treats that as a failure.
 */
export async function parkLibraryKey(
  store: DeviceKeyStore,
  { libraryId, libraryKey }: UnlockedLibrary
): Promise<boolean> {
  const sessionId = currentSessionId();
  if (sessionId === null) return false;
  try {
    const deviceKey = await newDeviceKey();
    const bundle = await seal(deviceKey, libraryKey, unlockBundleAad(libraryId, sessionId));
    // Key first: a sibling tab resuming in between finds a key and no bundle
    // (locked), never a bundle it cannot open.
    await store.put(deviceKey);
    const res = await api(UNLOCK_PATH, {
      method: 'PUT',
      body: JSON.stringify({ bundle: toBase64(bundle) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Sign-in (and setup) already derived the key-encryption key: unwrap with it
 * rather than run the slow derivation twice, and park the key for reloads.
 * Null when the wrap does not open or the key could not be parked.
 */
export async function unlockWithKek(
  store: DeviceKeyStore,
  kek: Uint8Array
): Promise<UnlockedLibrary | null> {
  const library = await api<{ id: string; passwordWrap: string }>('/api/v1/library');
  if (!library.ok) return null;
  try {
    const libraryId = library.body.id;
    const libraryKey = await open(
      kek,
      fromBase64(library.body.passwordWrap),
      keyWrapAad(libraryId, 'password')
    );
    if (!(await parkLibraryKey(store, { libraryId, libraryKey }))) return null;
    return { libraryId, libraryKey };
  } catch {
    return null;
  }
}

/**
 * What a reload or a new tab finds: the parked key back; `refused`, when this
 * browser cannot have it (no device key here, the session idle or ended, or a
 * bundle the key cannot open), which means signing out; or `unreachable`,
 * when the vault could not be asked, which keeps everything for a retry.
 */
export type ResumeResult =
  | { kind: 'unlocked'; library: UnlockedLibrary }
  | { kind: 'refused' }
  | { kind: 'unreachable' };

export async function resumeUnlock(store: DeviceKeyStore): Promise<ResumeResult> {
  const deviceKey = await store.get();
  if (deviceKey === null) return { kind: 'refused' };
  const res = await api<{ bundle: string }>(UNLOCK_PATH);
  if (!res.ok)
    return res.status === 0 || res.status >= 500 ? { kind: 'unreachable' } : { kind: 'refused' };
  // Read after the request: a 401 there refreshed the token (same session).
  const sessionId = currentSessionId();
  if (sessionId === null) return { kind: 'refused' };
  const library = await api<{ id: string }>('/api/v1/library');
  if (!library.ok) return { kind: 'unreachable' };
  try {
    const libraryId = library.body.id;
    const libraryKey = await open(
      deviceKey,
      fromBase64(res.body.bundle),
      unlockBundleAad(libraryId, sessionId)
    );
    return { kind: 'unlocked', library: { libraryId, libraryKey } };
  } catch {
    return { kind: 'refused' };
  }
}

/** Tells the vault the owner is here, moving the idle hour. */
export const reportActivity = (): Promise<ApiResult<unknown>> =>
  api('/api/v1/session/activity', { method: 'POST' });
