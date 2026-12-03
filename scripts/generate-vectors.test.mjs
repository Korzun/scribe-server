import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { isBlobV2Key, openV2, render, VECTORS_PATH } from './generate-vectors.mjs';

const committed = () => JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));
const withoutV2 = (v) => Object.fromEntries(Object.entries(v).filter(([k]) => !isBlobV2Key(k)));

test('the committed vectors file equals a fresh generation, version 2 entries aside', () => {
  const v = committed();
  const fresh = JSON.parse(render(v));
  assert.deepEqual(withoutV2(v), withoutV2(fresh));
  // Same keys in the same order: a regeneration never drops or reorders an entry.
  assert.deepEqual(Object.keys(v), Object.keys(fresh));
});

test('the committed file is two-space JSON with a trailing newline', () => {
  const text = readFileSync(VECTORS_PATH, 'utf8');
  assert.equal(text, JSON.stringify(JSON.parse(text), null, 2) + '\n');
});

test("every blobV2* entry, committed or freshly generated, opens to blob's plaintext", () => {
  const v = committed();
  const entries = [
    ...Object.entries(v).filter(([k]) => isBlobV2Key(k)),
    ['fresh blobV2', JSON.parse(render()).blobV2],
  ];
  assert.ok(entries.some(([k]) => k === 'blobV2'));
  for (const [name, entry] of entries) {
    assert.equal(entry.aad, v.blob.aad, name);
    const plain = openV2(v.inputs.libraryKey, entry.aad, entry.sealed);
    assert.equal(plain.toString('hex'), v.inputs.plaintext, name);
  }
});

test("render keeps a version 2 entry it does not produce, such as the Mac's", () => {
  const v = committed();
  const mac = { aad: v.blob.aad, sealed: v.blobV2.sealed };
  const out = JSON.parse(render({ ...v, blobV2Mac: mac }));
  assert.deepEqual(out.blobV2Mac, mac);
  assert.equal(Object.keys(out).at(-1), 'blobV2Mac');
});
