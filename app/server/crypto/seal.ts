import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { deflateRawSync, inflateRawSync } from 'zlib';

/**
 * The sealed-blob container (design spec §3). Every client-encrypted object
 * the vault stores, key wraps included, uses this one layout:
 *
 *   "SCRB" (4 ASCII bytes) | version | nonce (12) | AES-256-GCM ciphertext | tag (16)
 *
 * Version 0x01 seals the plaintext itself. Version 0x02 seals raw DEFLATE
 * (RFC 1951: no zlib or gzip header) of the plaintext, for the large JSON
 * artifacts the Mac syncs; everything else, the AAD included, is identical.
 * Key wraps and token wraps are always version 1.
 *
 * The Swift (CryptoKit) and browser (WebCrypto) implementations must produce
 * and accept exactly these bytes; test/vectors/scribe-crypto-v1.json pins it.
 * No logging lives in crypto/: nothing here may ever emit key or plaintext.
 */

const MAGIC = Buffer.from('SCRB', 'ascii');
const VERSION_PLAIN = 0x01;
const VERSION_COMPRESSED = 0x02;
const NONCE_LENGTH = 12;
/** AES-GCM authentication tag length: the last 16 bytes of every sealed blob. */
export const TAG_LENGTH = 16;

/** Bytes before the ciphertext: magic (4) + version (1) + nonce (12). */
export const SEAL_HEADER_LENGTH = MAGIC.length + 1 + NONCE_LENGTH;

/**
 * The most a version 2 payload may inflate to. Far above any artifact the Mac
 * writes (an 85-minute meeting's diarization is ~41 MB), low enough that a
 * small crafted payload cannot make the vault allocate without bound.
 */
export const MAX_INFLATED_LENGTH = 256 * 1024 * 1024;

/** The container versions a sealed blob may carry. */
export type SealVersion = 1 | 2;

export type SealFailure = 'bad_magic' | 'bad_version' | 'auth_failed' | 'too_short' | 'bad_payload';

/** Why a blob could not be opened; `reason` is safe to log, nothing else is carried. */
export class SealError extends Error {
  constructor(readonly reason: SealFailure) {
    super(`seal: ${reason}`);
    this.name = 'SealError';
  }
}

/**
 * Encrypts `plaintext` under a 32-byte `key`, binding the UTF-8 `aad` string.
 * The AAD ties a ciphertext to its place (library, scope, kind, revision), so
 * the server cannot swap one blob for another without the client noticing.
 * `nonce` is only for the deterministic test vectors; production callers omit
 * it and get a fresh random 12-byte nonce. `compressed` produces version 2
 * (deflate, then seal); the default is version 1.
 */
export function seal(
  key: Buffer,
  plaintext: Buffer,
  aad: string,
  nonce?: Buffer,
  options: { compressed?: boolean } = {}
): Buffer {
  return options.compressed
    ? sealRaw(VERSION_COMPRESSED, key, deflateRawSync(plaintext), aad, nonce)
    : sealRaw(VERSION_PLAIN, key, plaintext, aad, nonce);
}

/**
 * Seals `payload` as it is under any version byte. Internal: exported only so
 * tests can build a version 2 blob whose authenticated payload is not DEFLATE.
 */
export function sealRaw(
  version: number,
  key: Buffer,
  payload: Buffer,
  aad: string,
  nonce?: Buffer
): Buffer {
  const iv = nonce ?? randomBytes(NONCE_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
  return Buffer.concat([MAGIC, Buffer.from([version]), iv, ciphertext, cipher.getAuthTag()]);
}

/**
 * Decrypts a sealed blob of version 1 or 2 and returns the plaintext. Throws
 * SealError: `too_short` when it cannot hold a header and tag, `bad_magic` /
 * `bad_version` for foreign or future formats, `auth_failed` for a wrong key,
 * wrong AAD or any tampered byte, and (version 2) `bad_payload` when the
 * authenticated payload does not inflate or would inflate past
 * MAX_INFLATED_LENGTH. Authentication always comes first: bytes that have not
 * authenticated are never inflated.
 */
export function open(key: Buffer, blob: Buffer, aad: string): Buffer {
  if (blob.length < SEAL_HEADER_LENGTH + TAG_LENGTH) throw new SealError('too_short');
  if (!blob.subarray(0, MAGIC.length).equals(MAGIC)) throw new SealError('bad_magic');
  const version = blob[MAGIC.length];
  if (version !== VERSION_PLAIN && version !== VERSION_COMPRESSED) {
    throw new SealError('bad_version');
  }
  const payload = decrypt(key, blob, aad);
  if (version === VERSION_PLAIN) return payload;
  try {
    return inflateRawSync(payload, { maxOutputLength: MAX_INFLATED_LENGTH });
  } catch {
    throw new SealError('bad_payload');
  }
}

/** AES-GCM decryption of a blob whose header has been checked; throws `auth_failed`. */
function decrypt(key: Buffer, blob: Buffer, aad: string): Buffer {
  const nonce = blob.subarray(MAGIC.length + 1, SEAL_HEADER_LENGTH);
  const tag = blob.subarray(blob.length - TAG_LENGTH);
  const ciphertext = blob.subarray(SEAL_HEADER_LENGTH, blob.length - TAG_LENGTH);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new SealError('auth_failed');
  }
}

/**
 * True when the bytes start with "SCRB" and one of `versions` (by default 1 or
 * 2). Looks at the first five bytes only; it says nothing about whether the
 * blob authenticates. The vault uses it to reject plaintext uploads without
 * holding any key; the key-wrap validators pass `[1]`.
 */
export function isSealed(bytes: Buffer, versions: readonly SealVersion[] = [1, 2]): boolean {
  return (
    bytes.length >= MAGIC.length + 1 &&
    bytes.subarray(0, MAGIC.length).equals(MAGIC) &&
    (versions as readonly number[]).includes(bytes[MAGIC.length])
  );
}

/** AAD for a wrapped Library Key: `<libraryId>/keys/<slot>` (spec §3). */
export function keyWrapAad(libraryId: string, slot: 'password' | 'recovery'): string {
  return `${libraryId}/keys/${slot}`;
}

/**
 * AAD for a stored blob: `<libraryId>/<scope>/<kind>/<revision>` (spec §3),
 * where `scope` is a meeting UUID or the literal `library`.
 */
export function blobAad(libraryId: string, scope: string, kind: string, revision: number): string {
  return `${libraryId}/${scope}/${kind}/${revision}`;
}

/** The secret kinds whose rows wrap the Library Key for an MCP client (spec §10). */
export type TokenWrapKind = 'code' | 'access' | 'refresh';

/**
 * AAD for the Library Key wrapped under one MCP secret's derived key:
 * `<libraryId>/mcp/<kind>/<hash of the secret>`. Bound to the hash so a wrap
 * cannot be moved from one row to another. The browser seals the code's wrap
 * with the same string (`app/client/src/lib/seal.ts`).
 */
export function tokenWrapAad(libraryId: string, kind: TokenWrapKind, hash: string): string {
  return `${libraryId}/mcp/${kind}/${hash}`;
}

/**
 * AAD for one sealed assistant-call entry: `<libraryId>/assistant-calls/<id>`
 * (assistant activity design §1), so an entry cannot be moved to another row.
 * The browser opens it with the same string (`app/client/src/lib/seal.ts`).
 */
export function assistantCallAad(libraryId: string, id: string): string {
  return `${libraryId}/assistant-calls/${id}`;
}
