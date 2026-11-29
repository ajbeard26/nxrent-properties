<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

**Product completeness / roadmap ideas:** see `PRODUCT_BACKLOG.md`. Shipped work stays in issues/PRs; the backlog file is for discovery (not a commitment to build every line).

## Payment rails (three separate systems)

1. **Renter → Owner (OWNER_DIRECT):** Rent checkout uses the salon’s connected **Stripe** or **Square** credentials only (`SalonOwner.stripeSecretKey` / Square OAuth token). Owner Stripe webhooks: `/api/stripe/webhook/owner/{ownerId}`. Square webhooks: `/api/square/webhook`. Never charge rent on NXRENT’s platform Stripe account. **Square ACH is removed** (APIs/UI gone; cron still skips legacy bank-on-file rows until renters re-enroll with Square card). **Stripe ACH** remains. Legacy `PLATFORM_COLLECT` DB rows are treated as owner-direct for checkout; Express Connect archive/payout panel may remain until balances settle.
2. **Owner → Provider:** Settings → Providers — Stripe Connect Standard OAuth or Square OAuth (or manual keys). Stripe XOR Square for online renter payments. Square OAuth refresh tokens are stored and renewed before expiry (also before Square autopay charges).
3. **Owner → NXRENT (SaaS):** Platform subscriptions use **`getPlatformStripe()`** (Admin **SystemConfig** first, then optional `NXRENT_STRIPE_*` / `STRIPE_*` env fallback) and `/api/stripe/webhook` for Billing events only. Square is never used for NXRENT plans. Admin → Billing stores **monthly and yearly** Stripe Price IDs. Plan changes sync the Price ID for the owner’s `billingInterval` and may return `stripeWarning` if Stripe sync fails.

**Configure in DB (preferred):** Admin → **Billing → Plans & rails** for platform Stripe keys, Price IDs, Connect/Square OAuth app credentials, and Square webhook signature URL/key. Owner **Settings → Providers** for salon Stripe/Square. Env copies of those secrets are optional fallbacks only — leave them unset when Admin is populated. Still set **`NEXT_PUBLIC_APP_URL`** (and `DATABASE_URL` / cron secret) in `.env` so redirects and webhooks resolve.

**Ops views:** Admin → **Billing → Plans & rails** has **Reconciliation exceptions** (Square reconnect, missing owner webhooks, legacy ACH, SaaS anchor drift, failed `PaymentProviderEvent` rows). **Finance** is NXRENT SaaS cash vs accrued + booth-rent totals. **Collections** is stale renter checkout void/clear. **Crons** shows reconcile / recovery job runs. Do not look for renter rent on the platform Stripe dashboard.

### SaaS tiny-invoice / Harmony-style ops checklist

When Admin shows **Last Paid** as a tiny amount (e.g. `$0.78`) while standing stays **Pay hold** / Stripe is `past_due`:

1. Confirm platform Stripe invoice: `amount_paid` is the tiny proration (often `billing_reason=subscription_update` after coupon attach), **not** the full renewal.
2. Open the subscription: look for an **open / past_due renewal invoice** at the expected plan amount (founding Growth ~$33, etc.).
3. After deploy of the hardened `invoice.paid` handler, prefer a **successful full renewal** (owner pays via portal / Stripe retries) — that restores standing and advances `ownerSubscriptionNextChargeAt`.
4. Do **not** auto Charge now, void, or refund without explicit approval. Do **not** `prisma`/`script` update live `workspaceStanding` or `ownerSubscriptionNextChargeAt` without approval.
5. If an approved manual restore is needed: clear hold only when the note is an automated billing note, snap next charge to the real Stripe period end (respect yearly = +12 months), and leave a short Activity note of what was approved.

After pull with Square refresh columns: `npx prisma migrate deploy` (or `db push`).

### Payment secret encryption (at rest)

The encryption **KEK stays in `.env` only** (never SystemConfig): **`NXRENT_PAYMENT_SECRETS_KEY`** (32-byte key as hex or base64). AES-256-GCM (`nxenc:v1:` prefix); dual-read plaintext + ciphertext. Platform and owner payment secrets themselves live in the DB and are encrypted with that KEK.

**Owner (`SalonOwner`):** `stripeSecretKey`, `stripeWebhookSecret`, `squareAccessToken`, `squareRefreshToken`, `squareAchAccessToken`.

**Platform (`SystemConfig`):** `platform.stripe.secret_key`, `platform.stripe.webhook_secret`, `platform.square_oauth.secret`, `platform.square.webhook_signature_key`. Do **not** encrypt publishable keys, Connect client id, Square app id, or Price IDs.

```bash
# Dry-run then apply (no provider API calls). Order either way.
npx tsx scripts/migrate-encrypt-owner-payment-secrets.ts
npx tsx scripts/migrate-encrypt-owner-payment-secrets.ts --apply
npx tsx scripts/migrate-encrypt-platform-payment-secrets.ts
npx tsx scripts/migrate-encrypt-platform-payment-secrets.ts --apply
```

**Rotate:** set `NXRENT_PAYMENT_SECRETS_KEY_PREVIOUS` to the old key, set `NXRENT_PAYMENT_SECRETS_KEY` to the new key, re-run both migrate scripts with `--apply`, then remove `_PREVIOUS`. Missing key after encryption breaks renter checkout and NXRENT SaaS webhooks until restored — no silent platform fallback for rent.

## VPS deploy (internal)

Confirm **`NEXT_PUBLIC_APP_URL`** (and other env) matches each site — needed for custom-domain vs canonical host detection, trusted payment/demo origins, and demo bootstrap (demo VPS must use `https://demo.nxrent.com`). Owner Square API calls use **production vs sandbox Connect** from each salon’s **Square Application ID** (`sq0idp-` vs `sq0idb-` / `sandbox-`); **`SQUARE_ENV` is only a fallback** if that field is empty.

**Properties product host:** subdomain **`p`** → `https://p.nxrent.com`. Separate app (`nxrent-properties`) + **own Postgres** (`p_nxrent_com_next_db`). Local: `C:\websites\p.nxrent`. VPS: `/var/www/p-nxrent-com` / PM2 `nxrent-p`. Set `NEXT_PUBLIC_APP_URL=https://p.nxrent.com` and `NEXT_PUBLIC_PROPERTIES_PORTAL_URL=https://p.nxrent.com`. Host routing locks the site to Properties. Seed with `npx prisma db seed` (OWNER + `propertiesModuleEnabled`). Main salon app keeps booth-rent on `nxrent_next_db`; purge leftover Properties rows with `scripts/purge-properties-from-main-db.ts`.

**SMS (Telnyx):** product send path is live (reminders, dunning, payment confirmation, two-way). Toll-free `+18337512362` is verified. Keep **From number** in Admin → Email → SMS set to that E.164 sender; production should not use the old unregistered 10DLC DID.

**Support ticket alerts (marketplace staff):** set **`ADMIN_SUPPORT_INBOX_EMAIL`** on the app host to the address that should receive “new ticket” mail (default **`to@nxrent.com`**). SMTP must be enabled in admin tools for delivery. Implemented in **`lib/email.ts`** (`notifyAdminSupportInboxNewTicket`), called from **`app/api/support-tickets/route.ts`** (owner-submitted tickets) and **`app/api/public-support/route.ts`** (public contact form).

**AI Support Agent:** set **`OPENAI_API_KEY`** or **`NXRENT_OPENAI_API_KEY`** (server-only) and optional **`OPENAI_MODEL`** / **`NXRENT_OPENAI_MODEL`** (default `gpt-4o-mini`). Widget on marketing + owner hub; admin console at **`/admin/ai-support`**. Escalations create real **`SupportTicket`** rows. After pull: `npx prisma migrate deploy` (or `db push`) so `AiSupportConversation` / KB / usage tables exist. Monthly AI budget is enforced in-app via Admin → AI Support settings.

**Support email replies (piping):** outbound mail includes `[NXRENT #26-0002]` in the subject and a `Reply-To` plus-address (`from+260002@your-domain`). **Hostinger / hPanel:** set **`NXRENT_SUPPORT_IMAP_USER`** + **`NXRENT_SUPPORT_IMAP_PASS`** (mailbox that matches SMTP From) and schedule **`bash scripts/run-support-imap-poll.sh`** every 5 minutes (calls **`/api/cron/support-inbound-imap`**). Debug IMAP auth on VPS: **`node scripts/verify-support-imap.mjs`**. Optional: **`NXRENT_SUPPORT_INBOUND_SECRET`** + **`scripts/support-email-pipe.mjs`** for cPanel “pipe to program” hosts.

### Production

App root: **`/var/www/nxrent/nxrent-app`**

```bash
cd /var/www/nxrent/nxrent-app
git fetch origin
git reset --hard origin/main
npm ci
npx prisma db push
# Free RAM for webpack (SIGKILL = OOM). On 2–4GB hosts use the env lines below.
pm2 stop nxrent-app
# Preferred on 2–4GB hosts (stops pm2, clears .next, heap 1280, webpack cache off):
bash scripts/vps-build.sh
pm2 restart nxrent-app
```

If builds still OOM, add **2GB swap** once, then retry `bash scripts/vps-build.sh`:

```bash
sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
free -h   # confirm Swap ~2G
```

### Demo

App root: **`/var/www/demo.nxrent/nxrent-app`**

```bash
cd /var/www/demo.nxrent/nxrent-app
git fetch origin
git reset --hard origin/main
npm ci
npx prisma db push
bash scripts/vps-build.sh
pm2 restart nxrent-app
```

### Properties (`p.nxrent.com`)

Separate install + **own** Postgres (`p_nxrent_com_next_db`).

Local app root: **`C:\websites\p.nxrent`**  
VPS app root: **`/var/www/p-nxrent-com`**  
PM2 name (suggested): **`nxrent-p`**

```bash
cd /var/www/p-nxrent-com
git fetch origin
git reset --hard origin/main
npm ci
npx prisma db push
npx prisma db seed   # Properties owner (ADMIN_EMAIL / ADMIN_BOOTSTRAP_PASSWORD)
# .env on this host only:
#   NEXT_PUBLIC_APP_URL=https://p.nxrent.com
#   NEXT_PUBLIC_PROPERTIES_PORTAL_URL=https://p.nxrent.com
#   DATABASE_URL=postgresql://p_nxrent_com_next_user:…@localhost:5432/p_nxrent_com_next_db?schema=public
pm2 stop nxrent-p
bash scripts/vps-build.sh
pm2 restart nxrent-p
```

Nginx for `p.nxrent.com` should proxy to this PM2 process (not a static folder).

`git reset --hard origin/main` makes the server tree match the remote branch (local changes on the VPS are discarded). If you standardize on committed migrations instead of `db push`, use `npx prisma migrate deploy` in place of `db push`.

### Scheduled crons (panel)

Put **`NXRENT_CRON_SECRET`** in the app **`.env`** only (same value the running app uses). Cron scripts read it from there — do not paste the secret into the panel command.

| Job | Schedule | Command |
|-----|----------|---------|
| All jobs (daily) | `0 6 * * *` | `bash /var/www/nxrent/nxrent-app/scripts/run-all-crons.sh` |
| Renter payment recovery + deferred SMS | `*/5 * * * *` | `bash /var/www/nxrent/nxrent-app/scripts/run-payment-recovery-cron.sh` |
| Autopay only (optional) | `*/15 * * * *` | `bash /var/www/nxrent/nxrent-app/scripts/cron-call.sh autopay` |
| Billing standing, tour reminders, support auto-close | `*/15 * * * *` | `bash /var/www/nxrent/nxrent-app/scripts/run-billing-standing-cron.sh` |
| Support email replies | `*/5 * * * *` | `bash /var/www/nxrent/nxrent-app/scripts/run-support-imap-poll.sh` |
| Dunning catch-up (optional) | `0 * * * *` | `bash /var/www/nxrent/nxrent-app/scripts/run-hourly-comms-cron.sh` |

Do not add a second scheduler. These scripts call the same `/api/cron/*` routes. Each route takes a database lease, so the daily bundle and a frequent script cannot run the same job at once.
After pulling this change, run `npx prisma db push` (or `npx prisma migrate deploy`) before restarting the app so `CronRun`, `CronJobControl`, and `Invoice.autopayLeaseUntil` exist. Until that push, jobs still run and log that the ledger is unavailable.
Reminder SMS is held from 9:00pm to 8:00am in the salon time zone and sent by the deferred-SMS flush on the 5-minute recovery script. Payment receipt texts are not held.
Autopay is already included in the daily bundle; add the 15-minute job when charges should be processed throughout the day.
Renter payment failures receive their immediate provider failure notice in the payment flow. The payment-recovery job reconciles provider status first, then begins the staged follow-up sequence after about 15 minutes.
The 12-hour post-due grace period and 5-day payment-hold suspension window apply only to NXRENT owner-plan billing. Keep the owner billing-standing job on the 15-minute schedule so those status transitions remain timely.
