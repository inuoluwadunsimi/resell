import dns from 'node:dns';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, request } from 'undici';

export class UnsafeUrlError extends Error {}
export class FetchFailedError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_PORTS = new Set(['', '80', '443']);

/** Only globally routable unicast addresses; no loopback, private, link-local, metadata, etc. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  return ipaddr.process(address).range() === 'unicast';
}

/** Rejects anything but http(s) on standard ports to a public host. */
export function assertSafeUrl(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new UnsafeUrlError('Only http(s) links');
  if (!ALLOWED_PORTS.has(url.port)) throw new UnsafeUrlError('Non-standard port');
  if (url.username || url.password) throw new UnsafeUrlError('Credentials in URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new UnsafeUrlError('Private address');
  } else if (
    !host.includes('.') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'localhost'
  ) {
    throw new UnsafeUrlError('Not a public host name');
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup used for every socket: refuses hosts that resolve to any non-public address.
 * Checked at connect time, so DNS rebinding and redirects can't reach internal services.
 */
export function safeLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: LookupCallback,
): void {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      return callback(
        Object.assign(new UnsafeUrlError(`Refusing ${hostname}`), { code: 'EUNSAFE' }),
        [],
      );
    }
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

const agent = new Agent({
  connect: { lookup: safeLookup as unknown as net.LookupFunction, timeout: TIMEOUT_MS },
  headersTimeout: TIMEOUT_MS,
  bodyTimeout: TIMEOUT_MS,
});

export interface FetchedPage {
  url: URL;
  html: string;
}

/** Fetches an HTML page from the public internet, following up to 3 redirects. */
export async function safeFetchHtml(input: string): Promise<FetchedPage> {
  let url = new URL(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    assertSafeUrl(url);
    let res;
    try {
      res = await request(url, {
        method: 'GET',
        dispatcher: agent,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; ResellBot/1.0; event details import)',
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'accept-language': 'en-NG,en;q=0.9',
        },
      });
    } catch (error) {
      if (
        error instanceof UnsafeUrlError ||
        (error as { cause?: unknown }).cause instanceof UnsafeUrlError
      ) {
        throw error instanceof UnsafeUrlError ? error : (error as { cause: UnsafeUrlError }).cause;
      }
      throw new FetchFailedError(error instanceof Error ? error.message : String(error));
    }

    if (res.statusCode >= 300 && res.statusCode < 400) {
      await res.body.dump();
      const location = res.headers.location;
      if (!location || Array.isArray(location))
        throw new FetchFailedError('Redirect without location');
      url = new URL(location, url);
      continue;
    }
    if (res.statusCode !== 200) {
      await res.body.dump();
      throw new FetchFailedError(`Page answered ${res.statusCode}`, res.statusCode);
    }
    const type = String(res.headers['content-type'] ?? '');
    if (!/text\/html|application\/xhtml\+xml/i.test(type)) {
      await res.body.dump();
      throw new FetchFailedError('Not an HTML page');
    }

    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += (chunk as Buffer).length;
      if (size > MAX_BYTES) {
        res.body.destroy();
        break; // enough to read the head and structured data
      }
      chunks.push(chunk as Buffer);
    }
    return { url, html: Buffer.concat(chunks).toString('utf8') };
  }
  throw new FetchFailedError('Too many redirects');
}
