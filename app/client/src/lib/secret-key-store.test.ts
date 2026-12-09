import { afterEach, describe, expect, it } from 'vitest';

import { parseSecretKey } from './codes';
import { deriveAccountKeys } from './kdf';
import {
  forgetSecretKey,
  loadSecretKey,
  memorySecretKeyStore,
  rememberSecretKey,
  setSecretKeyStore,
  type SecretKeyStore,
} from './secret-key-store';

const TEXT = 'A1-AAISE-M2EKV-THPCE-ZVK54-ZXPO74';

afterEach(() => localStorage.clear());

describe('secret key store', () => {
  it('remembers the key as a key that cannot be read back, and forgets it', async () => {
    expect(await loadSecretKey()).toBeNull();
    await rememberSecretKey(parseSecretKey(TEXT)!);
    const key = await loadSecretKey();
    expect(key).toBeInstanceOf(CryptoKey);
    expect(key!.extractable).toBe(false);
    expect(key!.usages).toEqual(['deriveBits']);
    await expect(crypto.subtle.exportKey('raw', key!)).rejects.toThrow();
    expect(await forgetSecretKey()).toBe(true);
    expect(await loadSecretKey()).toBeNull();
  });

  it('derives exactly what the typed key derives', async () => {
    const bytes = parseSecretKey(TEXT)!;
    await rememberSecretKey(bytes);
    const input = { secret: new TextEncoder().encode('pw'), salt: new Uint8Array(16).fill(3) };
    const typed = await deriveAccountKeys({ ...input, secretKey: parseSecretKey(TEXT)! });
    const remembered = await deriveAccountKeys({ ...input, secretKey: (await loadSecretKey())! });
    expect(remembered.authKey).toEqual(typed.authKey);
    expect(remembered.kek).toEqual(typed.kek);
  }, 30_000);

  it('moves a key an earlier version kept as text into the store, and deletes the text', async () => {
    localStorage.setItem('scribe:secret-key', TEXT);
    const key = await loadSecretKey();
    expect(key).toBeInstanceOf(CryptoKey);
    expect(localStorage.getItem('scribe:secret-key')).toBeNull();
  });

  it('never throws when the store fails: nothing is remembered', async () => {
    const broken: SecretKeyStore = {
      get: () => Promise.reject(new Error('no IndexedDB')),
      put: () => Promise.reject(new Error('no IndexedDB')),
      delete: () => Promise.reject(new Error('no IndexedDB')),
    };
    setSecretKeyStore(broken);
    await rememberSecretKey(parseSecretKey(TEXT)!);
    expect(await loadSecretKey()).toBeNull();
    expect(await forgetSecretKey()).toBe(false);
    setSecretKeyStore(memorySecretKeyStore());
  });
});
