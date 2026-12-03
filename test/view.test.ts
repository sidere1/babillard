import { describe, it, expect } from 'vitest';
import { resolveView } from '../public/lib/view.js';

describe('resolveView (regression: note routes must open the reader, not the composer)', () => {
  it('routes a note share link to the reader', () => {
    expect(resolveView('/notes/abc123')).toBe('reader');
    expect(resolveView('/notes/aBcD_E9fG-hIj')).toBe('reader');
  });

  it('routes the landing page to the composer', () => {
    expect(resolveView('/')).toBe('composer');
  });

  it('routes note paths without an id back to the composer', () => {
    expect(resolveView('/notes')).toBe('composer');
    expect(resolveView('/notes/')).toBe('composer');
  });

  it('routes unknown paths to the composer', () => {
    expect(resolveView('/other')).toBe('composer');
    expect(resolveView('/')).toBe('composer');
  });
});
