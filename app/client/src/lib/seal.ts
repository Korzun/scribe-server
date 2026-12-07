/**
 * The sealed-blob container (design spec §3), the browser twin of the server's
 * `crypto/seal.ts`, over WebCrypto. Every client-encrypted object the vault
 * stores, key wraps included, uses this one layout:
 *
 *   "SCRB" (4 ASCII bytes) | version | nonce (12) | AES-256-GCM ciphertext | tag (16)
 *
 * WebCrypto's AES-GCM output is `ciphertext | tag` already, so the container
 * is just the header prepended. Version 1 seals the payload as it is; version
 * 2, which the Macs write for large artifacts, seals it raw-DEFLATE-compressed,
 * and `open` inflates it. test/vectors/scribe-crypto-v1.json pins it.
 * No logging lives here: nothing may ever emit key or plaintext.
 */

const MAGIC = new Uint8Array([0x53, 0x43, 0x52, 0x42]); // "SCRB"
const VERSION = 0x01;
const VERSION_COMPRESSED = 0x02;
/** The most a version 2 payload may inflate to, the server's cap: far above any artifact. */
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
const NONCE_LENGTH = 12;
const encoder = new TextEncoder();

/** AES-GCM authentication tag length: the last 16 bytes of every sealed blob. */
export const TAG_LENGTH = 16;

/** Bytes before the ciphertext: magic (4) + version (1) + nonce (12). */
export const SEAL_HEADER_LENGTH = MAGIC.length + 1 + NONCE_LENGTH;

export type SealFailure = 'bad_magic' | 'bad_version' | 'auth_failed' | 'too_short' | 'bad_payload';

/**
 * A key to seal or open with: 32 raw bytes, or a WebCrypto AES-GCM key (the
 * browser's non-extractable device key, whose bytes no script can read).
 */
export type SealKey = Uint8Array | CryptoKey;

/** Why a blob could not be opened; `reason` is safe to show, nothing else is carried. */
export class SealError extends Error {
  constructor(readonly reason: SealFailure) {
    super(`seal: ${reason}`);
    this.name = 'SealError';
  }
}

/** WebCrypto's BufferSource typing wants an ArrayBuffer-backed view. */
const buf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => Uint8Array.from(bytes);

const importAesKey = (key: SealKey, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> =>
  key instanceof Uint8Array
    ? crypto.subtle.importKey('raw', buf(key), 'AES-GCM', false, [usage])
    : Promise.resolve(key);

const hasMagic = (bytes: Uint8Array) => MAGIC.every((b, i) => bytes[i] === b);

/**
 * Encrypts `plaintext` under a 32-byte `key`, binding the UTF-8 `aad` string.
 * The AAD ties a ciphertext to its place (library, scope, kind, revision), so
 * the server cannot swap one blob for another without the client noticing.
 * `nonce` is only for the deterministic test vectors; production callers omit
 * it and get a fresh random 12-byte nonce.
 */
export async function seal(
  key: SealKey,
  plaintext: Uint8Array,
  aad: string,
  nonce?: Uint8Array
): Promise<Uint8Array> {
  const iv = nonce ? buf(nonce) : crypto.getRandomValues(new Uint8Array(NONCE_LENGTH));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(aad), tagLength: TAG_LENGTH * 8 },
    await importAesKey(key, 'encrypt'),
    buf(plaintext)
  );
  const out = new Uint8Array(SEAL_HEADER_LENGTH + sealed.byteLength);
  out.set(MAGIC, 0);
  out[MAGIC.length] = VERSION;
  out.set(iv, MAGIC.length + 1);
  out.set(new Uint8Array(sealed), SEAL_HEADER_LENGTH);
  return out;
}

/**
 * Decrypts a sealed blob. Rejects with SealError: `too_short` when it cannot
 * hold a header and tag, `bad_magic` / `bad_version` for foreign or future
 * formats, `auth_failed` for a wrong key, wrong AAD or any tampered byte, and
 * (version 2) `bad_payload` when the authenticated payload does not inflate
 * or inflates past `MAX_INFLATED_BYTES`.
 */
export async function open(key: SealKey, blob: Uint8Array, aad: string): Promise<Uint8Array> {
  if (blob.length < SEAL_HEADER_LENGTH + TAG_LENGTH) throw new SealError('too_short');
  if (!hasMagic(blob)) throw new SealError('bad_magic');
  const version = blob[MAGIC.length];
  if (version !== VERSION && version !== VERSION_COMPRESSED) throw new SealError('bad_version');
  const iv = buf(blob.subarray(MAGIC.length + 1, SEAL_HEADER_LENGTH));
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(aad), tagLength: TAG_LENGTH * 8 },
      await importAesKey(key, 'decrypt'),
      buf(blob.subarray(SEAL_HEADER_LENGTH))
    );
    const payload = new Uint8Array(plain);
    return version === VERSION_COMPRESSED ? await inflate(payload) : payload;
  } catch (err) {
    if (err instanceof SealError) throw err;
    throw new SealError('auth_failed');
  }
}

/** One chunk as a stream (jsdom's Blob has no `stream()`). */
const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(buf(bytes));
      controller.close();
    },
  });

/** Raw DEFLATE, stopped (as `bad_payload`) the moment it passes the cap. */
async function inflate(payload: Uint8Array): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const stream = streamOf(payload).pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_INFLATED_BYTES) {
        await reader.cancel();
        throw new SealError('bad_payload');
      }
      chunks.push(value);
    }
  } catch {
    throw new SealError('bad_payload');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * True when the bytes start with "SCRB" and version 1. Looks at the first five
 * bytes only; it says nothing about whether the blob authenticates.
 */
export function isSealed(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length + 1 && hasMagic(bytes) && bytes[MAGIC.length] === VERSION;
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

/**
 * AAD for the Library Key sealed under this browser's device key and parked
 * with its session (web library design §1): `<libraryId>/unlock/<sessionId>`,
 * so a bundle cannot be replayed into another session.
 */
export function unlockBundleAad(libraryId: string, sessionId: string): string {
  return `${libraryId}/unlock/${sessionId}`;
}

/** The secret kinds whose rows wrap the Library Key for an MCP client (spec §10). */
export type TokenWrapKind = 'code' | 'access' | 'refresh';

/**
 * AAD for the Library Key wrapped under one MCP secret's derived key:
 * `<libraryId>/mcp/<kind>/<hash of the secret>`, the server's
 * `crypto/seal.ts` string. The consent page seals the code's wrap with it.
 */
export function tokenWrapAad(libraryId: string, kind: TokenWrapKind, hash: string): string {
  return `${libraryId}/mcp/${kind}/${hash}`;
}

/**
 * AAD for one assistant-call entry, as the vault seals it:
 * `<libraryId>/assistant-calls/<id>` (assistant activity design §1).
 */
export const assistantCallAad = (libraryId: string, id: string): string =>
  `${libraryId}/assistant-calls/${id}`;
