/**
 * Pure view-routing for the SPA. Kept free of DOM access so it can be unit
 * tested in isolation.
 *
 * The bug it guards against: a note share link (`/notes/{id}?…)`) must route to
 * the reader view, not the default composer view.
 */

/** Which view an app path resolves to: the note reader or the composer. */
export function resolveView(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'notes' && parts[1] ? 'reader' : 'composer';
}
