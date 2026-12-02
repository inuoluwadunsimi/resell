# Resell

Ticket resale platform for Nigeria. Sellers list event tickets at a fixed price or as a
timed auction; buyers pay into escrow (Paystack) and sellers are paid after the event.

## Stack

| Path                | What                                                            |
| ------------------- | --------------------------------------------------------------- |
| `apps/api`          | NestJS 12 (ESM) · Drizzle ORM · PostgreSQL · Redis (BullMQ, WS) |
| `apps/web`          | Next.js 16 (App Router, Cache Components) · Tailwind 4          |
| `packages/shared`   | Zod contracts, integer-kobo money helpers, fee calculator       |
| `packages/tsconfig` | Shared TypeScript presets                                       |

Tooling: pnpm workspaces, Turborepo, oxlint, Prettier, Vitest.

## Getting started

Requirements: Node 22+, pnpm 12, PostgreSQL 16 and Redis 7 (local install or `docker compose up -d`).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env      # then set OTP_SECRET (openssl rand -hex 32)
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate        # apply Drizzle migrations (re-run after every pull)
pnpm dev               # api on :4000, web on :3000
```

Health check: `curl localhost:4000/v1/health`

### Signing in locally

Sign-in is passwordless: a 6-digit code by SMS (Termii) or email (Resend). Without
`TERMII_API_KEY` / `RESEND_API_KEY`, the API **logs the code** instead of sending it — look for
`[dev] email code for ...` in the API output.

Adding payout bank accounts needs a Paystack **test** secret key (`sk_test_...`) in
`PAYSTACK_SECRET_KEY`; without it the bank endpoints answer 503.

### Ticket files

Uploaded tickets are private. Locally they're written to `apps/api/storage/` (gitignored); in
production set `STORAGE_DRIVER=s3` with a Cloudflare R2 bucket (`S3_ENDPOINT`, `S3_TICKETS_BUCKET`,
and the R2 API token as `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`). Every upload is scanned
for barcodes (QR, PDF417, Aztec…) and fingerprinted, so the same ticket can't be on two live
listings — even re-saved or screenshotted.

### Importing events from a link

Sellers can paste an event page link (Eventbrite, an organiser's site, …); `POST /v1/events/import`
fetches it and pre-fills name, start time, venue, city and category from schema.org `Event` data,
falling back to Open Graph tags. Nothing is created until the seller confirms, and a link that was
already imported points to the existing event. The fetcher only reaches public addresses (checked
at connect time, including redirects), with an 8 s timeout and 2 MB cap. Some sites block bots or
render everything client-side (e.g. Tix.africa answered 403 in testing); sellers then enter details
by hand.

### Payments, wallet and ledger

Money comes in through Paystack checkout. We create a `payments` row (reference `rs_…`) before
sending the customer to Paystack, and three paths can settle it: the return page
(`/payments/callback`), the webhook (`POST /v1/payments/paystack/webhook`, HMAC-SHA512 signed with
the secret key) and the reconciler. All three re-verify with Paystack and go through one function
that locks the payment row, so a payment is credited exactly once.

- **Ledger:** double-entry (`ledger_accounts`, `ledger_transactions`, `ledger_lines`, positive =
  debit). The database rejects transactions that don't balance and any update or delete of
  posted rows. Wallets can't go below zero. Paystack's fee is our expense (`system:paystack_fees`),
  so customers get the full amount they paid.
- **Reconciler:** every 5 min it checks payments still pending after 5 minutes and open payouts, and marks them
  abandoned after 24 h. Daily at 03:00 Lagos time it compares the last 48 h of Paystack charges
  with ours (crediting any we missed) and checks every ledger balance against its lines. Problems
  are logged as errors. A Redis lock keeps each run to one instance.
- **Orders and escrow:** buyers pay from the wallet (instant) or on Paystack (the listing is
  `reserved` for 20 min; unpaid orders expire, and a payment that lands late either revives the
  order or is refunded to its source). The buyer's money sits in `system:escrow` until
  24 h after the event starts, then fees go to `system:platform_fees` and the rest to the seller.
  Tickets are downloadable by the buyer as soon as the order is paid.
- **Payouts:** seller earnings and wallet withdrawals go out through Paystack Transfers
  (`payouts` table). The wallet is debited into `system:payouts_in_transit` first; the transfer
  result (direct, `transfer.*` webhook or reconciler) settles it, and failures return the money
  to the wallet. Top-ups can be spent at once but withdrawn only after 7 days. **Disable
  transfer OTP** on the Paystack dashboard, or transfers wait for review.
- **Auctions:** a bid holds the bid plus the buyer fee in `system:bid_holds`, from the wallet
  or a Paystack payment (`bid_fundings`); raising pays only the difference. A Paystack payment
  counts only if nothing changed while it was pending (still open, not outbid); otherwise it is
  refunded. Outbid bidders keep their money held until they withdraw or the auction closes. A
  job every minute closes ended auctions: the top bid wins if it meets the reserve (its held
  money becomes a paid order in escrow), everyone else is returned. Bids in the last 5 min extend
  the end by 5 min. Listings with bids can't be cancelled.
- **Refunds:** Paystack money goes back to the card or account it came from through the Refund
  API (`refunds`, our `rf_…` reference makes retries safe), via `system:refunds_in_transit`.
  `refund.*` webhooks and the reconciler confirm them; a refund Paystack fails goes to the
  user's wallet instead. Paystack keeps its original charge fee, which we absorb.
- **Disputes:** a buyer can dispute a paid order until escrow is released (24h after the event
  starts); an open dispute stops the release. Buyer, seller and admins talk in a thread (photo or
  PDF evidence on the tickets disk). An admin either releases the sale or refunds the buyer in
  full to source (Paystack payments refunded, wallet money to the wallet; order `refunded`).
  Disputes lost as a seller count as strikes, shown to admins.
- **Ratings:** once the event has started the buyer rates the seller 1–5 once per order. Average,
  count and completed sales show on listings and at `GET /v1/sellers/:id`.
- **Linked accounts:** a user who has ever saved the same payout bank account as the seller can't
  bid on, buy or rate that seller's listings.
- **Admin (`/v1/admin/*`, `users.role = 'admin'`):** summary with system balances, disputes,
  user search, suspend (signs out, cancels listings and refunds their bidders, holds unreleased
  escrow) and reinstate, and refunds/payouts stuck in `needs_review` (retry, or credit the
  wallet once the Paystack dashboard confirms it won't go through). Make someone an admin with
  `update users set role = 'admin' where email = '…';`.
- **Notifications:** emails (Resend) and SMS (Termii) go through the `notifications` outbox,
  written in the same transaction as the change they announce and sent every 10 seconds
  (retried with backoff, `failed` after 6 attempts or a permanent 4xx). Sales, auction results,
  disputes and failed transfers also go by SMS to users with a phone; phone-only users get
  everything by SMS. Without provider keys they are logged instead.
- **Local testing:** set a Paystack **test** secret key in `apps/api/.env`. Webhooks need a public
  URL: use a tunnel (e.g. `cloudflared tunnel --url http://localhost:4000`) and set
  `<tunnel>/v1/payments/paystack/webhook` on the Paystack test dashboard. Without one, the return
  page and the reconciler still settle payments.

### How the web app talks to the API

The browser only ever calls `/api/*` on the web origin; Next.js rewrites those to
`API_INTERNAL_URL`. The session cookie (`__Host-sid`, HttpOnly, Secure, SameSite=Lax) is
therefore first-party, there is no CORS in production, and server components forward the
cookie when they call the API (`apps/web/src/lib/api/server.ts`).

## Scripts

| Command                        | Description                              |
| ------------------------------ | ---------------------------------------- |
| `pnpm dev`                     | Run all apps in watch mode               |
| `pnpm build`                   | Build everything                         |
| `pnpm lint` / `pnpm typecheck` | Static checks                            |
| `pnpm test`                    | Unit tests                               |
| `pnpm test:e2e`                | API e2e tests (needs Postgres + Redis)   |
| `pnpm db:generate`             | Generate a migration from schema changes |
| `pnpm db:migrate`              | Apply migrations                         |
| `pnpm db:studio`               | Drizzle Studio                           |

## Conventions

- **Money is always integer kobo** (`Kobo` type in `@resell/shared`). Never use floats for money.
- Fees are basis points (`FEE_SELLER_BPS=500`, `FEE_BUYER_BPS=300`).
- The API is ESM: relative imports end in `.js`.
- Schema lives in `apps/api/src/db/schema`; every change ships with a generated migration.

## Deployment

- `apps/web` → Vercel, with `API_INTERNAL_URL` pointing at the Railway API.
- `apps/api`, Postgres, Redis → Railway (run `pnpm db:migrate` as the pre-deploy step).
  Set `CORS_ORIGINS` to the web origin(s) and `TRUST_PROXY` so rate limits see client IPs.
  Set `APP_URL` to the web origin and the Paystack webhook URL to
  `https://<api host>/v1/payments/paystack/webhook`.
