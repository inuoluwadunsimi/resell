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
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate        # apply Drizzle migrations
pnpm dev               # api on :4000, web on :3000
```

Health check: `curl localhost:4000/v1/health`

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

- `apps/web` → Vercel
- `apps/api`, Postgres, Redis → Railway (run `pnpm db:migrate` as the pre-deploy step)
