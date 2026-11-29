import type { EventCategory } from '@resell/shared';
import { parse } from 'node-html-parser';

export interface ParsedEvent {
  canonicalUrl: string | null;
  name: string | null;
  venue: string | null;
  city: string | null;
  startsAt: string | null;
  category: EventCategory | null;
  imageUrl: string | null;
}

type Json = Record<string, unknown>;

const LAGOS_AREAS =
  /\b(lekki|ikeja|victoria island|ikoyi|yaba|surulere|ajah|oniru|maryland|gbagada|ikorodu|festac|apapa|eko atlantic|oregun|magodo|ogudu|ilupeju|onikan|vi)\b/i;
const CITIES: [RegExp, string][] = [
  [/\blagos\b/i, 'Lagos'],
  [/\babuja\b|\bfct\b|\bwuse\b|\bmaitama\b|\bgarki\b|\bjabi\b/i, 'Abuja'],
  [/port[\s-]?harcourt|\bph city\b/i, 'Port Harcourt'],
  [/\bibadan\b/i, 'Ibadan'],
  [/\benugu\b/i, 'Enugu'],
  [/\bbenin city\b/i, 'Benin City'],
  [/\bcalabar\b/i, 'Calabar'],
  [/\buyo\b/i, 'Uyo'],
  [/\bowerri\b/i, 'Owerri'],
  [/\babeokuta\b/i, 'Abeokuta'],
  [/\bkano\b/i, 'Kano'],
  [/\bkaduna\b/i, 'Kaduna'],
  [/\bilorin\b/i, 'Ilorin'],
  [/\bjos\b/i, 'Jos'],
  [/\bwarri\b/i, 'Warri'],
  [/\basaba\b/i, 'Asaba'],
  [/\baccra\b/i, 'Accra'],
  [/\blondon\b/i, 'London'],
];

const TYPE_CATEGORY: Record<string, EventCategory> = {
  MusicEvent: 'concert',
  Festival: 'festival',
  ComedyEvent: 'comedy',
  SportsEvent: 'sports',
  TheaterEvent: 'theatre',
  DanceEvent: 'party',
  SocialEvent: 'party',
  BusinessEvent: 'conference',
  EducationEvent: 'conference',
};

const KEYWORD_CATEGORY: [RegExp, EventCategory][] = [
  [/\bfestival\b|\bfest\b/i, 'festival'],
  [/\bcomedy\b|stand[- ]?up|\blaugh/i, 'comedy'],
  [/\bconcert\b|\blive in\b|\btour\b|\bin concert\b/i, 'concert'],
  [/\bparty\b|\brave\b|\bday party\b/i, 'party'],
  [/\bconference\b|\bsummit\b|\bworkshop\b|\bexpo\b/i, 'conference'],
  [/\bplay\b|\btheatre\b|\btheater\b|\bmusical\b/i, 'theatre'],
  [/\bmatch\b|\bvs\.?\b|\bfootball\b|\bmarathon\b/i, 'sports'],
];

const text = (v: unknown): string | null => {
  if (typeof v === 'string') {
    const t = decodeEntities(v).replace(/\s+/g, ' ').trim();
    return t || null;
  }
  if (Array.isArray(v)) return text(v[0]);
  return null;
};

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

const types = (node: Json): string[] => {
  const t = node['@type'];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string');
};

const isEvent = (node: Json) =>
  types(node).some((t) => t === 'Event' || t.endsWith('Event') || t === 'Festival');

/** All JSON-LD objects in the page, flattening arrays and @graph. */
function jsonLdNodes(html: ReturnType<typeof parse>): Json[] {
  const out: Json[] = [];
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') {
      const node = v as Json;
      out.push(node);
      if (node['@graph']) visit(node['@graph']);
    }
  };
  for (const script of html.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.rawText.trim()));
    } catch {
      // Malformed JSON-LD is common; ignore that block.
    }
  }
  return out;
}

/** ISO with offset. Times without a zone are taken as Lagos time (UTC+1). Date-only -> null. */
export function normalizeStart(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
    v,
  );
  if (!m) return null;
  const [, date, hm, sec = ':00', zone] = m;
  const offset = zone
    ? zone === 'Z'
      ? 'Z'
      : zone.includes(':')
        ? zone
        : `${zone.slice(0, 3)}:${zone.slice(3)}`
    : '+01:00';
  const d = new Date(`${date}T${hm}${sec.slice(0, 3)}${offset}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function cityFrom(...candidates: (string | null | undefined)[]): string | null {
  for (const c of candidates) {
    if (!c) continue;
    for (const [re, city] of CITIES) if (re.test(c)) return city;
    if (LAGOS_AREAS.test(c)) return 'Lagos';
  }
  return null;
}

function placeOf(location: unknown): {
  venue: string | null;
  addressText: string | null;
  locality: string | null;
} {
  const loc = (Array.isArray(location) ? location[0] : location) as Json | string | undefined;
  if (!loc) return { venue: null, addressText: null, locality: null };
  if (typeof loc === 'string')
    return {
      venue: text(loc)?.split(',')[0]?.trim() ?? null,
      addressText: text(loc),
      locality: null,
    };
  if (types(loc).includes('VirtualLocation'))
    return { venue: 'Online', addressText: null, locality: null };
  const address = loc.address as Json | string | undefined;
  if (typeof address === 'string')
    return { venue: text(loc.name), addressText: text(address), locality: null };
  const parts = address
    ? [
        address.streetAddress,
        address.addressLocality,
        address.addressRegion,
        address.addressCountry,
      ]
        .map(text)
        .filter(Boolean)
    : [];
  return {
    venue: text(loc.name),
    addressText: parts.join(', ') || null,
    locality: text(address?.addressLocality) ?? text(address?.addressRegion),
  };
}

function imageOf(image: unknown): string | null {
  const first = Array.isArray(image) ? image[0] : image;
  if (typeof first === 'string') return first;
  if (first && typeof first === 'object') return text((first as Json).url);
  return null;
}

function absolute(url: string | null, base: URL): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Extracts event details from a page: schema.org Event JSON-LD first, Open Graph/meta as fallback. */
export function parseEventPage(htmlText: string, pageUrl: URL): ParsedEvent {
  const html = parse(htmlText, { blockTextElements: { script: true, style: false } });
  const meta = (key: string) =>
    text(
      html.querySelector(`meta[property="${key}"]`)?.getAttribute('content') ??
        html.querySelector(`meta[name="${key}"]`)?.getAttribute('content'),
    );

  const event = jsonLdNodes(html).find(isEvent);
  const place = placeOf(event?.location);

  const name = text(event?.name) ?? meta('og:title') ?? text(html.querySelector('title')?.text);
  const startsAt =
    normalizeStart(text(event?.startDate)) ??
    normalizeStart(meta('event:start_time') ?? meta('og:event:start_time') ?? meta('startDate'));
  const category =
    types(event ?? {})
      .map((t) => TYPE_CATEGORY[t])
      .find(Boolean) ??
    KEYWORD_CATEGORY.find(([re]) =>
      re.test(`${name ?? ''} ${meta('og:description') ?? ''}`),
    )?.[1] ??
    null;

  const canonical =
    html.querySelector('link[rel="canonical"]')?.getAttribute('href') ??
    meta('og:url') ??
    text(event?.url);

  return {
    canonicalUrl: absolute(canonical ?? null, pageUrl),
    name: name ? name.slice(0, 120) : null,
    venue: place.venue?.slice(0, 120) ?? null,
    city: cityFrom(place.locality, place.addressText, place.venue, meta('og:locality'), name),
    startsAt,
    category,
    imageUrl: absolute(imageOf(event?.image) ?? meta('og:image'), pageUrl),
  };
}

const TRACKING = /^(utm_\w+|fbclid|gclid|igshid|mc_\w+|ref|ref_src|aff|affiliate|_ga|si)$/i;

/** Stable form of a link for de-duplication: https, lowercase host without www, no tracking/hash/trailing slash. */
export function normalizeEventUrl(input: string): string {
  const u = new URL(input);
  u.protocol = 'https:';
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
  u.hash = '';
  u.port = '';
  for (const key of Array.from(u.searchParams.keys()))
    if (TRACKING.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  return u.toString();
}
