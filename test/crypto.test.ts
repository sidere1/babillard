import { describe, it, expect } from 'vitest';
import {
  randomBytes,
  encrypt,
  decrypt,
  bytesToBase64url,
  base64urlToBytes,
  buildFragment,
  parseFragment,
  KEY_BYTES,
  IV_BYTES,
} from '../public/lib/crypto.js';

describe('crypto round-trip', () => {
  it('encrypts and decrypts a message with a random key', async () => {
    const key = randomBytes(KEY_BYTES);
    const iv = randomBytes(IV_BYTES);
    const plaintext = 'hunter2:AKIA-SECRET-key/2026';

    const { ciphertext } = await encrypt(plaintext, key, iv);
    const recovered = await decrypt(ciphertext, bytesToBase64url(iv), key);

    expect(recovered).toBe(plaintext);
    expect(ciphertext).not.toContain('hunter2');
  });

  it('fails to decrypt with the wrong key (integrity protection)', async () => {
    const key = randomBytes(KEY_BYTES);
    const iv = randomBytes(IV_BYTES);
    const wrongKey = randomBytes(KEY_BYTES);

    const { ciphertext } = await encrypt('secret', key, iv);
    await expect(decrypt(ciphertext, bytesToBase64url(iv), wrongKey)).rejects.toThrow();
  });
});

describe('base64url helpers', () => {
  it('round-trips bytes', () => {
    const bytes = randomBytes(64);
    expect(base64urlToBytes(bytesToBase64url(bytes))).toEqual(bytes);
  });

  it('produces URL-safe output (no +, / or padding)', () => {
    const encoded = bytesToBase64url(new Uint8Array([0xfb, 0xff, 0xfe]));
    expect(encoded).not.toMatch(/[+/=]/);
  });

  it('rejects malformed base64url', () => {
    expect(base64urlToBytes('not!base64!!')).toBeNull();
  });
});

describe('fragment', () => {
  it('builds and parses a fragment with key + iv', () => {
    const key = randomBytes(KEY_BYTES);
    const iv = randomBytes(IV_BYTES);
    const fragment = buildFragment(key, iv);
    const parsed = parseFragment(fragment);
    expect(parsed).not.toBeNull();
    expect(parsed.keyBytes).toEqual(key);
    expect(parsed.ivBytes).toEqual(iv);
  });

  it('returns null when the fragment is incomplete', () => {
    expect(parseFragment('')).toBeNull();
    expect(parseFragment('#k=AAAA')).toBeNull();
  });

  it('returns null when key length is wrong', () => {
    const iv = randomBytes(IV_BYTES);
    expect(parseFragment(`#k=${bytesToBase64url(new Uint8Array(8))}&i=${bytesToBase64url(iv)}`)).toBeNull();
  });
});
