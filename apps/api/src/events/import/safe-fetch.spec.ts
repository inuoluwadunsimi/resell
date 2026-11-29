import {
  assertSafeUrl,
  isPublicAddress,
  safeFetchHtml,
  safeLookup,
  UnsafeUrlError,
} from './safe-fetch.js';

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.5',
    '172.16.3.4',
    '192.168.1.1',
    '169.254.169.254', // cloud metadata
    '100.64.0.1', // carrier-grade NAT
    '0.0.0.0',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
    'not-an-ip',
  ])('rejects %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(['8.8.8.8', '102.89.1.1', '2606:4700:4700::1111'])('allows %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });
});

describe('assertSafeUrl', () => {
  it.each([
    'ftp://example.com/x',
    'http://localhost/',
    'http://intranet/',
    'http://printer.local/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data',
    'https://example.com:8443/',
    'https://user:pass@example.com/',
  ])('rejects %s', (url) => {
    expect(() => assertSafeUrl(new URL(url))).toThrow(UnsafeUrlError);
  });

  it('allows normal public links', () => {
    expect(() => assertSafeUrl(new URL('https://tix.africa/discover/some-event'))).not.toThrow();
    expect(() => assertSafeUrl(new URL('http://www.eventbrite.com:80/e/123'))).not.toThrow();
  });
});

describe('safeLookup', () => {
  it('refuses names that resolve to private addresses (DNS rebinding guard)', async () => {
    const err = await new Promise((resolve) => safeLookup('localhost', {}, (e) => resolve(e)));
    expect(err).toBeInstanceOf(UnsafeUrlError);
  });
});

describe('safeFetchHtml', () => {
  it('refuses loopback before connecting', async () => {
    await expect(safeFetchHtml('http://127.0.0.1:80/')).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});
