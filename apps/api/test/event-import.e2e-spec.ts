import { importedEventSchema, type EventDto } from '@resell/shared';
import request from 'supertest';
import { createTestApp, signInNewUser, type TestApp } from './app.js';
import { jsonLdGraphPage, notAnEventPage } from './fixtures/event-pages.js';

// Network is stubbed for example.com hosts only; anything else goes through the real (guarded) fetcher.
vi.mock('../src/events/import/safe-fetch.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/events/import/safe-fetch.js')>();
  return {
    ...real,
    safeFetchHtml: vi.fn(async (input: string) => {
      const url = new URL(input);
      if (!url.hostname.endsWith('example.com')) return real.safeFetchHtml(input);
      if (url.pathname.includes('blog')) return { url, html: notAnEventPage };
      if (url.pathname.includes('missing'))
        throw new real.FetchFailedError('Page answered 404', 404);
      // A future-dated copy of the fixture, so the event can be created.
      const year = new Date().getFullYear() + 1;
      return { url, html: jsonLdGraphPage.replaceAll('2027-01-10', `${year}-01-10`) };
    }),
  };
});

describe('event import from a link', () => {
  let t: TestApp;
  let cookie: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
    ({ cookie } = await signInNewUser(t));
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
  });

  const importUrl = (url: string) =>
    http().post('/v1/events/import').set('Cookie', cookie).send({ url });

  it('requires a session', async () => {
    await http().post('/v1/events/import').send({ url: 'https://tix.example.com/e/x' }).expect(401);
  });

  it('prefills details, then reuses the event for the same link instead of duplicating', async () => {
    const res = await importUrl('tix.example.com/e/burna?utm_source=whatsapp').expect(200);
    const imported = importedEventSchema.parse(res.body);
    expect(imported).toMatchObject({
      sourceUrl: 'https://tix.example.com/e/burna-boy-live-lagos',
      name: 'Burna Boy Live & Direct',
      venue: 'Eko Convention Centre',
      city: 'Lagos',
      category: 'concert',
      existingEvent: null,
      missing: [],
    });

    const created = await http()
      .post('/v1/events')
      .set('Cookie', cookie)
      .send({ ...imported, name: imported.name, startsAt: imported.startsAt })
      .expect(201);

    // The same link (any tracking variant) now points at that event.
    const again = await importUrl(
      'https://www.tix.example.com/e/burna-boy-live-lagos/?fbclid=1',
    ).expect(200);
    expect(again.body.existingEvent.id).toBe((created.body as EventDto).id);

    // Creating it again from the link returns the existing event.
    const dup = await http()
      .post('/v1/events')
      .set('Cookie', cookie)
      .send({ ...imported, name: 'Burna Boy (copy)' })
      .expect(201);
    expect(dup.body.id).toBe(created.body.id);
  });

  it('explains pages without event details and missing pages', async () => {
    let res = await importUrl('https://tix.example.com/blog/post').expect(422);
    expect(res.body.errorCode).toBe('import_no_event');
    res = await importUrl('https://tix.example.com/missing').expect(422);
    expect(res.body.errorCode).toBe('import_not_found');
  });

  it('refuses internal addresses (SSRF)', async () => {
    for (const url of [
      'http://127.0.0.1/',
      'http://localhost:4000/v1/health',
      'http://169.254.169.254/latest/',
    ]) {
      const res = await importUrl(url).expect(422);
      expect(res.body.errorCode).toBe('import_url_not_allowed');
    }
  });

  it('validates the input', async () => {
    await importUrl('not a url at all').expect(400);
    await importUrl('javascript:alert(1)').expect(400);
  });
});
