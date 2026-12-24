import pg from 'pg';

/** Everything the suite creates is tagged with this, so it can be found and removed. */
export const TAG = 'e2e-smoke';
export const EVENT_SLUG = `${TAG}-afrobeats-night`;
export const EVENT_NAME = 'E2E Smoke Afrobeats Night';
const SELLER_EMAIL = `${TAG}-seller@example.com`;

function client() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  return new pg.Client({ connectionString: url });
}

export async function removeSeed(db: pg.Client) {
  await db.query(
    `delete from listings where event_id in (select id from events where slug like $1)`,
    [`${TAG}-%`],
  );
  await db.query(`delete from events where slug like $1`, [`${TAG}-%`]);
  await db.query(`delete from users where email = $1`, [SELLER_EMAIL]);
}

/** One event a week out, with a fixed-price and an auction listing. Returns their ids. */
export async function seed(): Promise<{ fixedId: string; auctionId: string }> {
  const db = client();
  await db.connect();
  try {
    await db.query('begin');
    await removeSeed(db);
    const seller = await db.query<{ id: string }>(
      `insert into users (email, email_verified_at, display_name) values ($1, now(), 'Smoke Seller') returning id`,
      [SELLER_EMAIL],
    );
    const event = await db.query<{ id: string }>(
      `insert into events (slug, name, venue, city, starts_at, category)
       values ($1, $2, 'Eko Convention Centre', 'Lagos', now() + interval '7 days', 'concert') returning id`,
      [EVENT_SLUG, EVENT_NAME],
    );
    const [sellerId, eventId] = [seller.rows[0]!.id, event.rows[0]!.id];
    const fixed = await db.query<{ id: string }>(
      `insert into listings (seller_id, event_id, type, status, ticket_count, ticket_type, price_kobo, published_at)
       values ($1, $2, 'fixed', 'active', 2, 'Regular', 2500000, now()) returning id`,
      [sellerId, eventId],
    );
    const auction = await db.query<{ id: string }>(
      `insert into listings (seller_id, event_id, type, status, ticket_count, ticket_type,
         start_price_kobo, min_increment_kobo, auction_ends_at, published_at)
       values ($1, $2, 'auction', 'active', 1, 'VIP', 4000000, 100000, now() + interval '2 days', now()) returning id`,
      [sellerId, eventId],
    );
    await db.query('commit');
    return { fixedId: fixed.rows[0]!.id, auctionId: auction.rows[0]!.id };
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally {
    await db.end();
  }
}

export async function unseed() {
  const db = client();
  await db.connect();
  try {
    await removeSeed(db);
  } finally {
    await db.end();
  }
}
