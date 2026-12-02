# Deploying on Coolify

Everything runs on one VPS under Coolify from `docker-compose.coolify.yml`:

| Service    | Image                      | Public?                          |
| ---------- | -------------------------- | -------------------------------- |
| `web`      | `Dockerfile`, target `web` | Yes: your domain, port 3000      |
| `api`      | `Dockerfile`, target `api` | No: reached as `http://api:4000` |
| `postgres` | `postgres:16-alpine`       | No                               |
| `redis`    | `redis:7-alpine`           | No                               |

The browser, Paystack's webhook and Paystack's return all use `https://<domain>/api/*`; the web
app proxies that to the API, so the session cookie is first-party and the API has no public
surface. The API runs pending migrations (`dist/db/migrate.js`, advisory-locked) before it
starts, and every container has a health check, so a broken release never takes traffic.

CI's `stack` job builds both images and boots this exact compose file on every push to main.

## 1. Server

- A VPS with at least 2 vCPU and 4 GB RAM (image builds are the heaviest part; 2 GB works with
  swap). Ubuntu 24.04 LTS.
- Install Coolify (`curl -fsSL https://cdn.coollabs.io/coolify/install.sh | sudo bash`), open
  `http://<server-ip>:8000`, create the admin account and lock the dashboard behind its own
  domain + HTTPS (Settings → Instance's domain).
- Firewall: allow 22, 80, 443 (and 8000 only until the dashboard has its domain).
- DNS: an `A` record for your domain (e.g. `resell.ng` and `www`) pointing at the server.

## 2. Create the resource

1. Projects → New → Add resource → **Public/Private Repository** → this GitHub repo
   (for a private repo install the Coolify GitHub App) → branch `main`.
2. Build pack: **Docker Compose**. Docker Compose Location: `/docker-compose.coolify.yml`.
3. Under the `web` service set the domain: `https://resell.ng` (Coolify issues the Let's Encrypt
   certificate). Leave `api`, `postgres` and `redis` without domains.
4. Environment Variables: fill in the required ones (Coolify blocks the deploy until they are
   set). Generated ones (`SERVICE_PASSWORD_64_POSTGRES`, `SERVICE_PASSWORD_64_REDIS`,
   `SERVICE_HEX_64_OTP`) are created once and kept; never change them after launch (the OTP
   secret only affects codes in flight, but the database password is baked into the volume).

| Variable                           | Value                                                          |
| ---------------------------------- | -------------------------------------------------------------- |
| `RESEND_API_KEY`                   | Resend API key; verify your sending domain in Resend first     |
| `EMAIL_FROM`                       | e.g. `Resell <no-reply@resell.ng>` (on the verified domain)    |
| `TERMII_API_KEY`                   | Termii live key; `TERMII_SENDER_ID` must be approved by Termii |
| `PAYSTACK_SECRET_KEY`              | `sk_live_…` (use `sk_test_…` for a staging deploy)             |
| `APP_URL`                          | Optional: defaults to the `web` domain. Set it if you add more |
| `FEE_SELLER_BPS` / `FEE_BUYER_BPS` | Optional: 500 / 300                                            |
| `STORAGE_DRIVER`                   | `local` (default, the `ticket-files` volume) or `s3` for R2    |

5. Deploy. The first build takes several minutes. Check the `api` logs for
   `Migrations applied` and `API listening`.

Automatic deploys: enable "Auto Deploy" on the resource (via the GitHub App or the webhook Coolify
shows) so every push to `main` that passes CI deploys. Coolify waits for health checks before
switching traffic.

## 3. Paystack

- Settings → API Keys & Webhooks → Live Webhook URL:
  `https://resell.ng/api/payments/paystack/webhook`. It covers `charge.*`, `transfer.*` and
  `refund.*`; nothing else to enable.
- Transfers: turn **off** "OTP for transfers" (Settings → Preferences), or payouts wait for
  manual approval and show up under Admin → Money as needing review.
- Keep enough balance for refunds and payouts (we hold buyers' money in the Paystack balance).

## 4. First admin

Sign in once on the site with your email, then open a terminal on the `postgres` service in
Coolify and run:

```sh
psql -U resell -d resell -c "update users set role = 'admin' where email = 'you@example.com';"
```

`/admin` appears in the header after the next page load.

## 5. Backups (do this before launch)

- **Postgres** holds the ledger: it must be backed up. Use Coolify's scheduled backups for the
  `postgres` service if your Coolify version offers them for compose databases (to an
  S3-compatible bucket such as Cloudflare R2), otherwise add a scheduled task on the server:
  `docker exec <postgres container> pg_dump -U resell -Fc resell > /backups/resell-$(date +%F).dump`
  and ship `/backups` off the machine. Test a restore once.
- **Ticket files** (`ticket-files` volume, `/data` in the api container) are needed for buyers
  to download what they paid for and for disputes. Back the volume up the same way, or switch to
  `STORAGE_DRIVER=s3` with an R2 bucket (`S3_ENDPOINT`, `S3_TICKETS_BUCKET`,
  `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) and let R2 hold them. Moving later means
  copying `/data/tickets` into the bucket.
- Redis only holds sessions, codes and rate-limit counters (with AOF persistence); losing it
  signs people out but loses no money.

## 6. Behind Cloudflare (optional)

If you proxy the domain through Cloudflare (orange cloud), set SSL mode to **Full (strict)** and
add Cloudflare's IP ranges to `TRUST_PROXY` (comma-separated after
`loopback,linklocal,uniquelocal`), otherwise rate limits see Cloudflare's IPs instead of
visitors'.

## Operations

- Logs: Coolify → resource → service → Logs. Failed emails/SMS are in the `notifications` table
  (`status = 'failed'`, `last_error`).
- Admin → Overview shows money needing review and the ledger balances; `escrow` + `bid_holds`
  - in-transit amounts should never exceed the Paystack balance.
- Rollback: redeploy a previous commit from Coolify. Migrations are forward-only; a release
  that added a migration can be rolled back only if the older code tolerates the new schema
  (additive migrations, which is how this codebase writes them).
