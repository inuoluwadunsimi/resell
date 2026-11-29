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
