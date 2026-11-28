# CLAUDE.md

See README.md for stack and scripts. Key rules for working in this repo:

- Money is integer kobo everywhere (`Kobo` from `@resell/shared`); fees in basis points via `computeFees`.
- Postgres access is Drizzle only (`@nestjs/drizzle`, `node-postgres`, `casing: 'snake_case'`). Add tables under `apps/api/src/db/schema/` and export them from `index.ts`, then `pnpm db:generate`.
- API is ESM NestJS 12: relative imports end in `.js`; tests use Vitest (`vi.fn()`), unit specs beside code, e2e in `apps/api/test`.
- Validate input with Zod schemas shared via `packages/shared` when the web app also needs them.
- Next.js 16 has breaking changes vs older versions: read `apps/web/AGENTS.md` and the docs in `node_modules/next/dist/docs/` before writing web code.
- New env vars: add to the Zod schema in `apps/api/src/config/env.ts`, to `.env.example`, and to `globalPassThroughEnv` in `turbo.json` (Turbo strict env mode strips undeclared vars).
- Before committing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
