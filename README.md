# babillard

Secure, self-destructing messages. Share a password, API key, recovery code, or link that **destroys itself after being read** — without ever storing your secret on a server, in mail, or in a chat.

Encryption happens entirely in the browser with **AES-256-GCM** (WebCrypto). The server only ever holds ciphertext; the key lives in the share link's URL fragment (`#…`) and is **never sent to the server**.

## How it works

```
 sender                                            recipient
 ──────                                            ─────────
 type secret ─▶ encrypt locally (AES-256-GCM)      open link
                └─ key + iv stay in browser            │
                POST ciphertext → server              parse key from fragment #k=…&i=…
                server stores {ciphertext, iv,         view status + live read count (SSE)
                 read_count, expires_at}                click "Read and destroy"
                build link: /notes/{id}#key             server atomically decrements → burns
                share privately ◀──────────────────▶   decrypt locally, display, confirm gone
```

- **Burn-after-read:** the server decrements `read_count` and destroys the note when it reaches 0. A note with `read_count: 1` is single-use.
- **Expiry:** every note has a hard `expires_at` cut-off (max 7 days) even if never read.
- **Receipt/status:** any viewer can check a note's status; open viewers see the read count update live over **SSE**.

## Why this model

No key is ever uploaded, and the server never sees plaintext — so even a compromised server yields only undecryptable ciphertext. The library-grade integrity tag of AES-GCM also means a wrong/tampered key will not silently decrypt.

## Project structure

```
babillard/
├── src/                  # Hono (TypeScript) server
│   ├── server.ts         # entry: API + static/SPA serving
│   ├── notes.ts          # /api routes: create, status, read, SSE events
│   └── store.ts          # in-memory store (atomic burn, expiry, broadcast)
├── public/               # static vanilla-JS frontend
│   ├── index.html        # composer + reader (SPA, routed by pathname)
│   ├── app.js            # DOM/API glue (two views)
│   ├── lib/crypto.js     # pure WebCrypto helpers (encrypt/decrypt/fragment)
│   ├── lib/view.js       # pure view-routing (composer vs reader)
│   └── styles.css
├── test/                 # Vitest: crypto, store, API
├── Dockerfile
├── package.json
└── tsconfig.json
```

## API

| Method | Path                       | Purpose                                        |
| ------ | -------------------------- | ---------------------------------------------- |
| POST   | `/api/notes`               | create a note → `{ id, expires_at }`           |
| GET    | `/api/notes/:id`           | metadata + status (**never** content)          |
| POST   | `/api/notes/:id/read`      | atomically consume a read, deliver ciphertext  |
| GET    | `/api/notes/:id/events`    | SSE stream of live read-count/status changes   |

`POST /api/notes` body: `{ ciphertext, iv, read_count (1–10), expires_at }`. `ciphertext`/`iv` are **base64url**; the server does not know or want your key.

## Development

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # Vitest suite (crypto, store, view, API)
npm run coverage   # same suite + coverage report (text + lcov)
npm run build      # tsc → dist/
npm start          # run the built server
```

## Deployment

Designed to run as a **single long-running Node process** on cheap hosting (e.g. an OVH VPS) — no database, no Redis to run or pay for.

```bash
docker build -t babillard .
docker run -p 3000:3000 babillard
```

Or run `node dist/server.js` behind `systemd`/`pm2` with a reverse proxy (Caddy/Nginx) for TLS. Point `PORT` as needed.

## Security notes & trade-offs

- **Ensure HTTPS** in front of the deployed app so the secret-fragment link is delivered over TLS.
- The **in-memory store** means unread notes are lost if the process restarts — an accepted trade-off for a disposable-secret service. Use short expiries.
- Fragments are not sent in HTTP requests or `Referer`, and note IDs are random 128-bit values, so the link itself is the secret.
- Share the link over a channel you trust; babillard protects **at rest and at rest-of-the-chain**, not the people who forward the link.
- This is best-effort security software; review the ~500 LOC before trusting it with real credentials.

## License

GPL-3.0
