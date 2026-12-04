import { describe, it, expect } from 'vitest';
import { createStore } from '../src/store.js';

const future = (ms = 60_000) => Date.now() + ms;
const note = () => ({ ciphertext: 'AAA', iv: 'BBB', expires_at: future(), read_count: 1 });

describe('store', () => {
  it('creates and reads a note', () => {
    const store = createStore();
    const created = store.create(note());
    const status = store.status(created.id);
    expect(status).toEqual({ status: 'active', read_count: 1, size: 0 });
  });

  it('returns null for an unknown note', () => {
    const store = createStore();
    expect(store.status('nope')).toBeNull();
    expect(store.read('nope')).toBeNull();
  });

  it('reports an approximate plaintext size derived from ciphertext length', () => {
    const store = createStore();
    const created = store.create({ ...note(), ciphertext: 'A'.repeat(60) });
    // 60 b64url chars ≈ 45 bytes, minus the 16-byte GCM tag = 29.
    expect(store.status(created.id)).toEqual({ status: 'active', read_count: 1, size: 29 });
  });

  it('burns a burn-after-reading note on the first read and delivers ciphertext once', () => {
    const store = createStore();
    const created = store.create(note());

    const first = store.read(created.id);
    expect(first?.ciphertext).toBe('AAA');
    expect(first?.status).toBe('burned');
    expect(first?.readsLeft).toBe(0);

    const second = store.read(created.id);
    expect(second?.status).toBe('burned');
    expect(second?.ciphertext).toBeUndefined();
  });

  it('honours a multi-read note and burns on the final read', () => {
    const store = createStore();
    const created = store.create({ ...note(), read_count: 2 });

    const first = store.read(created.id);
    expect(first?.readsLeft).toBe(1);
    expect(first?.status).toBe('active');

    const last = store.read(created.id);
    expect(last?.readsLeft).toBe(0);
    expect(last?.status).toBe('burned');

    const after = store.read(created.id);
    expect(after?.ciphertext).toBeUndefined();
  });

  it('does not deliver an expired note', () => {
    const store = createStore();
    const created = store.create({ ...note(), expires_at: Date.now() - 1000 });
    const outcome = store.read(created.id);
    expect(outcome?.status).toBe('expired');
    expect(outcome?.ciphertext).toBeUndefined();
  });

  it('broadcasts to subscribers on read', () => {
    const store = createStore();
    const created = store.create(note());
    const events: unknown[] = [];
    store.subscribe(created.id, (ev) => events.push(ev));

    store.read(created.id);
    expect(events).toEqual([{ status: 'burned', readsLeft: 0 }]);
  });
});
