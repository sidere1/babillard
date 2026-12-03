/**
 * Pure client-side crypto + fragment helpers for babillard.
 *
 * These functions intentionally touch no browser APIs beyond the WebCrypto
 * `crypto`/`btoa`/`atob` globals (which also exist in Node), so the same module
 * can be imported and tested in Vitest's Node environment.
 *
 * Security model: the AES-256-GCM key and IV are generated here, stay in the
 * browser, and are serialized into the URL *fragment* (`#k=...&i=...`). A URL
 * fragment is never sent to a server, so the key never leaves the client.
 */

/** Default sizes (bytes). AES-256 key + GCM recommended 96-bit nonce. */
export const KEY_BYTES = 32;
export const IV_BYTES = 12;

/** Generate a cryptographically random key or IV. */
export function randomBytes(count) {
  const out = new Uint8Array(count);
  crypto.getRandomValues(out);
  return out;
}

/** Uint8Array -> base64url (no padding). */
export function bytesToBase64url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url -> Uint8Array. Returns null on malformed input. */
export function base64urlToBytes(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  let b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  let binary;
  try {
    binary = atob(b64);
  } catch {
    return null;
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** AES-256-GCM encrypt. Returns { ciphertext, iv } as base64url strings. */
export async function encrypt(plaintext, keyBytes, ivBytes) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { ciphertext: bytesToBase64url(new Uint8Array(ciphertext)), iv: bytesToBase64url(ivBytes) };
}

/** AES-256-GCM decrypt. Throws (IntegrityError) if the key is wrong / data tampered. */
export async function decrypt(ciphertextB64, ivB64, keyBytes) {
  const ciphertext = base64urlToBytes(ciphertextB64);
  const iv = base64urlToBytes(ivB64);
  if (!ciphertext || !iv) throw new Error('Malformed ciphertext or IV');
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return new TextDecoder().decode(plain);
}

/** Build the `#k=...&i=...` fragment for a share link. */
export function buildFragment(keyBytes, ivBytes) {
  return `#k=${bytesToBase64url(keyBytes)}&i=${bytesToBase64url(ivBytes)}`;
}

/** Parse a fragment back into raw key/IV bytes. Returns null if missing/invalid. */
export function parseFragment(fragment) {
  const clean = fragment.replace(/^#/, '');
  const params = new URLSearchParams(clean);
  const k = params.get('k');
  const i = params.get('i');
  if (!k || !i) return null;
  const keyBytes = base64urlToBytes(k);
  const ivBytes = base64urlToBytes(i);
  if (!keyBytes || !ivBytes || keyBytes.length !== KEY_BYTES || ivBytes.length !== IV_BYTES) return null;
  return { keyBytes, ivBytes };
}
