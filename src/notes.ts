import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Store } from './store.js';

// Enforced input limits (server-side).
const MAX_PAYLOAD_BYTES = 64 * 1024; // ciphertext + iv must stay well under this
const MAX_READS = 10;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
/** base64url regex (permissive; used for a sanity check, not token parity). */
const B64URL = /^[A-Za-z0-9_-]+$/;
/** AES-GCM uses a 96-bit nonce → base64url is exactly 16 characters. */
const IV_LENGTH = 16;
/** Minimum plausible ciphertext length (any message yields a 16-byte GCM tag). */
const MIN_CIPHERTEXT_LENGTH = 4;

// Sliding-window rate limiter keyed by client IP. Simple and in-memory; buckets
// are pruned on access, so memory stays bounded in practice.
function createLimiter(windowMs: number, max: number) {
  const buckets = new Map<string, number[]>();
  return (ip: string): boolean => {
    const now = Date.now();
    const hits = (buckets.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (hits.length >= max) {
      buckets.set(ip, hits);
      return true;
    }
    hits.push(now);
    buckets.set(ip, hits);
    return false;
  };
}

/** Build the notes router bound to a concrete store. */
export function notesRouter(store: Store): Hono {
  const app = new Hono();
  const limited = createLimiter(60_000, 20);

  const clientIp = (c: { req: { header: (n: string) => string | undefined } }): string =>
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';

  app.post('/notes', async (c) => {
    if (limited(clientIp(c))) {
      return c.json({ error: 'Too many requests' }, 429);
    }
    if (Number(c.req.header('content-length') ?? 0) > MAX_PAYLOAD_BYTES) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    let b: Record<string, unknown>;
    try {
      b = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON' }, 400);
    }

    const { ciphertext, iv, expires_at, read_count } = b;
    if (
      typeof ciphertext !== 'string' ||
      !B64URL.test(ciphertext) ||
      ciphertext.length < MIN_CIPHERTEXT_LENGTH ||
      ciphertext.length > MAX_PAYLOAD_BYTES ||
      typeof iv !== 'string' ||
      iv.length !== IV_LENGTH ||
      !B64URL.test(iv) ||
      typeof expires_at !== 'number' ||
      !Number.isFinite(expires_at) ||
      expires_at <= Date.now() ||
      expires_at - Date.now() > MAX_AGE_MS ||
      typeof read_count !== 'number' ||
      !Number.isInteger(read_count) ||
      read_count < 1 ||
      read_count > MAX_READS
    ) {
      return c.json({ error: 'Invalid payload' }, 400);
    }

    const note = store.create({ ciphertext, iv, expires_at, read_count });
    return c.json({ id: note.id, expires_at: note.expires_at, read_count: note.read_count }, 201);
  });

  // Metadata + status. Never returns content, so it is safe for any viewer.
  app.get('/notes/:id', (c) => {
    const meta = store.status(c.req.param('id'));
    if (!meta) return c.json({ error: 'Not found' }, 404);
    return c.json({
      id: c.req.param('id'),
      status: meta.status,
      readsLeft: meta.status === 'active' ? meta.read_count : 0,
      size: meta.size,
    });
  });

  // Atomically consume one read and deliver the ciphertext to the winner.
  app.post('/notes/:id/read', (c) => {
    const outcome = store.read(c.req.param('id'));
    if (!outcome) return c.json({ error: 'Not found' }, 404);
    if (outcome.ciphertext && outcome.iv) {
      return c.json({
        status: outcome.status,
        readsLeft: outcome.readsLeft,
        ciphertext: outcome.ciphertext,
        iv: outcome.iv,
      });
    }
    return c.json({ status: outcome.status, readsLeft: 0, error: 'Note already consumed or expired' }, 410);
  });

  // Live read-count updates to everyone currently viewing the note.
  app.get('/notes/:id/events', (c) => {
    const id = c.req.param('id');
    const initial = store.status(id);
    if (!initial) return c.json({ error: 'Not found' }, 404);

    return streamSSE(c, async (stream) => {
      const send = (status: string, readsLeft: number) => {
        stream.writeSSE({ data: JSON.stringify({ status, readsLeft }), event: 'update' });
      };
      send(initial.status, initial.status === 'active' ? initial.read_count : 0);
      const unsub = store.subscribe(id, (event) => send(event.status, event.readsLeft));
      stream.onAbort(unsub);
      // Heartbeat keeps the connection alive through idle periods.
      while (true) {
        await stream.sleep(25_000);
      }
    });
  });

  return app;
}
