import { randomBytes } from 'node:crypto';

/** Server-side statuses for a note. */
export type NoteStatus = 'active' | 'burned' | 'expired';

/**
 * A note as stored on the server.
 *
 * Only ciphertext and metadata live here. The AES-GCM key and IV never leave
 * the browser (they live in the share-link fragment), so a compromised server
 * still only holds undecryptable ciphertext.
 */
export interface Note {
  id: string;
  ciphertext: string; // base64url
  iv: string; // base64url
  created_at: number; // epoch ms
  expires_at: number; // epoch ms
  read_count: number; // remaining reads before burn
  status: NoteStatus;
  /** Live subscribers for SSE broadcast (rendering only; never carries content). */
  subscribers: Set<(event: LiveEvent) => void>;
}

/** Public fields pushed over SSE so every open viewer sees live updates. */
export interface LiveEvent {
  status: NoteStatus;
  readsLeft: number;
}

export interface ReadOutcome {
  status: NoteStatus;
  readsLeft: number;
  /** Present only to the consuming request that succeeds in reading the note. */
  ciphertext?: string;
  iv?: string;
}

/** Payload accepted from clients when creating a note. */
export interface CreateNoteInput {
  ciphertext: string;
  iv: string;
  expires_at: number;
  read_count: number;
}

export function randomId(): string {
  return randomBytes(16).toString('base64url');
}

/**
 * In-memory note store.
 *
 * Notes are disposable by design (burn-after-reading), so there is no need for
 * durable storage. Atomicity is trivial here because a single Node process
 * never interleaves the synchronous methods below. Trade-off: an unread note
 * is lost if the process restarts.
 */
export function createStore() {
  const notes = new Map<string, Note>();

  const sweep = (now: number): void => {
    for (const note of notes.values()) {
      if (note.status === 'active' && now >= note.expires_at) {
        note.status = 'expired';
        broadcast(note);
      }
    }
  };

  const broadcast = (note: Note): void => {
    const event: LiveEvent = { status: note.status, readsLeft: note.read_count };
    for (const fn of note.subscribers) {
      try {
        fn(event);
      } catch {
        // A broken subscriber must not block the request that triggered the update.
      }
    }
  };

  const create = (input: CreateNoteInput): Note => {
    const note: Note = {
      id: randomId(),
      ciphertext: input.ciphertext,
      iv: input.iv,
      created_at: Date.now(),
      expires_at: input.expires_at,
      read_count: input.read_count,
      status: 'active',
      subscribers: new Set(),
    };
    notes.set(note.id, note);
    return note;
  };

  const status = (
    id: string,
    now = Date.now(),
  ): { status: NoteStatus; read_count: number; size: number } | null => {
    const note = notes.get(id);
    if (!note) return null;
    sweep(now);
    // Approximate plaintext byte length, derived from the ciphertext base64url
    // length (each 4 b64 chars ≈ 3 bytes) minus the 16-byte AES-GCM auth tag.
    // Length-only metadata — never the ciphertext or its content.
    const size = Math.max(0, Math.floor((note.ciphertext.length * 3) / 4) - 16);
    return { status: note.status, read_count: note.read_count, size };
  };

  /**
   * Atomically consume one read. The winning request (the one that gets the last
   * read slot, or any slot when reads remain) receives the ciphertext. When the
   * read count hits zero the note is marked burned and cannot be read again.
   */
  const read = (id: string, now = Date.now()): ReadOutcome | null => {
    const note = notes.get(id);
    if (!note) return null;
    sweep(now);
    if (note.status !== 'active') {
      return { status: note.status, readsLeft: 0 };
    }
    if (now >= note.expires_at) {
      note.status = 'expired';
      broadcast(note);
      return { status: note.status, readsLeft: 0 };
    }

    note.read_count -= 1;
    if (note.read_count <= 0) {
      note.status = 'burned';
    }
    const outcome: ReadOutcome = {
      status: note.status,
      readsLeft: note.read_count,
      ciphertext: note.ciphertext,
      iv: note.iv,
    };
    broadcast(note);
    return outcome;
  };

  const subscribe = (id: string, onEvent: (event: LiveEvent) => void): (() => void) => {
    const note = notes.get(id);
    if (!note) return () => undefined;
    note.subscribers.add(onEvent);
    return () => note.subscribers.delete(onEvent);
  };

  return { create, read, status, subscribe };
}

export type Store = ReturnType<typeof createStore>;
