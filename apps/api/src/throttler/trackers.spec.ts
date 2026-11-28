import { sessionTracker } from './trackers.js';

describe('sessionTracker', () => {
  it('hashes the session cookie value', () => {
    const a = sessionTracker({ headers: { cookie: 'theme=dark; __Host-sid=abc123' } });
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toContain('abc123');
    expect(sessionTracker({ headers: { cookie: '__Host-sid=abc123' } })).toBe(a);
  });

  it('supports the non-__Host cookie name', () => {
    expect(sessionTracker({ headers: { cookie: 'sid=abc123' } })).toBe(
      sessionTracker({ headers: { cookie: '__Host-sid=abc123' } }),
    );
  });

  it('returns empty without a session cookie', () => {
    expect(sessionTracker({ headers: {} })).toBe('');
    expect(sessionTracker({ headers: { cookie: 'theme=dark' } })).toBe('');
    expect(sessionTracker({ headers: { cookie: '__Host-sid=' } })).toBe('');
  });
});
