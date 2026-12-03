/**
 * Pure helper to render a scrambled "encrypted-looking" block while a message
 * is being decrypted. Kept free of DOM/WebCrypto so it can be unit tested.
 *
 * Uses Math.random because this is purely cosmetic decoration — never for
 * security. (The actual key/IV come from crypto.getRandomValues via crypto.js.)
 */

const CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Random alphanumeric string used as the pending-decryption placeholder. */
export function fakeCipherText(length = 220) {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CHARSET[Math.floor(Math.random() * CHARSET.length)];
  }
  return out;
}
