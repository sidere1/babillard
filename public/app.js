/**
 * babillard frontend app.
 *
 * Two views, routed client-side by pathname:
 *   - "/"        : composer — type a secret, encrypt locally, get a share link.
 *   - "/notes/X" : reader   — confirm intent, then decrypt the AES-GCM payload
 *                            with the key carried in the URL fragment.
 *
 * The plaintext never leaves the browser except as ciphertext.
 */
import {
  randomBytes,
  encrypt,
  decrypt,
  buildFragment,
  parseFragment,
  KEY_BYTES,
  IV_BYTES,
} from './lib/crypto.js';
import { fakeCipherText } from './lib/cipherText.js';
import { resolveView } from './lib/view.js';

const $ = (sel) => document.querySelector(sel);

/** Show the resolved view: note reader hides the composer and vice versa. */
function show(view) {
  $('#composer-view').classList.toggle('hidden', view === 'reader');
  $('#reader-view').classList.toggle('hidden', view !== 'reader');
}

const DEGREES = ['Immediately after reading', '1 hour', '12 hours', '24 hours', '7 days'];

function degreesToMs(label) {
  const table = {
    'Immediately after reading': 0, // n/a — burn after first read
    '1 hour': 60 * 60 * 1000,
    '12 hours': 12 * 60 * 60 * 1000,
    '24 hours': 24 * 60 * 60 * 1000,
    '7 days': 7 * 24 * 60 * 60 * 1000,
  };
  return table[label] ?? 0;
}

function setupComposer() {
  const form = $('#composer-form');
  const text = $('#note-text');
  const reads = $('#max-reads');
  const expiry = $('#expiry');
  DEGREES.forEach((label) => expiry.add(new Option(label, label)));
  const status = $('#composer-status');
  const result = $('#composer-result');
  const link = $('#share-link');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const plaintext = text.value.trim();
    if (!plaintext) {
      status.textContent = 'Enter a secret first.';
      return;
    }

    const burnImmediately = expiry.value === DEGREES[0];
    const readCount = burnImmediately ? 1 : Number(reads.value);
    const expiresAt =
      Date.now() + (burnImmediately ? 60 * 60 * 1000 : degreesToMs(expiry.value));

    status.textContent = 'Encrypting…';
    try {
      const keyBytes = randomBytes(KEY_BYTES);
      const ivBytes = randomBytes(IV_BYTES);
      const { ciphertext, iv } = await encrypt(plaintext, keyBytes, ivBytes);

      const res = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ciphertext, iv, read_count: readCount, expires_at: expiresAt }),
      });
      const data = await res.json();
      if (!res.ok) {
        status.textContent = `Could not create note: ${data.error ?? res.status}`;
        return;
      }

      const url = `${location.origin}/notes/${data.id}${buildFragment(keyBytes, ivBytes)}`;
      link.value = url;
      result.hidden = false;
      status.textContent = 'Note created. Share this link; it self-destructs — copy and send it privately.';
      text.value = '';
    } catch (err) {
      status.textContent = `Encryption or request failed: ${err.message}`;
    }
  });

  $('#copy-link').addEventListener('click', async () => {
    if (!link.value) return;
    await navigator.clipboard.writeText(link.value);
    const btn = $('#copy-link');
    btn.textContent = 'Copied!';
    setTimeout(() => (btn.textContent = 'Copy link'), 1500);
  });

  // Re-enable the reads selector only for timed expiry options.
  expiry.addEventListener('change', () => {
    reads.disabled = expiry.value === DEGREES[0];
  });
  reads.disabled = expiry.value === DEGREES[0];
}

async function setupReader() {
  const id = location.pathname.split('/').filter(Boolean)[1];
  const frag = parseFragment(location.hash);
  const statusEl = $('#reader-status');
  const countEl = $('#reader-count');
  const revealBtn = $('#reveal-btn');
  const secretEl = $('#secret');
  const copyBtn = $('#copy-secret');
  const copyLabel = copyBtn.querySelector('span');

  // Show the "decrypting" placeholder right away so the secret box is never
  // empty before the reader is interacted with. It gets re-sized to the message
  // and then swapped to the real plaintext seamlessly.
  secretEl.textContent = fakeCipherText();

  if (!frag) {
    statusEl.textContent = 'Missing decryption key. The fragment (#k=…&i=…) is required — open the full link.';
    revealBtn.disabled = true;
    secretEl.classList.add('hidden');
    return;
  }

  const load = async () => {
    const res = await fetch(`/api/notes/${id}`);
    if (res.status === 404) {
      statusEl.textContent = 'This note does not exist.';
      revealBtn.disabled = true;
      secretEl.classList.add('hidden');
      return null;
    }
    const data = await res.json();
    statusEl.textContent = `Status: ${data.status}`;
    countEl.textContent = data.readsLeft;
    return data;
  };
  const meta = await load();
  // Size the placeholder to match the real message length (derived from the
  // server's `size`), so swapping to the plaintext is seamless. A non-active
  // note has nothing to reveal, so hide the block and disable the button.
  if (meta && meta.status !== 'active') {
    secretEl.classList.add('hidden');
    revealBtn.disabled = true;
    // A freshly-loaded note that's already spent gets the status box straight
    // away ("Message destroyed"), so the reader is in its final state too.
    revealBtn.textContent = 'Message destroyed';
    revealBtn.classList.add('reveal-done');
  } else if (meta) {
    secretEl.textContent = fakeCipherText(meta.size);
  }

  // Live updates over SSE (everyone viewing sees the count move in real time).
  const events = new EventSource(`/api/notes/${id}/events`);
  events.addEventListener('update', (e) => {
    const data = JSON.parse(e.data);
    countEl.textContent = data.readsLeft;
    statusEl.textContent = `Status: ${data.status}`;
    if (data.status !== 'active') revealBtn.disabled = true;
  });

  revealBtn.addEventListener('click', async () => {
    revealBtn.disabled = true;
    statusEl.textContent = 'Destroying remote copy and decrypting locally…';
    try {
      const res = await fetch(`/api/notes/${id}/read`, { method: 'POST' });
      const data = await res.json();
      // Reflect the new count immediately — don't rely on the SSE stream, which
      // we close below after decrypting. (Other open viewers get it via SSE.)
      countEl.textContent = data.readsLeft;
      if (!res.ok || !data.ciphertext) {
        secretEl.classList.add('hidden');
        statusEl.textContent = data?.status === 'burned' ? 'This note has already been consumed.' : (data?.error ?? 'This note has already been consumed.');
        return;
      }
      const plaintext = await decrypt(data.ciphertext, data.iv, frag.keyBytes);
      // Seamless swap from the placeholder to the real plaintext.
      secretEl.textContent = plaintext;
      copyBtn.hidden = false;
      // Keep the status line reflecting the note state instead of showing a
      // reads-remaining sentence (which already appears below in the counter).
      statusEl.textContent = `Status: ${data.status}`;
      // Turn the reveal box into an inert, same-size status box so the layout
      // stays put: it reports the post-read state instead of collapsing away.
      revealBtn.textContent =
        data.readsLeft > 0 ? 'Read count has been updated' : 'Message destroyed';
      revealBtn.disabled = true;
      revealBtn.classList.add('reveal-done');
      events.close();
    } catch (err) {
      secretEl.classList.add('hidden');
      statusEl.textContent = `Could not decrypt: ${err.message}`;
      revealBtn.disabled = false;
    }
  });

  copyBtn.addEventListener('click', async () => {
    const text = secretEl.textContent;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    copyLabel.textContent = 'Copied!';
    copyBtn.classList.add('copied');
    setTimeout(() => {
      copyLabel.textContent = 'Copy';
      copyBtn.classList.remove('copied');
    }, 1500);
  });
}

function init() {
  const view = resolveView(location.pathname);
  show(view);
  if (view === 'reader') {
    setupReader();
  } else {
    setupComposer();
  }
}

init();
