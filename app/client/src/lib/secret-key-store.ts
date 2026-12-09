/**
 * The Secret Key this browser remembers, when the owner asks it to at sign-in
 * (as Context does): then only the password is typed. It is kept as a WebCrypto
 * key imported with `extractable: false` and the single usage `deriveBits`, for
 * HKDF, in IndexedDB (a CryptoKey survives structured clone and stays
 * non-extractable). Script on the page can derive with it but can never read
 * its bytes back, Scribe included. The Secret Key alone unlocks nothing; it is
 * useless without the password.
 *
 * Remembering is a convenience and never blocks anything: every IndexedDB
 * failure (none, private mode, blocked, quota, a hang) reads as "nothing
 * remembered", and the owner types the key. "Forget this device" on the
 * sign-in page removes it. Nothing here logs.
 */
import { parseSecretKey } from './codes';

export type SecretKeyStore = {
  get(): Promise<CryptoKey | null>;
  put(key: CryptoKey): Promise<void>;
  delete(): Promise<void>;
};

const DB_NAME = 'scribe-secret-key';
const STORE = 'keys';
const ENTRY = 'secretKey';
/** Where earlier versions kept the key as text; moved into the store on first load, then deleted. */
const LEGACY_STORAGE_KEY = 'scribe:secret-key';
/** A store call that has not settled by now counts as a failure. */
export const STORE_TIMEOUT_MS = 2000;

const withTimeout = <T>(call: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Key store timed out')), STORE_TIMEOUT_MS);
  });
  return Promise.race([call, timeout]).finally(() => clearTimeout(timer));
};

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    // `indexedDB` is missing in some environments; the throw becomes a rejection.
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  });

const run = async <T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? new Error('indexedDB'));
      tx.onabort = () => reject(tx.error ?? new Error('indexedDB'));
    });
  } finally {
    db.close();
  }
};

export const indexedDbSecretKeyStore: SecretKeyStore = {
  async get() {
    const value = await run<unknown>('readonly', (s) => s.get(ENTRY));
    return value instanceof CryptoKey ? value : null;
  },
  async put(key) {
    await run('readwrite', (s) => s.put(key, ENTRY));
  },
  async delete() {
    await run('readwrite', (s) => s.delete(ENTRY));
  },
};

/** For tests: a store in memory, like a fresh profile on each run. */
export const memorySecretKeyStore = (): SecretKeyStore & { current: CryptoKey | null } => {
  const store = {
    current: null as CryptoKey | null,
    get: async () => store.current,
    put: async (key: CryptoKey) => {
      store.current = key;
    },
    delete: async () => {
      store.current = null;
    },
  };
  return store;
};

let store: SecretKeyStore = indexedDbSecretKeyStore;

/** Test seam: swap the store. */
export const setSecretKeyStore = (next: SecretKeyStore): void => {
  store = next;
};

/** Imports the Secret Key bytes as a non-extractable HKDF base key. */
export async function importSecretKey(bytes: Uint8Array): Promise<CryptoKey> {
  const copy = Uint8Array.from(bytes);
  try {
    return await crypto.subtle.importKey('raw', copy, 'HKDF', false, ['deriveBits']);
  } finally {
    copy.fill(0);
  }
}

/** Remembers the Secret Key on this browser; a failure means it simply is not remembered. */
export async function rememberSecretKey(bytes: Uint8Array): Promise<void> {
  try {
    await withTimeout(store.put(await importSecretKey(bytes)));
  } catch {
    // Not remembered; the owner types it next time.
  }
}

const readLegacy = (): string | null => {
  try {
    return localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return null;
  }
};
const dropLegacy = (): void => {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Nothing more can be done from here.
  }
};

/**
 * The remembered key, or null when there is none or the store fails. A key an
 * earlier version left as text is moved into the store and the text deleted,
 * so it is readable no longer.
 */
export async function loadSecretKey(): Promise<CryptoKey | null> {
  const legacy = readLegacy();
  if (legacy !== null) {
    const bytes = parseSecretKey(legacy);
    dropLegacy();
    if (bytes !== null) {
      await rememberSecretKey(bytes);
      bytes.fill(0);
    }
  }
  try {
    return await withTimeout(store.get());
  } catch {
    return null;
  }
}

/** True when nothing is remembered any more, false when the store failed. */
export async function forgetSecretKey(): Promise<boolean> {
  dropLegacy();
  try {
    await withTimeout(store.delete());
    return true;
  } catch {
    return false;
  }
}
