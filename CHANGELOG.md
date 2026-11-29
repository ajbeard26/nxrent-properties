# Changelog

All notable NXRENT product and platform changes. Format inspired by [Keep a Changelog](https://keepachangelog.com/). Dates are America/New_York.

Shipped product ideas move here (and into PRs/issues); open discovery stays in [`PRODUCT_BACKLOG.md`](PRODUCT_BACKLOG.md).

## [Unreleased]

### Changed

- **Settings → Billing**: overview, plan, payment, and extras rebuilt on the hub card language (plan hero, usage meters, credit ledger, interval charge). Stripe portal, plan gates, and charge actions unchanged.
- **Settings → Providers**: path picker leads; duplicate Accept Payments cards and the misleading summary strip removed; NXRENT plan is a compact bar under setup. Stripe/Square connect logic unchanged.
- **Benefits**: Viator tours and Trip.com (hotels, flights, trains, cars, tours) share one card layout. Costco Wholesale perk removed from the web and native catalogs.
- **Dead-code + notification href hardening**: dropped unused hub type exports / orphaned billing CSS; removed unreachable Contracts hub panel mount from Renters client (redirects remain); in-app + digest notification links sanitized via `safeInternalNextPath` (write + UI); dual-delivery email CTAs restricted to app origin.
- **Workspace UX modernization (Waves 1–6)**: shared `--nx-*` tokens (success/warning/danger, 12px card / 10px button radius); cool slate sidebar + soft canvas; `WORKSPACE_*` badges/empty/skeleton/focus; owner Overview + renter rail on blue/slate; Waves 2–5 deep restyles (ops hubs, Inbox/Documents/Notifications, Settings/onboarding, portal cards); teal/gold/stone leftovers remapped; table/focus polish in `nx-workspace-surface.css`; `WorkspaceEmptyState` shared component. Payments/auth/plan logic unchanged.
- **Agreements hub polish**: clearer landlord + legacy archive panels; legacy list no longer re-fetches forever when empty; softer empty/loading states.

### Workspace route status (modernization)

| Area | Status | Notes |
|------|--------|--------|
| Design tokens + AppShell sidebar | Completed | Soft canvas, white rail, focus rings |
| Owner `/dashboard` | Completed | Real KPIs; blue chart; no fake trends |
| Renter `/portal` home + lock | Completed | Tokenized lock; signature banner blue |
| Renters / Locations / Collections / Waitlist | Completed | Hub chrome + KPI accents on blue/slate; 12px cards; Waitlist Pipeline/Matches/Public matched; Collections unified panel matched; renter profile hero/tabs/panels aligned to hubs |
| Inbox / Agreements / Documents / Notifications | Completed | Inbox gold→blue; unified 3-pane workspace shell; Documents Vault/Agreements section nav + vault KPI panel; Notifications hub KPI band + underline sections |
| Settings + remaining owner | Completed | Settings 12px cards; blue tab/focus; onboarding stone→slate; Team Roles define-role UX for Scale; Billing hub KPI band + underline section nav + usage/ledger polish |
| Remaining `/portal/*` | Completed | 12px portal cards; cool sidebar promo; payment ACH modals untouched |
| A11y / QA | Completed | Focus-visible shell-wide; typecheck; tests + mobile check in wave QA |
- **Contracts workspace retired**: Renters → Contracts redirects to **Documents → Agreements**. Landlord details + legacy portal-lease archive live on the Agreements hub. Signed `Tenant` lease ack fields and portal lease-ack APIs are retained (not deleted). Documents Vault unchanged.

### Added

- **Settings → Billing Stripe summary**: platform invoice list (date, amount, status, Stripe PDF) and card brand, last4, and expiry. Card numbers stay in Stripe. A proration is labeled separately from the last full payment, and an open renewal is called out on its own.
- **Plan-change preview**: before a tier change, Billing shows the Stripe proration and the next full renewal. Before checkout, the month/year toggle shows a $0 proration and the full charge.
- **Benefits city and clicks**: Viator and Trip.com open on the salon or suite city. Outbound clicks are written to the workspace audit log. A Trip.com hotels card uses the live affiliate link for that city.
- **Unified Inbox (Phases B–G)**: `Message.channel` / `smsLogId` / `workOrderId`; Inbox nav when `messages.read` **or** `maintenance.read`; channel filter chips (SMS / Renter / Unread / Archived / Assigned to me); repair timeline merges linked thread messages + system events; explicit **Send as SMS** (Growth+); work-order SMS via allowlisted `tenant.maintenance.sms_update`; SMS delivery status on SMS-channel rows; unresolved inbound queue (`sms_unresolved*`); `WorkOrder.assignedUserId` + display-status map; Settings → Billing **Communications usage** panel; admin metrics SMS/WO counts; feature flags `platform.inbox.channel_filters.enabled` / `platform.inbox.wo_sms_templates.enabled`. SMS pack checkout remains **501** until activated. Plan SMS caps unchanged (100 / 300 / 500).
- **Suite vacancy spotlight**: paid pin for one vacant publicly listed suite (`Suite.spotlightUntil`); Stripe checkout `nxrent_suite_spotlight` + webhook; Waitlist Public page suite picker CTA; Spotlight vacancies strip + badge on city / city×niche booth-rent pages.
- **Dispute response workspace**: structured Stripe dispute fields on `Invoice` (id/status/reason/amount/due-by + evidence checklist); webhook writes them and deep-links to Collections → Disputes; owner panel with case URL, deadline, checklist toggles (`/invoices/disputes`, `GET/PATCH /api/invoices/disputes`).
- **Lead Source ROI**: `Tenant` lead/UTM attribution (copied on waitlist move-in; MANUAL for owner-added renters); backfill from converted waitlist rows; Waitlist pipeline report with prospects / conversion / active renters / collected rent by source + campaign; CSV export (`GET /api/waitlist/lead-source-roi`).
- **Documents & Agreements (Slice A)**: Prisma envelope models (templates, documents, recipients, tokens, consent, audit, usage); feature flag `platform.agreements.enabled` / `NXRENT_AGREEMENTS_ENABLED`; owner nav Documents → Agreements; `GET /api/agreements` list + KPIs + usage shell. Builder/signing deferred to later slices. Existing Contracts lease-ack unchanged.
- **Documents & Agreements (Slice B)**: TipTap builder, DOMPurify sanitize, merge tags, 10 NXRENT starter templates (not legal advice), custom template CRUD/versioning, draft create/auto-save + live preview (`/agreements/new`, `/agreements/[id]`, `/agreements/templates`).
- **Documents & Agreements (Slice C)**: Send for signature (frozen merge snapshot, hashed tokens, monthly send limits), public `/sign/[token]` with ESIGN consent + SignaturePad, decline/cancel, pdfkit signed PDF + certificate of completion, audit trail on the builder.
- **Documents & Agreements (Slice D)**: Signature reminders (daily cron + owner resend), expire stale envelopes, Sign+ Stripe checkout + webhook, admin Platform controls for rollout flag / Sign+ pricing, dashboard actions (duplicate/remind/cancel/archive/PDF).
- **Documents & Agreements (Slice E)**: SMS sign invites/reminders when the renter has verified SMS consent (Growth+), renter portal pending-signature banner with one-tap sign link, 30-day completion analytics on the Agreements dashboard.
- **Documents & Agreements (Slice F)**: Native renter AgreementSign screen (consent + SignaturePad), pending-envelope cards on tenant home / Leases & files, owner audit CSV export (per document or workspace 90-day).
- **Documents & Agreements (Slice G)**: Signing order on send (parallel / renter-first / owner-first) with gated invites + next-signer notify; owner native Agreements list/detail (remind, cancel, countersign, share PDF).
- **Documents & Agreements (Slice H)**: Inline TipTap signature/date field anchors (renter/owner), sync to `AgreementSignField`, sign UI highlights/stamps role fields, finalized PDF stamps at anchors with appendix fallback for documents without in-doc signatures.
- **Documents & Agreements (Slice I)**: Lifecycle notifications — email when a party signs (progress), when fully completed, declined, or canceled; SMS to consenting renters for complete/decline/cancel (Growth+ messaging events).
- **Public listing growth pack**: salon hours & holiday closures on `/salon/[slug]` (owner Waitlist settings + JSON-LD); on-page tour booking embed when self-serve tours are on; before/after suite photo stories (`kind` + caption); duplicate suite (listing + photos) and bulk photo upload progress (max 8).
- **Canadian market support** (US + CA on one platform): `SalonOwner.country` / `currency` / `timeZone`; `/ca` marketing page → `register?country=CA`; signup + settings locale with financial lock; CA province/postal validation; renter Stripe/Square charges in salon currency; ACH US-only; Connect country checks; currency-aware owner/portal money formatters; dry-run backfill `scripts/backfill-salon-country-currency.ts`. NXRENT plan Checkout remains USD.
- **Canada demo sandbox**: `/demo/ca` + `createDemoSandbox` market seed (CAD, provinces, CA copy).
- **Featured listing boost**: one-time Stripe Checkout (`nxrent_listing_boost`), webhook extends `SalonOwner.featuredUntil`, city / city×niche sort + Featured badge, Waitlist Public page promo CTA with live price/days; native Public page boost CTA (Stripe via Linking).
- **City × niche booth-rent landings** (`/booth-rent/[city]/[niche]`) with UTM CTAs into waitlist / trial.
- **Invoice tax** (GST/HST/sales tax): owner rate + label in Settings → applied on new renter invoices (incl. autopay generation and payment-plan pieces).
- **Annual NXRENT plan prepay**: Checkout / billing interval month|year (platform plan still USD).
- **Rent installment plans**: `POST /api/invoices/payment-plan` splits balance into 2–12 invoices; Collections modal + schedule preview; Settings → Workspace **Payment plans** toggle (`paymentPlansEnabled`); Collections **Plan #/#** badges when enabled.
- **Owner payout pulse**: week “cleared” totals (Stripe/Square) on Providers reconciliation.
- **Repairs SLA board**: Inbox repairs filters for open / aging 48h / aging 7d / vendor / waiting.
- **Lease packs**: Ontario, BC, Texas, and Florida booth/station template keys (legal review still open).
- **CA license UX**: clearer unsupported state + BBC/DCA board-lookup copy (no live DCA API).
- **Founding spots CTA** on public contact thank-you → register/pricing with UTMs.
- **Native application questions** editor on Public salon page (save with public-page PATCH).
- **COI move-in / portal gates**: waitlist move-in requires insurance reviewed when Automations COI gate is on; portal provision blocked until current COI on file.
- **Won-lead auto-close**: owner register / Google signup marks matching public support tickets (and growth leads) WON + links owner.
- **Trial setup nudges**: day-3/6 cron emails when trialing owners still lack suites or a payment processor (`/api/cron/trial-setup-nudges`).
- **Native bookable Teams meetings**: public `/book` page; admin **Meetings** (hours default 12–4 ET Mon–Sun, Start now, Send invite, upcoming); Microsoft Graph credentials in DB settings (Tenant ID / Client ID / secret / Organizer UPN); support macros insert `/book`; growth panel shows next walkthroughs.
- **Waitlist document requests**: owners can request license/COI/ID/etc. from prospects; uploads land in workspace Documents with Open/Vault links from Review and pipeline cards.

### Fixed

- **Admin urgent ticket count**: dashboard Action center and Open tickets KPI (and Clients support KPI) only count open urgents — closed/Done tickets with priority URGENT no longer show as “1 urgent” when the inbox is empty.
- **New-device / login security emails**: “This wasn’t me” opens `/secure-account?token=…` (24h one-time link) to reset password, sign out all sessions, and clear trusted browsers. The page is email-link-only (server-validated token); no public self-serve lock-down form.
- **Support email replies → ticket dashboard**: IMAP poller now reads Delivered-To / X-Original-To (plus-address tags Hostinger may strip from `To`), backfills recent Seen mail (opening in Gmail no longer drops the reply), matches lone open/recent tickets by sender email, and reopens + bumps the ticket so replies show in Support Center.

### Changed

- **UX unification (Phase 1)**: owner + renter portals move to a black / blue / gray system — `--nx-accent` `#2563eb`, cool canvas, shared `WORKSPACE_*` buttons/inputs; Documents, Agreements, Overview, Settings, and renter home/billing/documents aligned; legacy amber Tailwind utilities remapped under `.saas-portal`.
- **UX unification (Phase 2)**: remaining owner routes (Waitlist, Collections, Renters, Inbox, Locations, setup) and renter portal surfaces migrated from amber/stone Tailwind to blue/slate; portal CSS brand hex (`#a16207` / `#92400e`) remapped to blue in `globals.css`, `nx-workspace-surface.css`, and `salon-theme.css`; expanded `.saas-portal` amber→blue utility aliases for mid-migration safety.
- **UX unification (Phase 3)**: marketing/auth/demo/booth-rent + public salon listings aligned to blue/slate (stone→slate, brand amber/teal→blue); admin accent tokens and teal utilities → `#2563eb` (dark theme accent `#60a5fa`); semantic amber kept for admin warnings, listing unavailability chips, and star ratings.
- **UX unification (Phase 4)**: removed `.saas-portal` amber→blue Tailwind alias blocks after confirming owner/renter surfaces no longer use brand amber (star ratings kept); cleaned dead amber/stone attribute selectors in portal CSS.
- Admin dashboard Action center + Open tickets KPI: calmer empty state (“Inbox clear”), tone follows open/urgent, urgent chip links to Support with `?priority=URGENT`.
- Owner dashboard **Business health** card (score + checks: payments, collections, occupancy, maintenance, autopay, leases ending).
- Payment plans: clearer autopay copy when balance is split (Collections modal, Settings, portal autopay next-charge / plan context).
- Waitlist Questions: read-only **Preview on apply form**.
- Legacy NXRENT Payments archive: retention checklist steps while settling.
- Native CAD: billing health + invoice payment amounts use workspace currency.
- Industries heroes: light editorial wash (drop muddy black overlay).
- Settings → Workspace profile: split identity / owner & listing / SMS cards; cleaner form grid.
- Waitlist Public → Listing: tighter performance strip; Featured boost promo card.
- Waitlist pipeline cards: denser layout, clearer primary actions, file status chips linked to Documents.
- Waitlist application review: tabbed Overview / Request / Move-in; approve + complete move-in handoff with location-filtered suites and clearer readiness.
- Public salon listing (`/salon/[slug]`): property-style listing — dual photo hero (uploaded photos only), floating card, open accordion sections, stone/teal inquire sidebar.
- Register: `?country=CA` applied before paint; clearer US/Canada workspace toggle; Product footer no longer lists Canada demo.
- Native CAD money parity sweep on owner invoice/payments/suites/dashboard and tenant billing surfaces.

### Planned / in discovery

See **Next up** and **Ideas batch C** in [`PRODUCT_BACKLOG.md`](PRODUCT_BACKLOG.md) (AI copilot UI, billing invoice history, Benefits click log, open-house blast, etc.).

## [2026-09-28]

### Added

- **Support→trial pipeline**: public contact tickets start as sales leads (`salesLeadStage`); Admin Support queue **Sales leads** filter + KPI; ticket detail pipeline stage + Trial invite / Canada CAD / Book a call reply macros (`utm_source=support_inbound`). Booking calendar URL stored in **SystemConfig** (`sales_calendar_url`), editable on the ticket sidebar.
- Owner NXRENT plan renewals targeted at **midnight America/New_York** on the anniversary charge day (`billingDayStart`); Stripe migrate script for existing subscriptions.
- Admin **Plan payments** salon directory (search, last paid, totals) — click a salon for that workspace’s payment history and refunds.
- Admin Owners drawer / workspace snapshot: **Last paid** (amount + date); **Charge now** on credits for live Stripe subs.
- Ops script `scripts/charge-owner-plan-now.ts` (**catchup-v4**): end fake midnight-migrate trial, catch-up invoice with subscription card, record plan payment, clear pay hold.
- Product backlog: **CAD workspace currency** (Canadian salon demand from support inquiry #26-0013).

### Fixed

- Admin Charge now / catch-up path when Stripe returns a **$0 paid** invoice after ending a reschedule trial (explicit catch-up invoice + payment method).
- Owner plan billing repair (`repairOwnerPlanBillingCycle`) aligned with catch-up-v4: default PM on customer **and** subscription, `NxrentPlanPayment` row, clear reject for canceled subs, tagged catch-up invoices for webhook restore.
- Admin **Missed [due] · Next [anniversary]** labels when Pay hold / overdue while the rolled-forward next bill is ahead.
- Stripe `customer.subscription.deleted` sets pay hold + canceled note so “Needs Stripe” accounts are not left looking billable at midnight.

### Changed

- Owners drawer: removed duplicate Workspace action; renter payment rails labeled **Renter rails** (not confused with NXRENT plan payments).
- Admin Plan payments copy and filters for salon-first navigation.
- Owner plan Charge now / catch-up: shared Stripe charge helper + invoice payment-intent helper; clearer admin “No Stripe sub / Re-subscribe” copy; removed deprecated `billingNoon` alias.

## [2026-09]

### Added

- Verified license registry prefill (**NY / CO / TX** open data) — confirm-to-apply on web vault + native; other states board-lookup links.
- Deferred renter transfers (`PENDING`/`APPLIED`), daily apply cron, mid-month rent proration / credit.
- Location-scoped invoice analytics and finance CSV exports (invoices, tenants, credits, deposits, transactions).
- Prospect SMS consent on salon/waitlist intake; vacancy follow-up SMS; inbound pause + STOP.
- Public listing view beacon + performance funnel card.
- Native: Locations CRUD, billing-hold recovery gate, deposit deduct/closeout, Automations jurisdiction editor, renter vault OCR.
- Lease Contracts hub template picker; `needsResign` when signature exists without acknowledgment.
- Signup/session IP stamping for admin fake-account bans; curated jurisdiction board/lookup defaults.

### Changed

- Manager financial mutate hardening via `ownerInvoiceWhere`.
- License OCR apply includes license #; board lookup from jurisdiction profile.
