import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

const SESSION_COOKIES = ['__Host-sid', 'sid'];

/**
 * Throttler tracker for signed-in routes: a hash of the session cookie, or '' when absent.
 * Per-IP limits punish users behind carrier-grade NAT (common on Nigerian mobile networks);
 * per-session limits don't. A forged cookie gains nothing: the auth guard rejects it (401)
 * before any handler runs.
 */
export function sessionTracker(req: { headers: IncomingHttpHeaders }): string {
  const header = req.headers.cookie;
  if (!header) return '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (SESSION_COOKIES.includes(name)) {
      const value = part.slice(eq + 1).trim();
      return value ? createHash('sha256').update(value).digest('base64url') : '';
    }
  }
  return '';
}
