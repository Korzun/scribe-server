/**
 * This browser's device key (web library design §1): a random AES-256-GCM key
 * made with `extractable: false`, so script on the page can seal and open with
 * it but nothing, this code included, can read its bytes. It lives in
 * IndexedDB, which stores a `CryptoKey` by structured clone and keeps it
 * non-extractable. It opens only the unlock bundle the vault keeps for this
 * browser's session; on its own it opens nothing.
 *
 * Behind a small interface so the unlock logic can be tested with an
 * in-memory store (jsdom has no IndexedDB).
 */
export type DeviceKeyStore = {
  get(): Promise<CryptoKey | null>;
  put(key: CryptoKey): Promise<void>;
  delete(): Promise<void>;
};

const DB_NAME = 'scribe';
const STORE = 'device-key';
const ENTRY = 'current';

/** A fresh device key, never extractable. */
export const newDeviceKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB'));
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

/** The browser's store. Every failure reads as "no key": the owner unlocks with the password. */
export const indexedDbDeviceKeyStore: DeviceKeyStore = {
  async get() {
    try {
      const value = await run<unknown>('readonly', (s) => s.get(ENTRY));
      return value instanceof CryptoKey ? value : null;
    } catch {
      return null;
    }
  },
  async put(key) {
    await run('readwrite', (s) => s.put(key, ENTRY));
  },
  async delete() {
    try {
      await run('readwrite', (s) => s.delete(ENTRY));
    } catch {
      // Nothing to delete, or no IndexedDB: either way no key is left.
    }
  },
};

/** For tests: a store that forgets on reload, like a fresh profile. */
export const memoryDeviceKeyStore = (): DeviceKeyStore & { current: CryptoKey | null } => {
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
