import { expect, test, type Page } from '@playwright/test';
import { EVENT_NAME, EVENT_SLUG } from './seed';

/** Fails the test on any console error or uncaught exception. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(0);
}

const pages = [
  { name: 'home', path: () => '/', heading: /Sold out\?/i },
  { name: 'event', path: () => `/events/${EVENT_SLUG}`, heading: EVENT_NAME },
  {
    name: 'fixed listing',
    path: () => `/listings/${process.env.E2E_FIXED_LISTING}`,
    heading: '2 × Regular',
  },
  {
    name: 'auction listing',
    path: () => `/listings/${process.env.E2E_AUCTION_LISTING}`,
    heading: '1 × VIP',
  },
  { name: 'sign in', path: () => '/login', heading: 'Sign in or create an account' },
  { name: 'terms', path: () => '/terms', heading: /terms/i },
];

for (const p of pages) {
  test(`${p.name} renders cleanly`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(p.path());
    await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
    await expectNoSideScroll(page);
    expect(errors).toEqual([]);
  });
}

test('the home page lists the seeded event and links to it', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('link', { name: new RegExp(EVENT_NAME) })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/events/${EVENT_SLUG}$`));
  await expect(page.getByRole('heading', { level: 2, name: '2 listings' })).toBeVisible();
});

test('a fixed-price listing shows the price and buyer fee', async ({ page }) => {
  await page.goto(`/listings/${process.env.E2E_FIXED_LISTING}`);
  const buy = page.getByRole('region', { name: 'Buy' });
  await expect(buy).toContainText('₦25,000');
  await expect(buy).toContainText('₦750 buyer fee');
});

test('an auction shows a live countdown', async ({ page }) => {
  await page.goto(`/listings/${process.env.E2E_AUCTION_LISTING}`);
  await expect(page.getByRole('region', { name: 'Bidding' })).toContainText(/Ends in/);
});

test('the theme switch applies and is remembered', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'night');
  await page.getByRole('button', { name: 'Light mode' }).click();
  await expect(html).toHaveAttribute('data-theme', 'day');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'day');
  await expect(page.getByRole('button', { name: 'Dark mode' })).toBeVisible();
});

test('unknown pages show the 404 page', async ({ page }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { level: 1, name: "We couldn't find that" }),
  ).toBeVisible();
});

test('a missing event shows the not-found page', async ({ page }) => {
  // Streamed pages have already sent a 200 by the time the lookup fails, so check the content.
  await page.goto(`/events/${EVENT_SLUG}-missing`);
  await expect(
    page.getByRole('heading', { level: 1, name: "We couldn't find that" }),
  ).toBeVisible();
});
