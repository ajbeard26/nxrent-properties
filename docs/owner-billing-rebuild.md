# Owner subscription billing

Follow-up: `workspace-closure-cleanup.md` documents the newer retained-data guided
closure flow. Ordinary closure now preserves data and requires a new paid contract
to reopen; permanent deletion remains a separate explicit action. That report
supersedes descriptions here of the owner settings action offering only permanent
closure. The billing recovery policy and permanent-deletion safeguards remain.

## Audit (2026-11-16, before implementation)

Stack: Next.js App Router, PostgreSQL/Prisma 7, Stripe SDK 21. NXRENT SaaS uses
`getPlatformStripe()` and the signed `/api/stripe/webhook`; salon Stripe/Square
rent collection is a separate system and must not be modified by this lifecycle.

Existing state is a mutable `SalonOwner` subscription pointer, Stripe status,
period end, next-charge anchor and workspace standing. `NxrentPlanPayment` is the
cash ledger. `PaymentProviderEvent` deduplicates webhook deliveries. Existing
cron runner provides persistent database leases and an operations ledger.
Owner billing UI already provides plans, portal, payment methods and invoices.

Problems found: failure webhook and access-time reconciliation hold immediately;
suspension measures five days from hold rather than original failure; no durable
failure/retry record, historical subscriptions or 14-day cancellation; late paid
events overwrite subscription pointers; checkout prefers any customer open
invoice and can fall back to a one-time payment; webhook synchronization and cron
rewrite provider dates to midnight; catch-up charging competes with recovery.

## Deployment safety

This change adds tables without changing existing subscriptions or cash records.
Never run database commands against production during development. Apply the
checked-in migration after backup and schema-drift review, generate Prisma, then
deploy application and restart the existing billing-standing scheduler. Do not
install another scheduler. No live charge, refund, cancellation or manual standing
edit is part of development or migration.

## Implemented architecture

`OwnerBillingSubscription` is the historical contract ledger. `ownerId` is also
the workspace identity in this application; locations are children, not separate
subscription workspaces. A unique nullable `currentOwnerId` reserves one current
contract. Canceled contracts remain historical when the slot is transferred.
`OwnerBillingInvoice` stores invoice status separately, original failure time,
retry intent/outcome, and hosted/PDF links. `OwnerBillingEvent` is a transactional
audit and notification outbox. `OwnerBillingCheckout` reserves one reusable
Stripe Checkout session per workspace, including across server restarts.

`lib/owner-billing-lifecycle.ts` reconciles live provider state under a renewable
database lease. Deadlines are elapsed UTC from the original failure: retry/hold
eligibility at 12 hours, suspension at five days, cancellation at fourteen days.
A timer alone never declares a declined retry. Unknown payment outcomes reuse
the same Stripe key within 23 hours; after that they require reconciliation
instead of risking a second charge beyond idempotency retention. A successful
payment must clear every outstanding subscription invoice on a live contract.
Tiny prorations cannot clear a separate unpaid renewal. Partial recovery cannot
restart the original deadline. No catch-up invoice is created by recovery.

The existing signed webhook and `PaymentProviderEvent` delivery ledger remain.
Main owner subscriptions take the centralized path; renter payments and SaaS
add-ons retain their separate handlers. Late old-contract events can ledger cash
but cannot take the current subscription slot or grant workspace access. Provider
period timestamps are stored verbatim, including month-end, leap years and annual
periods. Legacy midnight-anchor repairs and catch-up charging exclude managed
subscriptions. Existing non-Stripe/one-time records are preserved for review.

NXRENT disables automatic advancement on failed invoices it manages so Stripe's
invoice retries do not compete with the durable recovery intent. This uses
[Stripe's invoice advancement controls](https://docs.stripe.com/invoicing/integration/automatic-advancement-collection).
Cancellation failures remain suspended/pending, with retryable errors; local
state is never labeled canceled until the provider confirms it. Staff/policy
suspensions are preserved. Access checks never infer recovery from a date.

Reactivation requires a new recurring Checkout subscription and confirmed
provider payment. It supplies neither the old cycle anchor nor a returning
customer trial. Provider dates establish the new anniversary. Old invoices remain
recorded. The super-admin policy `platform.owner_billing.outstanding_balance_policy`
defaults to `block_until_settled`; `separate_balance` allows a new plan while old
balances remain separately owed. Checkout never pays or voids old invoices.
Positive Stripe customer debit adjustments and pending invoice items block new
checkout pending review, preventing old balances from being bundled silently.

Owner billing retains the existing plan, card, portal, price-preview and invoice
components, adding lifecycle status, deadlines, countdown, history, recovery and
cancellation controls. Admin Billing adds filtered subscriptions, retry outcomes,
provider errors, outbox delivery errors, history and reconciliation. Reconciliation
controls cannot trigger off-session collection or provider cancellation.

## Permanent closure audit and implementation

The old voluntary flow created a full snapshot, disabled primary/team/renter
users, applied a blanket founding block even when no discount was redeemed,
offered seven-day reopening, and retained admin snapshots nominally for 90 days
(with protected latest copies). The old purge deleted the owner and cascaded
financial rows, deleted shared authentication identities, and did not inventory
or remove uploaded files. These are unsafe defaults for permanent closure.

New voluntary closure requires primary-owner permission, password/Google
reauthentication, a reason, explicit permanent-deletion consent and an export
opportunity. Old Google OAuth close links cannot imply consent to the new policy.
`WorkspaceClosureJob` is a durable idempotent job keyed by workspace. It first
cancels and verifies SaaS subscriptions without new collection, proration or
automatic refunds; revokes workspace membership/invites and provider credentials;
records an immutable file manifest and selected financial/audit archive; deletes
files and database content; then verifies absence before marking completion.
Provider and storage failures remain queued/failed, and leases permit safe retry.
The request attempts cancellation promptly, leaving content work queued with a
five-minute in-flight request drain interval. Legal holds prevent deletion but
do not keep unwanted subscriptions renewing. Pending renter payments or open
disputes require reconciliation/review. No worker is run against production as
part of this implementation.

Content-root foreign keys are discovered from the PostgreSQL catalog and checked
against an audited classification. Unknown tables or incomplete schema visibility
stop the job before file deletion. Descendants cascade from content roots. The
financial roots (`NxrentPlanPayment`, `OwnerBillingSubscription` with its invoice/
event history, and `AdminOwnerDispute`) remain linked to an inaccessible sanitized
`SalonOwner` anchor. Every nonfinancial scalar configuration is reset to its
database default, user linkage removed, and email replaced with an internal
retired placeholder. This preserves existing ledger contracts without retaining
workspace settings or payment credentials. Minimal rental invoice/payment/tax/
dispute identifiers, billing credits and audit actions are archived separately in
`RetainedWorkspaceRecord`; free-text renter notes and workspace content are not
copied. Shared user identities and another workspace's referral accounting survive.
Only truly orphaned renter login accounts are removed.

Audited disk adapters (no external object-store/search-index adapter was found):

| Content | Storage ownership |
| --- | --- |
| Renter documents | `NXRENT_UPLOAD_DIR/<ownerId>` or `storage/tenant-documents/<ownerId>` |
| Owner documents, suite photos, work-order files, agreement PDFs | owner directories under the corresponding upload/storage subdirectories |
| Support attachments | ticket directories, inventoried before ticket deletion |
| Message attachments | `private-uploads/message-attachments/<attachmentId>.<ext>`, inventoried before message deletion |
| Onboarding files | token directories identified by owner metadata |
| Snapshots | `SalonOwnerSnapshot` rows; permanently closed owners cannot create or restore snapshots |
| Domain cache | mapping deletion plus local cache invalidation; other processes expire their short cache |

File targets must remain beneath approved roots; root deletion, traversal and
external junctions/symlinks are rejected. A manifest survives a database failure
after file deletion. Remotely hosted URLs supplied by an owner are removed from
application content; NXRENT does not own or delete those third-party originals.

`FormerCustomer` contains only identity, previous workspace/plan, dates and return
status. `CustomerEligibility` stores an HMAC email index, authenticated user link,
verified provider reference and actual discounted-paid-invoice redemption history.
Names and unverified phones never link accounts. Private pre-signup eligibility
checks do not reveal a former customer's profile. Only authenticated verified
identities can claim/link the eligibility record. Workspace creation checks both
that identity and verified-email evidence; creating another workspace or contract
does not clear redemption. A mere signup assignment, unpaid invoice or unrelated
small discount is not a redeemed 50% introduction. Existing legacy blocklist entries
without evidence remain review cases, not fabricated redemption records.

Returning owners use `/returning-customer` to create an empty workspace and select
a new plan. There is no restoration of old files, records, trial or subscription.
Paid access waits for confirmed new-subscription payment. Redeemed introductions
are not offered again; super-admin exceptions are time-bounded eligibility windows
with reasons and audit entries, and never erase original redemption evidence.
The new admin page is Customers → Former Customers.

Legacy one-time Checkout embedded a discounted price instead of applying a
verifiable invoice coupon. If that history is ambiguous, `requiresReview` blocks
automatic reuse without falsely recording redemption. A super-admin can resolve
reviewed non-redemption with an audited reason or issue an explicit exception.
Returning/new contracts do not expose arbitrary promotion-code entry as a way
around retained introductory eligibility.

Square closure revocation targets a single access token, preserving other seller
authorizations; shared tokens remain only through the other legitimate connection.
This follows [Square's scoped revocation controls](https://developer.squareup.com/docs/oauth-api/refresh-revoke-limit-scope).
Manual provider keys and refresh credentials are removed from this workspace's
encrypted storage; the app does not globally rotate an owner's keys used elsewhere.

## Retention schedule and operational prerequisites

These are explicit operational defaults, **not a claim that one schedule satisfies
every tax/privacy jurisdiction**. Review and approve them before deployment:

| Records | Default retention |
| --- | --- |
| Workspace content/files | delete after verified closure prerequisites, apart from accepted legal holds |
| Former profile and introductory eligibility | two years after closure; active-customer payment evidence can renew its legitimate eligibility window |
| Departure feedback/reason | one year, except legal holds |
| Financial/tax/refund/dispute/selected audit records | seven years; legal holds prevent expiry |
| Authentication identity | independent account lifecycle; shared identities are preserved; owner can request separate account erasure |
| Restore suppression marker | non-content workspace identifier remains so old backups cannot reopen deleted content |

The existing worker prunes expired profiles, feedback, eligibility and financial
archives. Financial anchors are stripped of remaining provider identifiers after
financial retention. Legal-hold changes and promotional exceptions require
super-admin access and reasons; a hold cannot be accepted while a destructive
lease is already running. Release is explicit and audited. Open disputes create
a hold for review. SMTP is at-least-once transport: unique logical events and
leases suppress routine duplicates, but a crash after SMTP acceptance before the
database acknowledgement can still cause redelivery. Stable Message-IDs help
mail clients; strict exactly-once delivery would require an idempotent mail API.

Backups must have a documented host-side expiry and must not be used as a product
recovery mechanism for permanent closures. Keep a deletion ledger separately from
database/storage backups. Before opening a restored environment to traffic,
replay that ledger while app workers/traffic remain stopped and finish/review
deletion jobs. Never restore uploads independently of the matching database.
`scripts/workspace-deletion-ledger.ts` exports identifier-only markers and supports
dry-run replay; `--apply` requeues restored owners and revokes sessions, and needs
explicit approval for the target environment. It does not contact payment providers.
The cloud/VPS backup expiry cannot be verified from this repository; configure and
test it with the hosting operator before production rollout.

## Deployment runbook (approval required)

1. Back up the target DB/storage and save the deletion ledger outside their restore
   set. Inventory current subscriptions, failed provider events, legacy closures
   and old notification ownership in staging. Do not reinterpret earlier closure
   consent as authorization for this irreversible policy.
2. Set `NEXT_PUBLIC_APP_URL`, `DATABASE_URL`, `NXRENT_CRON_SECRET` and existing
   payment-encryption KEK. Platform Stripe keys/webhook signing secret/Price IDs
   remain Admin DB configuration first. Set a **stable server-only**
   `NXRENT_CUSTOMER_IDENTITY_KEY` in `.env` before first eligibility records are
   written (otherwise the existing `AUTH_SECRET` is used). Do not rotate that
   identity key without an approved eligibility-index migration. No client key is
   required. Configure SMTP and `ADMIN_SUPPORT_INBOX_EMAIL` for departure alerts.
3. Stop/pause existing lifecycle/standing workers for rollout, review DB drift, and
   run `npx prisma migrate deploy`, then `npx prisma generate`. Both new migrations
   are additive; the second also classifies notifications only for unambiguous
   single-workspace identities. Neither cancels subscriptions nor deletes content.
4. Build/restart only after migration. Verify the signed main Stripe webhook receives
   subscription, invoice and completed/async-successful Checkout events. Verify
   Stripe recovery settings do not cancel contracts earlier than your intended
   14-day policy. Observe a staged failed invoice, recovery and new-plan purchase.
5. Resume the **existing** billing-standing panel job and owner-lifecycle job.
   `reconcile-billing-standing` now invokes both durable workflows; `owner-lifecycle`
   remains the daily safety path. Do not install a second scheduler. Logical
   deadlines are exact; execution is on the next worker tick, not an exact-second
   promise. The current 15-minute panel interval means up to that polling delay
   plus backlog/provider latency. Change that existing entry to every minute if
   tighter recovery timing is required. Recovering subscriptions get priority;
   batches are bounded (100 subscriptions, 25 closures) and backlog must be monitored.
6. Verify signature rejection, duplicate delivery, overlapping workers, provider
   timeouts, failed cancellation, after-cancel payment, retained cash, shared user
   access, deletion retry and backup-ledger replay on isolated test data. No real
   charges are permitted in this validation. Approve the retention/privacy text
   and actual backup expiry before enabling permanent closure on production.

Example ledger commands (choose reviewed local/off-host paths):

```sh
node --import ./scripts/stubs/register-server-only.mjs --import tsx scripts/workspace-deletion-ledger.ts export /secure-ops/workspace-deletions.json
node --import ./scripts/stubs/register-server-only.mjs --import tsx scripts/workspace-deletion-ledger.ts replay /secure-ops/workspace-deletions.json
# Only after approval on the intended, stopped restore target:
node --import ./scripts/stubs/register-server-only.mjs --import tsx scripts/workspace-deletion-ledger.ts replay /secure-ops/workspace-deletions.json --apply
```

## Compatibility and review cases

Legacy active-workspace snapshots and admin/older seven-day closures still have
callers, so they were not deleted blindly. New voluntary permanent closures use
the separate irreversible workflow, are excluded from those purge/snapshot loops,
and are explicitly blocked by restore/reactivation services. Legacy purge cannot
delete financial records or shared identities. Its blanket blocklist write and
the old destructive Google close callback were removed. The old closure component
was replaced with explicit consent, export, feedback and reauthentication.
Its now-unreferenced `/api/settings/close-workspace-email-preview` endpoint was
removed after checking web/native/server/script callers; admin previews for
still-supported legacy closures remain.

The legacy admin cancellation helper also no longer issues automatic prorated
refunds. Its provider schedule now matches the existing admin confirmation
(period-end cancellation, no refund). Legacy reopening verifies provider state
before enabling users, and an already canceled contract requires a new paid plan.
Canonical restricted lifecycle state is enforced during access-context reads even
if an older admin path left a stale ACTIVE workspace flag.

Manual review remains necessary when the original Stripe failure is beyond
provider event history, a discounted legacy coupon cannot be verified, a shared
identity has legacy notifications without workspace ownership, payments are still
pending, a dispute/legal hold is open, storage metadata is corrupt, or a new FK
table lacks a retention classification. Jobs stop rather than silently charge,
erase another owner's data or claim completion. Existing notifications that cannot
be classified automatically must be attributed by an authorized operator before
that workspace can be permanently deleted. Caller-provided future notifications
should supply ownerId (or tenant/invoice context) for explicit ownership.

## Modified implementation groups and validation

- Schema/migrations: historical subscriptions, invoice retries, event outbox,
  checkout reservations, returning flag, eligibility, former profiles, closure
  jobs, retained records and notification ownership.
- Billing: lifecycle/policy/retry/access/checkout/notifications modules; signed
  webhook dispatch; plan changes; legacy renewal/repair guards; access/proxy;
  existing cron dispatch; owner and admin billing cards and APIs.
- Closure: permanent service/workflow/file safety; owner confirmation/export;
  bounded retention; snapshot/reactivation/purge guards; customer eligibility;
  returning web/password/Google flows; Former Customers admin controls; privacy
  notice and recovery-ledger script.
- Tests: fake-clock lifecycle boundaries, provider date fidelity, retry timeouts,
  repeated provider keys, restart/duplicate behavior, access allowlists, phase
  ordering, provider/storage failures, pending payments, legal holds, promotion
  evidence/expiry/exceptions and actual confined temporary-file deletion.

The automated suite uses mocked providers and temporary files, not live Stripe
charges or production deletion. A successful compile/unit suite is not a substitute
for the isolated database migration, full browser and provider-sandbox acceptance
checks in the runbook. Repository-wide pre-existing lint/API-auth/mobile/CSS issues
are reported separately from validation of the changed billing/closure files.

### Local verification (2026-11-16)

- `npm test`: 309 passed, zero failed, skipped or canceled. Providers are mocked;
  destructive storage tests use isolated temporary directories.
- `npx tsc --noEmit` and `npx prisma validate`: passed.
- The production build compiled, typechecked and generated all 469 pages with a
  deliberately unreachable dummy database (the existing marketing count fallback
  logs the expected connection error). Next.js then emitted a `SecurityFatalError`
  advisory for installed 16.4.3 at final exit and recommended a security upgrade.
  That dependency upgrade is not included in this billing/closure patch. Review
  and address the framework advisory before production deployment.
- Rerunning the unchanged production build completed with exit code zero; Next.js
  continued with the upgrade reminder. The advisory still requires attention.
- Targeted ESLint checks on new modules and latest compatibility changes: passed.
  Baseline comparison across changed TypeScript files found ten existing lint
  errors before and after, with no added errors (warnings decreased from four to
  one). This does not claim repository-wide lint passes.
- Existing quality blockers remain outside this change: benefits click API auth
  checks, the salon-gallery mobile overlay check, and the CSS `!important` budget
  (869 uses versus a budget of 865). Admin API auth checks pass for 80 routes.
- No migration was applied, production data modified, provider charge/refund made,
  or deployment performed. Database-backed migration/concurrency checks, browser
  acceptance and provider-sandbox end-to-end verification remain staging work.
