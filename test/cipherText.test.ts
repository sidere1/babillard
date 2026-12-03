import { describe, it, expect } from 'vitest';
import { fakeCipherText } from '../public/lib/cipherText.js';

describe('fakeCipherText', () => {
  it('returns a string of the requested length', () => {
    expect(fakeCipherText(120)).toHaveLength(120);
    expect(fakeCipherText(0)).toHaveLength(0);
  });

  it('defaults to a sensible block length', () => {
    expect(fakeCipherText()).toHaveLength(220);
  });

  it('uses only alphanumeric characters', () => {
    const text = fakeCipherText(500);
    expect(text).toMatch(/^[A-Za-z0-9]+$/);
  });

  it('produces varied output (not constant)', () => {
    const a = fakeCipherText(200);
    const b = fakeCipherText(200);
    expect(a).not.toBe(b);
  });
});
