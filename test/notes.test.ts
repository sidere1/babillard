import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { notesRouter } from '../src/notes.js';
import { createStore } from '../src/store.js';

const DAY = 24 * 60 * 60 * 1000;

function makeApp() {
  const app = new Hono();
  app.route('/api', notesRouter(createStore()));
  return app;
}

const validBody = (overrides = {}) =>
  JSON.stringify({
    ciphertext: 'AAECAwQFBgcICQoLDA0ODw',
    iv: 'AAECAwQFBgcICQoL',
    read_count: 1,
    expires_at: Date.now() + DAY,
    ...overrides,
  });

describe('notes API', () => {
  let app: Hono;

  beforeEach(() => {
    app = makeApp();
  });

  it('creates a note and returns an id', async () => {
    const res = await app.request('/api/notes', { method: 'POST', body: validBody(), headers: { 'Content-Type': 'application/json' } });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.id).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('rejects invalid payloads', async () => {
    const bads = [
      { ...JSON.parse(validBody()), read_count: 0 },
      { ...JSON.parse(validBody()), read_count: 99 },
      { ...JSON.parse(validBody()), expires_at: Date.now() },
      { ...JSON.parse(validBody()), ciphertext: 'not valid b64!!' },
      { ...JSON.parse(validBody()), iv: 'x' },
    ];
    for (const body of bads) {
      const res = await app.request('/api/notes', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
      expect(res.status).toBe(400);
    }
  });

  it('returns note status without content', async () => {
    const created = await (await app.request('/api/notes', { method: 'POST', body: validBody(), headers: { 'Content-Type': 'application/json' } })).json();
    const res = await app.request(`/api/notes/${created.id}`);
    expect(res.status).toBe(200);
    const meta = await res.json();
    expect(meta).toEqual({ id: created.id, status: 'active', readsLeft: 1, size: 0 });
    expect(meta.ciphertext).toBeUndefined();
  });

  it('delivers ciphertext to the single winner of a burn-after-read note', async () => {
    const created = await (await app.request('/api/notes', { method: 'POST', body: validBody(), headers: { 'Content-Type': 'application/json' } })).json();

    const first = await app.request(`/api/notes/${created.id}/read`, { method: 'POST' });
    expect(first.status).toBe(200);
    expect((await first.json()).ciphertext).toBe('AAECAwQFBgcICQoLDA0ODw');

    const second = await app.request(`/api/notes/${created.id}/read`, { method: 'POST' });
    expect(second.status).toBe(410);
  });

  it('supports multi-read notes before burning', async () => {
    const created = await (await app.request('/api/notes', { method: 'POST', body: validBody({ read_count: 2 }), headers: { 'Content-Type': 'application/json' } })).json();

    const r1 = await (await app.request(`/api/notes/${created.id}/read`, { method: 'POST' })).json();
    expect(r1.readsLeft).toBe(1);

    const r2 = await (await app.request(`/api/notes/${created.id}/read`, { method: 'POST' })).json();
    expect(r2.status).toBe('burned');
    expect(r2.ciphertext).toBeTruthy();
  });

  it('returns 404 for an unknown note', async () => {
    expect((await app.request('/api/notes/unknown/read', { method: 'POST' })).status).toBe(404);
    expect((await app.request('/api/notes/unknown')).status).toBe(404);
  });

  it('streams an initial live status event over SSE', async () => {
    const created = await (await app.request('/api/notes', { method: 'POST', body: validBody(), headers: { 'Content-Type': 'application/json' } })).json();
    const res = await app.request(`/api/notes/${created.id}/events`);
    expect(res.status).toBe(200);

    const reader = res.body.getReader();
    const { value } = await reader.read();
    const event = new TextDecoder().decode(value);
    expect(event).toContain('event: update');
    expect(event).toContain('"status":"active"');
    expect(event).toContain('"readsLeft":1');
    await reader.cancel();

    // An unknown note has no live stream.
    expect((await app.request('/api/notes/unknown/events')).status).toBe(404);
  });

  it('rate-limits burst creation', async () => {
    let last = 429;
    for (let i = 0; i < 25; i++) {
      const res = await app.request('/api/notes', { method: 'POST', body: validBody(), headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '1.2.3.4' } });
      last = res.status;
    }
    expect(last).toBe(429);
  });
});
