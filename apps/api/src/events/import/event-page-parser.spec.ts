import {
  dateOnlyPage,
  jsonLdGraphPage,
  noOffsetPage,
  notAnEventPage,
  ogOnlyPage,
} from '../../../test/fixtures/event-pages.js';
import {
  cityFrom,
  normalizeEventUrl,
  normalizeStart,
  parseEventPage,
} from './event-page-parser.js';

const base = new URL('https://tix.example.com/e/burna');

describe('parseEventPage', () => {
  it('reads schema.org Event JSON-LD inside @graph, skipping malformed blocks', () => {
    expect(parseEventPage(jsonLdGraphPage, base)).toEqual({
      canonicalUrl: 'https://tix.example.com/e/burna-boy-live-lagos?utm_source=ig',
      name: 'Burna Boy Live & Direct',
      venue: 'Eko Convention Centre',
      city: 'Lagos',
      startsAt: '2027-01-10T18:00:00.000Z',
      category: 'concert',
      imageUrl: 'https://cdn.tix.example.com/burna.jpg',
    });
  });

  it('treats times without a zone as Lagos time and reads string addresses', () => {
    expect(parseEventPage(noOffsetPage, base)).toMatchObject({
      name: 'Basketmouth Uncensored',
      venue: 'Transcorp Hilton',
      city: 'Abuja',
      startsAt: '2027-03-01T17:30:00.000Z',
      category: null,
    });
  });

  it('leaves the time empty for date-only events and maps Lagos areas', () => {
    expect(parseEventPage(dateOnlyPage, base)).toMatchObject({
      name: 'Lagos Jollof Fest',
      venue: 'Muri Okunola Park',
      city: 'Lagos',
      startsAt: null,
      category: 'festival',
    });
  });

  it('falls back to Open Graph tags', () => {
    expect(parseEventPage(ogOnlyPage, new URL('https://events.example.ng/x'))).toMatchObject({
      name: 'Davido Timeless Night - Comedy Special',
      venue: null,
      startsAt: null,
      category: 'comedy',
      imageUrl: 'https://events.example.ng/img/davido.png',
      canonicalUrl: 'https://www.events.example.ng/davido-timeless/',
    });
  });

  it('returns nulls for pages without event details', () => {
    expect(parseEventPage(notAnEventPage, base)).toMatchObject({ name: null, startsAt: null });
  });
});

describe('helpers', () => {
  it.each([
    ['2027-01-10T19:00:00Z', '2027-01-10T19:00:00.000Z'],
    ['2027-01-10T19:00:00+0100', '2027-01-10T18:00:00.000Z'],
    ['2027-01-10 19:00', '2027-01-10T18:00:00.000Z'],
    ['2027-01-10', null],
    ['next friday', null],
  ])('normalizeStart(%s)', (input, expected) => {
    expect(normalizeStart(input)).toBe(expected);
  });

  it('finds cities from venues and areas', () => {
    expect(cityFrom(null, 'Landmark Centre, Oniru')).toBe('Lagos');
    expect(cityFrom('Port-Harcourt')).toBe('Port Harcourt');
    expect(cityFrom('Somewhere unknown')).toBeNull();
  });

  it('normalises links for de-duplication', () => {
    expect(normalizeEventUrl('http://WWW.Tix.Africa/e/show/?utm_source=x&b=2&a=1#tickets')).toBe(
      'https://tix.africa/e/show?a=1&b=2',
    );
    expect(normalizeEventUrl('https://tix.africa/')).toBe('https://tix.africa/');
  });
});
