import * as fs from 'fs';
import * as path from 'path';
import { createDeflateRaw, deflateRawSync } from 'zlib';

import { describe, expect, it } from 'vitest';

import {
  blobAad,
  isSealed,
  keyWrapAad,
  MAX_INFLATED_LENGTH,
  open,
  seal,
  SEAL_HEADER_LENGTH,
  SealError,
  sealRaw,
} from './seal';

const key = Buffer.alloc(32, 7);
const aad = 'lib/library/settings/1';

function reasonOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof SealError ? err.reason : 'other';
  }
  return undefined;
}

describe('seal', () => {
  it('round-trips with a random nonce', () => {
    const plain = Buffer.from('hello vault');
    const a = seal(key, plain, aad);
    const b = seal(key, plain, aad);
    expect(a.subarray(0, 4).toString('ascii')).toBe('SCRB');
    expect(a[4]).toBe(1);
    expect(a.length).toBe(SEAL_HEADER_LENGTH + plain.length + 16);
    expect(a.equals(b)).toBe(false);
    expect(open(key, a, aad).equals(plain)).toBe(true);
  });

  it('rejects a flipped ciphertext byte with auth_failed', () => {
    const blob = seal(key, Buffer.from('payload'), aad);
    blob[SEAL_HEADER_LENGTH] ^= 0x01;
    expect(reasonOf(() => open(key, blob, aad))).toBe('auth_failed');
  });

  it('rejects the right key under a different aad', () => {
    const blob = seal(key, Buffer.from('payload'), aad);
    expect(reasonOf(() => open(key, blob, aad + 'x'))).toBe('auth_failed');
  });

  it('rejects bad magic and a version other than 1 or 2', () => {
    const blob = seal(key, Buffer.from('payload'), aad);
    const badMagic = Buffer.from(blob);
    badMagic[0] = 0x58;
    expect(reasonOf(() => open(key, badMagic, aad))).toBe('bad_magic');
    for (const version of [0, 3, 0xff]) {
      const badVersion = Buffer.from(blob);
      badVersion[4] = version;
      expect(reasonOf(() => open(key, badVersion, aad))).toBe('bad_version');
      expect(isSealed(badVersion)).toBe(false);
    }
    expect(reasonOf(() => open(key, blob.subarray(0, 20), aad))).toBe('too_short');
  });

  it('isSealed is true for sealed output and false for JSON text', () => {
    expect(isSealed(seal(key, Buffer.from('x'), aad))).toBe(true);
    expect(isSealed(Buffer.from('{"a":1}'))).toBe(false);
    expect(isSealed(Buffer.alloc(2))).toBe(false);
  });

  it('round-trips a compressed (version 2) blob', () => {
    const plain = Buffer.from(JSON.stringify({ segments: Array(500).fill({ speaker: 'A' }) }));
    const blob = seal(key, plain, aad, undefined, { compressed: true });
    expect(blob.subarray(0, 4).toString('ascii')).toBe('SCRB');
    expect(blob[4]).toBe(2);
    expect(blob.length).toBeLessThan(plain.length);
    expect(open(key, blob, aad).equals(plain)).toBe(true);
    expect(isSealed(blob)).toBe(true);
    expect(isSealed(blob, [2])).toBe(true);
    expect(isSealed(blob, [1])).toBe(false);
    expect(isSealed(seal(key, plain, aad), [1])).toBe(true);
    expect(
      open(key, seal(key, Buffer.alloc(0), aad, undefined, { compressed: true }), aad).length
    ).toBe(0);
  });

  it('authenticates a version 2 blob before inflating it', () => {
    const blob = seal(key, Buffer.from('payload'), aad, undefined, { compressed: true });
    blob[SEAL_HEADER_LENGTH] ^= 0x01;
    expect(reasonOf(() => open(key, blob, aad))).toBe('auth_failed');
    // A payload that would not inflate still reports auth_failed under the
    // wrong key or AAD: the tag is checked before any inflation is tried.
    const garbage = sealRaw(2, key, Buffer.from([0xff, 0xff, 0xff, 0xff]), aad);
    expect(reasonOf(() => open(Buffer.alloc(32, 8), garbage, aad))).toBe('auth_failed');
    expect(reasonOf(() => open(key, garbage, aad + 'x'))).toBe('auth_failed');
  });

  it('rejects a version 2 blob whose authenticated payload is not DEFLATE with bad_payload', () => {
    // 0xff starts a block with the reserved BTYPE 11, invalid raw DEFLATE.
    const blob = sealRaw(2, key, Buffer.from([0xff, 0xff, 0xff, 0xff]), aad);
    expect(reasonOf(() => open(key, blob, aad))).toBe('bad_payload');
    // A truncated stream is not a whole payload either.
    const truncated = deflateRawSync(Buffer.from('a long enough string '.repeat(50))).subarray(
      0,
      10
    );
    expect(reasonOf(() => open(key, sealRaw(2, key, truncated, aad), aad))).toBe('bad_payload');
  });

  it('rejects a version 2 payload that inflates past the cap with bad_payload', () => {
    // Zeros just past the cap, deflated in chunks so the test never holds the
    // cap in memory: one 1 MiB zero chunk, flushed repeatedly, compresses to ~1 KB.
    const chunk = Buffer.alloc(1024 * 1024);
    const deflate = createDeflateRaw();
    const parts: Buffer[] = [];
    deflate.on('data', (d: Buffer) => parts.push(d));
    const chunks = MAX_INFLATED_LENGTH / chunk.length + 1;
    return new Promise<void>((resolve, reject) => {
      deflate.on('end', () => {
        try {
          const bomb = Buffer.concat(parts);
          expect(bomb.length).toBeLessThan(2 * 1024 * 1024);
          expect(reasonOf(() => open(key, sealRaw(2, key, bomb, aad), aad))).toBe('bad_payload');
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      deflate.on('error', reject);
      const write = (i: number): void => {
        if (i === chunks) {
          deflate.end();
          return;
        }
        if (deflate.write(chunk)) write(i + 1);
        else deflate.once('drain', () => write(i + 1));
      };
      write(0);
    });
  }, 60_000);

  it('builds the aad strings the spec defines', () => {
    expect(keyWrapAad('L', 'password')).toBe('L/keys/password');
    expect(keyWrapAad('L', 'recovery')).toBe('L/keys/recovery');
    expect(blobAad('L', 'library', 'settings', 3)).toBe('L/library/settings/3');
  });

  it('seals the vector plaintext to the vector ciphertext with the fixed nonce', () => {
    const v = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../test/vectors/scribe-crypto-v1.json'),
        'utf8'
      )
    );
    const libraryKey = Buffer.from(v.inputs.libraryKey, 'hex');
    const sealed = seal(
      libraryKey,
      Buffer.from(v.inputs.plaintext, 'hex'),
      v.blob.aad,
      Buffer.from(v.inputs.nonce, 'hex')
    );
    expect(sealed.toString('hex')).toBe(v.blob.sealed);
    expect(open(libraryKey, sealed, v.blob.aad).toString('hex')).toBe(v.inputs.plaintext);

    // A library-scope blob whose kind contains a slash.
    const libraryAad = blobAad(v.inputs.libraryId, 'library', `voice/${v.inputs.voiceId}`, 1);
    expect(libraryAad).toBe(v.libraryBlob.aad);
    const library = seal(
      libraryKey,
      Buffer.from(v.inputs.plaintext, 'hex'),
      libraryAad,
      Buffer.from(v.inputs.nonce, 'hex')
    );
    expect(library.toString('hex')).toBe(v.libraryBlob.sealed);
    expect(open(libraryKey, library, libraryAad).toString('hex')).toBe(v.inputs.plaintext);
  });

  it("opens every blobV2* vector entry to blob's plaintext", () => {
    const v = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../test/vectors/scribe-crypto-v1.json'),
        'utf8'
      )
    );
    const libraryKey = Buffer.from(v.inputs.libraryKey, 'hex');
    const entries = Object.keys(v).filter((k) => k.startsWith('blobV2'));
    expect(entries).toContain('blobV2');
    for (const name of entries) {
      const sealed = Buffer.from(v[name].sealed, 'hex');
      expect(sealed[4], name).toBe(2);
      expect(v[name].aad, name).toBe(v.blob.aad);
      expect(open(libraryKey, sealed, v[name].aad).toString('hex'), name).toBe(v.inputs.plaintext);
    }
    // And what this implementation seals opens the same way.
    const ours = seal(
      libraryKey,
      Buffer.from(v.inputs.plaintext, 'hex'),
      v.blob.aad,
      Buffer.from(v.inputs.nonce, 'hex'),
      { compressed: true }
    );
    expect(open(libraryKey, ours, v.blob.aad).toString('hex')).toBe(v.inputs.plaintext);
  });

  it('reproduces the vector aad strings and key wraps', () => {
    const v = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../../test/vectors/scribe-crypto-v1.json'),
        'utf8'
      )
    );
    const hex = (s: string) => Buffer.from(s, 'hex');
    expect(keyWrapAad(v.inputs.libraryId, 'password')).toBe(v.wraps.passwordAad);
    expect(keyWrapAad(v.inputs.libraryId, 'recovery')).toBe(v.wraps.recoveryAad);
    expect(blobAad(v.inputs.libraryId, v.inputs.meetingId, 'transcript', 1)).toBe(v.blob.aad);
    const libraryKey = hex(v.inputs.libraryKey);
    const nonce = hex(v.inputs.nonce);
    for (const slot of ['password', 'recovery'] as const) {
      const kek = hex(v[slot].kek);
      const aadStr = v.wraps[`${slot}Aad`];
      const wrap = seal(kek, libraryKey, aadStr, nonce);
      expect(wrap.toString('hex')).toBe(v.wraps[slot]);
      expect(open(kek, hex(v.wraps[slot]), aadStr).equals(libraryKey)).toBe(true);
    }
  });
});
