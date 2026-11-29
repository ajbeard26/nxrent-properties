# Workspace closure and repository cleanup

## Audit before this iteration — 2026-11-16

Repository inventory includes 1,692 application/library/script/native source files.
Reviewed closure entry points, auth and owner/team/renter gates, Stripe SaaS versus
owner-direct rent, cron entry points, email infrastructure, admin tier checks,
schema/migrations, settings sections, deployment scripts and Knip configuration.
Existing billing implementation and its verification are documented separately in
`owner-billing-rebuild.md`.

The current primary owner action only offers permanent content deletion. It lacks
the requested retained-data closure mode, guided reason/alternative/summary steps,
typed workspace-name verification, closure trends and CSV reporting. Permanent
deletion and legacy seven-day admin closure must not silently implement a new
90-day ordinary closure policy. Legacy reactivation can restore user access before
a new subscription is paid. Existing permanent-deletion admin mail has insufficient
context and uses a hardcoded fallback recipient.

Proposed implementation: a separate historical closure record and cancellation
queue, ordinary voluntary closure with retained data (90-day review date,
configurable, no automatic purge), paid new-contract reactivation, a three-step
owner flow, dedicated admin feedback reporting, durable separate admin/owner email
delivery, and explicit separation from permanent deletion. Existing legacy consent,
financial records, authentication identities and historical migrations remain.

## Cleanup evidence

Knip scans configured Next routes, tests, scripts and dynamic imports. Initial scan:
two unused files, 27 unused exports, two unused exported types, no unused package
dependencies. Whole-repository text searches found the following component names
and paths only in their own declarations. Neither is a framework route, worker,
webhook, migration, deployment entry point or storage asset:

- `app/invoices/_components/collections-transactions-panel.tsx`: obsolete wrapper;
  the active workspace uses `CollectionsPaymentsPanel` directly.
- `app/sandbox/sandbox-gate-client.tsx`: abandoned standalone form; current sandbox
  routing and marketing entry points do not import it. `/api/sandbox/start` remains
  a live endpoint and is preserved.

The prior deleted `close-workspace-email-preview` owner route had no callers;
admin email previews and active legacy closure services remain. Unused exports
that are locally used should become private, not be deleted. Ambiguous sandbox
claim/security utilities are documented rather than removed on static evidence
alone. No historical migrations, uploads, secrets, backups or financial data are
cleanup targets. Dependency changes require concrete evidence; no speculative
package removal or framework upgrade is part of this cleanup.

## Implemented behavior

Settings → Workspace → Danger Zone contains the closure controls; General has no
duplicate Danger Zone card. The three-step
flow collects one of ten reasons, an optional 2,000-character comment, a required
description for Other, optional relevant alternatives, and a clear summary. The
owner types the exact workspace name, acknowledges consequences, and verifies a
current password or a Google token issued in the last five minutes. Reviewing or
canceling the flow sends no closure request. Success shows the actual verified or
pending cancellation outcome rather than assuming Stripe succeeded.

Ordinary closure and permanent deletion are separate owner actions and APIs.
Ordinary closure retains workspace content and files; it cannot invoke deletion
adapters. The owner and team lose ordinary workspace access, while the primary
owner retains billing, support, JSON export and closure management. Shared login
identities and memberships are preserved. Public pages, outbound hooks and public
waitlist signup are disabled. Rent autopay/recovery already exclude closed owners.
Original file downloads should be completed before access ends.

`WorkspaceClosureRecord` stores historical reason/feedback, owner/workspace
snapshots, cancellation proof, currency-separated outstanding balances, dates,
audit references, retry/error state and independent notification completion flags.
The unique nullable active-owner slot and locked owner row serialize requests.
Statuses are `closure_pending`, `closed`, `reactivated`, `deletion_pending`, and
`deleted`. A separate deletion job continues to verify irreversible file removal.
Permanent requests also appear in the closure dashboard; deletion progress remains
available in Former Customers. Existing earlier closure consent is not converted.

Shared cancellation expires abandoned checkout, verifies ownership of all NXRENT
SaaS main/add-on subscriptions, cancels without proration or catch-up charges, and
rechecks provider state. It never accesses the owner's rent collection credentials.
Original invoices and financial history remain unchanged. Failed cancellation or
balance verification stays pending and retries; no false billing-stopped email is
sent. Existing standing/lifecycle cron entry points run both queues; no scheduler
was added. Workers use persistent leases, heartbeats and bounded batches.

Reopening retained data requires a new recurring Checkout purchase, a paid invoice,
an active provider contract with a different subscription ID, verified prior
cancellation and no permanent deletion job. Only the signed billing webhook and
provider reconciliation can clear closure and restore access. Provider period
start/end supply the new billing anniversary. Old-invoice payment, trials, legacy
reactivate endpoints, snapshot restore and manual stale workspace flags cannot
bypass this path. Closure and subscription history is preserved. Permanently
deleted content still follows the earlier new-empty-workspace return flow.

Admin → Workspaces → Closures & Feedback provides search, reason/status/date
filters, full feedback, subscription history, cancellation and delivery errors,
delivery attempts, protected CSV export, totals, 30-day counts, common reasons,
plan distribution and a 12-month UTC trend. Billing-tier staff may read/export;
super-admins may queue retries, set retention holds and adjust minimum retention.
Sensitive reads, exports and changes are audited. CSV cells escape quotes and
neutralize spreadsheet formulas. Feedback is never exposed to other owners.

## Email and retention configuration

Set `ADMIN_WORKSPACE_CLOSURE_EMAIL`, or reuse the existing
`ADMIN_SUPPORT_INBOX_EMAIL`. There is no hardcoded recipient fallback for closure
notifications. Configure the existing SMTP provider in Admin and set
`NEXT_PUBLIC_APP_URL`. Missing configuration is visible as a queued delivery error.
Admin mail includes the requested identity, workspace/plan, reason, feedback,
verified billing result, aggregate balances and a protected record link. HTML is
escaped, with no credentials or payment instruments. Owner confirmation is
separate; permanent deletion completion remains separate from retained closure.

Each recipient has its own durable success flag, stable Message-ID, logged
attempts/errors and delayed retries. Temporary admin failure does not block owner
delivery or closure. Persisted success prevents routine duplicate delivery. As
with the existing SMTP infrastructure, a process crash after SMTP acknowledgement
but before recording success can duplicate mail; delivery is at-least-once, not
transactionally exactly-once. Provider-native idempotent email delivery would be
needed to eliminate that final ambiguity.

`platform.workspace_closure.retention_days` in SystemConfig defaults to 90 and is
bounded to 90–3,650 days. Each new retained closure snapshots its review date;
changes do not shorten existing dates. **There is no automatic purge of retained
closures**, including after that date. Feedback/descriptions expire after one
year and closure identity snapshots after two years unless held; financial records
follow the separate existing schedule. Holding a record also holds its permanent
deletion job when present; releasing the record alone does not release an
independent deletion/dispute hold. Legal/retention text and infrastructure backup
expiry still require the operator's jurisdiction-specific review. No claim is made
that local code can erase external backups.

## Files and cleanup

New code: `workspace-closure-policy`, `workspace-closure-mail`,
`workspace-closure-service`, `workspace-subscription-cancellation`,
`retained-workspace-closure-workflow`, and their tests; owner closure API; admin
closure API/page; this report. Modified integrations include settings/navigation,
privacy, auth redirects/reverification, access/proxy, billing checkout/reconciliation,
existing cron entry points, permanent jobs, purge and snapshot/legacy-reactivate
guards, and admin navigation.

Safely deleted files: the two component files listed in the audit above. Removed
the unused invoice `BillingSection` implementation and `btnPrimary` constant plus
their unused imports after checking actual import paths (the separately named
admin BillingSection remains). Made seven locally used exports private and removed
one unused AI-support re-export; their working implementations remain. No package
dependencies or historical migrations were removed. Remaining unused sandbox,
role/security utility exports and two types are review candidates rather than
unproven deletions.

## Database and rollout

New migration:
`prisma/migrations/20261116120000_retained_workspace_closure/migration.sql`.
It only creates the closure history table, indexes and check constraints; it does
not rewrite owners, cancel subscriptions, convert old consent or delete data.
The independent record has no cascade from workspace deletion and stores no
workspace content or payment credentials. The earlier two billing/permanent-closure
migrations remain intact.

Before deploy, back up and review schema drift in staging, apply all pending
migrations with `npx prisma migrate deploy`, generate Prisma and build. Configure
the inbox/SMTP/APP_URL, review the retention disclosure and backup schedule, and
test Stripe sandbox cancellation failures, old checkout expiration, duplicate
webhooks, paid new-plan reopening, shared users and legal holds. Restart the
existing standing/lifecycle jobs only after migration. Their existing polling
interval controls retry latency; no new scheduler is needed. No production DB,
subscription, deployment, upload, secret or backup was changed during this work.

## Verification

- Automated unit suite: 326 tests passed; zero failures or skipped tests. Tests
  exercise shared production orchestration with mock providers, including restart,
  provider failure, confirmation validation, paid reactivation, email partial
  failure/retry, HTML escaping and CSV safety. Earlier temporary-file deletion and
  billing boundary tests remain green.
- TypeScript, targeted lint and Prisma schema validation passed. Native TypeScript
  also passed. Admin API auth checker passes 81 routes, including the new endpoint.
- ESLint baseline comparison of all 27 modified tracked TypeScript files:
  eight existing errors before and eight after, with no added errors. New files
  pass their separate targeted check.
- Full repository lint was run: 152 existing errors and 12 warnings across the
  codebase. New closure files pass targeted lint. Existing settings/login hook
  lint errors remain; this is not a claim that whole-repository lint passes.
- Existing API auth check still flags the two benefits-click routes; mobile check
  still flags the salon-gallery overlay; CSS check still finds 869 `!important`
  uses against the 865 budget. No new CSS file or `!important` was added.
- Knip confirmed removal of both unused files and identified no unused dependency.
  Its remaining 17 export and two type candidates are preserved for the reasons above; its exit
  is not reported as a clean pass.
- The production build compiled, typechecked and generated all 472 pages using
  dummy database credentials. Next.js emitted a `SecurityFatalError` advisory for
  installed 16.4.3 at final exit and recommended a security upgrade. Review that
  dependency advisory before production rollout; an upgrade is not included here.
- The final unchanged retry (including the original-primary-owner checkout guard)
  completed with exit code zero. The Next.js upgrade recommendation still applies.
  The expected marketing-count fallback logged a dummy DB connection error;
  no production database was used for the build.
- Database-backed concurrency/migration tests, an authenticated browser acceptance
  run and Stripe sandbox end-to-end checks were not executed against live systems.
  They remain rollout checks, alongside legal and backup verification.

## Detailed modified/new file inventory

- `app/admin/workspaces/closures/page.tsx`
- `app/api/admin/workspace-closures/route.ts`
- `app/api/auth/google/native-token/route.ts`
- `app/api/billing/checkout/route.ts`
- `app/api/owner/workspace-standing/route.ts`
- `app/api/settings/close-owner-account/route.ts`
- `app/api/settings/workspace-closure/route.ts`
- `app/invoices/_components/billing-ui.tsx`
- `app/invoices/_components/collections-history-panel.tsx`
- `app/invoices/_components/invoice-utils.ts`
- `app/privacy/workspace-closure/page.tsx`
- `app/settings/_components/close-workspace-panel.tsx`
- `app/settings/_components/settings-workspace-section-nav.tsx`
- `app/settings/page.tsx`
- `docs/owner-billing-rebuild.md`
- `docs/workspace-closure-cleanup.md`
- `lib/admin-nav.ts`
- `lib/ai-support/orchestrator.ts`
- `lib/auth-login-success.ts`
- `lib/cron/reconcile-billing-standing.ts`
- `lib/cron/run-owner-lifecycle.ts`
- `lib/customer-eligibility.ts`
- `lib/google-oauth.ts`
- `lib/owner-billing-checkout.ts`
- `lib/owner-billing-lifecycle.ts`
- `lib/owner-data-snapshot.ts`
- `lib/owner-permissions.ts`
- `lib/owner-purge.ts`
- `lib/owner-workspace-gate.ts`
- `lib/permanent-workspace-closure.ts`
- `lib/reactivate-owner-workspace.ts`
- `lib/retained-workspace-closure-workflow.ts`
- `lib/retained-workspace-closure.test.ts`
- `lib/verify-owner-sensitive-auth.ts`
- `lib/workspace-closure-mail.ts`
- `lib/workspace-closure-policy.ts`
- `lib/workspace-closure-service.ts`
- `lib/workspace-subscription-cancellation.ts`
- `prisma/migrations/20261116120000_retained_workspace_closure/migration.sql`
- `prisma/schema.prisma`
- `proxy.ts`
