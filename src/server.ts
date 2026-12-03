import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createStore } from './store.js';
import { notesRouter } from './notes.js';

const port = Number(process.env.PORT || 3000);

const store = createStore();
const app = new Hono();

app.route('/api', notesRouter(store));

// SPA fallback: /notes/:id must load the same index.html, which routes
// client-side based on the path + URL fragment.
app.get('/notes/*', serveStatic({ path: './public/index.html' }));
// Everything else comes from the static directory.
app.use('*', serveStatic({ root: './public', index: 'index.html' }));

console.log(`babillard listening on http://localhost:${port}`);
serve({ fetch: app.fetch, port });
