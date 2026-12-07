/**
 * Unlocking the library in this browser (web library design §1). The Library
 * Key never touches storage here: after a password unlock it is sealed under
 * a fresh, non-extractable device key and parked with the vault against this
 * browser session; a reload or a new tab asks the vault for it back and opens
 * it with the device key. The vault holds a bundle it cannot open, this
 * browser a key that opens nothing without the vault, and the vault releases
 * the bundle only to this session, only within the idle hour.
 *
 * No logging lives here: nothing may ever emit a key.
 */
import { guarded, unlock } from './account';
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
 * Seals the key under a new device key and parks it with this session. Best
 * effort: the tab that just unlocked stays unlocked whatever happens here; a
 * failure only means a reload asks for the password again.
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

/** The password unlock: derive, unwrap, then park for reloads. */
export async function unlockWithPassword(
  store: DeviceKeyStore,
  password: string,
  secretKey: Uint8Array
): Promise<ApiResult<UnlockedLibrary>> {
  const unlocked = await guarded(() => unlock(password, secretKey));
  if (!unlocked.ok) return unlocked;
  const { libraryId, libraryKey } = unlocked.body;
  await parkLibraryKey(store, { libraryId, libraryKey });
  return { ok: true, status: 200, body: { libraryId, libraryKey } };
}

/**
 * Sign-in already derived the key-encryption key: unwrap with it rather than
 * run the slow derivation twice. Null when the wrap does not open.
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
    await parkLibraryKey(store, { libraryId, libraryKey });
    return { libraryId, libraryKey };
  } catch {
    return null;
  }
}

/**
 * A reload or a new tab: the parked key back, or null (locked). A refusal
 * (idle past the hour, locked, another session) deletes the device key,
 * which can never open anything again; a network failure keeps it.
 */
export async function resumeUnlock(store: DeviceKeyStore): Promise<UnlockedLibrary | null> {
  const deviceKey = await store.get();
  if (deviceKey === null) return null;
  const res = await api<{ bundle: string }>(UNLOCK_PATH);
  if (!res.ok) {
    if (res.status === 404 || res.status === 403) await store.delete();
    return null;
  }
  // Read after the request: a 401 there refreshed the token (same session).
  const sessionId = currentSessionId();
  const library = await api<{ id: string }>('/api/v1/library');
  if (sessionId === null || !library.ok) return null;
  try {
    const libraryId = library.body.id;
    const libraryKey = await open(
      deviceKey,
      fromBase64(res.body.bundle),
      unlockBundleAad(libraryId, sessionId)
    );
    return { libraryId, libraryKey };
  } catch {
    // A bundle this key cannot open is useless to keep on either side.
    await lockLibrary(store);
    return null;
  }
}

/** Locks this browser: the vault drops the bundle, this browser the device key. */
export async function lockLibrary(store: DeviceKeyStore): Promise<void> {
  await store.delete();
  await api(UNLOCK_PATH, { method: 'DELETE' });
}

/** Tells the vault the owner is here, moving the idle hour. */
export const reportActivity = (): Promise<ApiResult<unknown>> =>
  api('/api/v1/session/activity', { method: 'POST' });
