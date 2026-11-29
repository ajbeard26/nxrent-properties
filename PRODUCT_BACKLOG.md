# NXRENT product backlog

This is a discovery queue, not a release commitment. Shipped work belongs in issues, pull requests, [`CHANGELOG.md`](CHANGELOG.md), and release notes; this file should only describe the current product shape and genuinely open opportunities.

**Last reviewed:** 2026-10-17

## Next up (recommended order)

1. **Owner AI copilot UI** — Growth+ API exists; ship a first surface (start with waitlist reply drafts).
2. **Lead → trial funnel board** — admin view: public ticket → trial → first plan payment.
3. **Tour-day hotels** — from a booked self-serve tour, open Trip.com hotels for that city and date.

**Legacy Contracts → Agreements (2026-10):** Renters → Contracts UI retired (redirect to `/agreements`). Landlord details + portal-lease archive on Agreements hub. Do **not** delete Tenant lease ack columns until legal retention/export; optional later: copy unsigned custom body into `AgreementTemplate`.

Shipped this pack (2026-10): public hours/holidays, salon-page tour embed, before/after photo stories, duplicate suite + bulk photo progress.

**Documents & Agreements:** Slice A–I shipped (templates through lifecycle notifications). Optional later: drag-drop canvas with page/x/y coordinates (true DocuSign-style layout); INITIALS/TEXT field types; witness multi-party.

**UX unification:** Phase 1–4 shipped (black / blue / gray across owner, renter, marketing/auth, public salon, and admin accent; portal amber aliases removed). Intentional amber remains for admin warnings, unavailability chips, and star ratings.

## Finish queue (half-built / polish)

Work that already has schema, API, or UI pieces and needs a clear finish pass — not greenfield.

| Item | Status | Finish |
| --- | --- | --- |
| **Lead Source ROI** | Shipped — Tenant attribution + Waitlist ROI panel + CSV | Optional: location-scoped ROI for managers; native Waitlist surface |
| **Dispute response workspace** | Shipped — Invoice dispute fields + Collections Disputes panel + checklist | Optional: Square disputes path |
| **Owner AI copilot** | Growth+ API (`/api/owner/ai/copilot`) with no product UI | Surface in Messages / waitlist / lease editor + OpenAI config UX |
| **Lead → trial funnel board** | Stages + won auto-close shipped; no conversion board | Admin funnel: tickets → trial → first plan payment |
| **Owner health summary** | Dashboard card + richer checks (collections, autopay %, leases ending) | Optional: real COI/license compliance check |
| **Payment / installment plans** | Modal + Settings + portal autopay copy for split installments | Spot-check native portal autopay copy |
| **Native CAD / money format** | Billing health + invoice maps use workspace currency; ACH stays USD | Spot-check remaining ops screens |
| **Featured boost (native)** | Native Public page CTA + Stripe checkout via Linking | Deep-link return polish optional |
| **Public application questions (native)** | Native editor + save; web Waitlist Questions has apply-form preview | Native apply preview optional |
| **Payout pulse labeling** | Week cleared payments + Stripe Connect payouts; no Square bank deposits | Label honestly (“payments cleared”) or add Square settlement read |
| **Rent-due push / wallet** | Dunning push + `invoiceId` payload | Verify native open-to-pay; wallet pass still deferred |
| **CA license registry** | Honest unsupported UX + board links | Live API only when DCA/open-data terms allow |
| **Lease packs (ON/BC/TX/FL)** | Template keys + copy shipped | Legal review before marketing as “compliant” |
| **Open-house / tour recovery** | Self-serve tours + no-show recovery cron shipped | Paid open-house blast SKU still open (boost family) |
| **Legacy NXRENT Payments** | Checkout paths removed (treated as OWNER_DIRECT); activate/onboard already 410 | Optional later: drop Express archive panel + `paymentMode` enum once Connect balances are $0 and columns unused |
| **Costco leftovers** | Perk removed from web + native catalogs; card does not render | Delete dead `CostcoPerkCard`, drop Costco from support keywords and the native README |

## Product snapshot

NXRENT is a workspace for rental operations, designed first for salons, barbershops, studios, and other beauty businesses. The product currently includes:

- Owner workspace, renter portal, admin workspace, public availability pages, and an Expo mobile app.
- **Benefits** (Growth & Scale): Viator tour cards and Trip.com travel (hotels, flights, trains, cars, tours). Costco Wholesale is removed; the partner-perk catalog is empty until a replacement offer exists.
- Owner-connected Stripe or Square checkout, autopay, invoices, late fees, deposits, discounts, receipts, failed-payment and abandoned-checkout recovery, and payout reconciliation (incl. week “cleared” payout pulse).
- Optional **invoice tax** (GST/HST/sales tax rate + label) on new renter invoices; **installment payment plans** (modal + owner toggle + Collections badges); **annual NXRENT plan** Checkout interval.
- A 7-day owner trial, founding discounts, billing credits, 12-hour post-due grace, 5-day payment-hold window, and automated standing reconciliation (web + native hold recovery screens).
- Owner plan renewals at **midnight America/New_York** on the anniversary day; admin **Charge now** / catch-up invoice for skipped cycles; salon-grouped Plan payments directory.
- **Support→trial pipeline** for public contact tickets (stage, Sales leads queue filter, trial/Canada/call macros with `support_inbound` UTMs; calendar URL in SystemConfig); founding CTA on contact thank-you.
- Verified Telnyx toll-free SMS for consented reminders, verification codes, receipts, dunning, pay-by-text, two-way messaging, and consented prospect vacancy follow-up (paused on inbound / STOP).
- Renter profiles, leases (US + **ON/BC/TX/FL booth packs**, template picker + ack/`needsResign`), documents, specialty compliance rules, curated jurisdiction board/lookup defaults, license OCR prefill, **NY/CO/TX open-data registry verify-to-apply** (CA manual board lookup), expiration reminders, and renewal upload requests.
- Waitlist intake, lead attribution fields, application stages, self-service tours, vacancy matching, email + SMS follow-up automation, and application-to-move-in handoff.
- **Public salon page** + **city / city×niche booth-rent directories** with **Featured listing boost** (paid pin while `featuredUntil` active).
- Multi-location reporting and exports, audited renter transfers with deferred effective dates and rent proration, and location-manager scope.
- Move-out closeout checklists; repair inbox with **SLA aging filters** (48h / 7d / vendor / waiting).
- Public salon listing performance (views + inquiry/tour/application/conversion funnel).
- Native location CRUD, billing-hold gate, deposit deduct/closeout, Automations jurisdiction editor, renter vault OCR.
- Server-paginated admin directories and logs, saved views, support SLA sorting, and audited support impersonation.

## Recently shipped (2026-10 pack)

- Settings hubs restyled (Billing overview/plan/payment/extras, Providers path-first, Benefits tour + Trip cards). Costco Wholesale removed. Payment and plan logic unchanged.
- Contracts workspace retired into Documents → Agreements (redirect + landlord panel + legacy portal-lease archive; ack data retained).
- Unified Inbox polish: Message channel metadata + work-order link; Inbox permission OR; channel filters; Send as SMS; WO SMS allowlist fix; usage panel; admin SMS/WO metrics (SMS packs still not self-serve).
- Suite vacancy spotlight: Suite.spotlightUntil + Stripe checkout/webhook + Waitlist CTA + city/niche Spotlight strip.
- Dispute response workspace: Invoice dispute fields, webhook → Collections Disputes panel (case URL, deadline, evidence checklist).
- Lead Source ROI: Tenant lead/UTM fields, move-in copy + backfill, Waitlist ROI panel + CSV.
- UX unification Phase 1–4: black / blue / gray owner + renter portals; marketing/auth/public salon + admin accent parity; portal amber aliases removed; amber kept for warnings / stars / unavailability.
- Documents & Agreements Slice A–I (templates, TipTap builder, send/sign/PDF, reminders, Sign+, SMS, native, signing order, inline fields, lifecycle notify).
- Featured listing boost (Stripe one-time checkout, webhook apply, city sort + badge, Waitlist Public page promo card).
- City × niche booth-rent landings + UTM CTAs.
- Invoice tax fields (owner settings → new invoices / autopay / payment-plan pieces).
- Annual plan prepay Checkout interval (month/year).
- Rent installment plans: API + Collections modal/schedule + Settings toggle + Plan #/# badges.
- Owner payout pulse (“cleared this week”) on Providers reconciliation.
- Maintenance / repairs SLA board filters in unified inbox.
- ON/BC/TX/FL lease template packs.
- CA license: clearer unsupported / board-lookup UX (no live DCA API).
- Canada signup/locale polish (register `?country=CA` before paint, Google OAuth country/TZ, `/ca`).
- Canada demo sandbox (`/demo/ca`) + web CAD money on invoice / Collections / portal payments.
- Native Featured boost CTA, application questions editor, CAD money sweep (owner/tenant finance).
- COI move-in / portal provision gates when Automations COI gate is on.
- Won-lead auto-close on register/Google signup; trial setup nudges cron (day 3/6).
- Founding spots CTA on public contact thank-you.
- Industries + Settings Workspace profile UI polish; Waitlist Public listing cleanup; Product footer Canada demo link removed.

## Recently shipped (2026-09 pack)

- Deferred renter transfers, location-scoped finance exports, prospect SMS consent + vacancy follow-up.
- Public listing performance beacon; native Locations / billing-hold / deposits / OCR / move-out progress.
- NY/CO/TX license registry verify-to-apply; Support→trial pipeline; midnight-ET plan renewals + catch-up Charge now.

## Priority queue

### Revenue and conversion

- [x] **Lead Source ROI**: Tenant attribution + Waitlist report (collected by source/campaign) + CSV export.
- [x] **Dispute response workspace**: Stripe case links, deadlines, evidence checklist in Collections → Disputes.
- [x] **Payment plan UX**: Collections modal + schedule + Settings toggle + Plan #/# badges.
- [ ] **Secondary payer**: optional guarantor / alternate payer for invoices and payment plans.

### Marketplace / paid visibility (boost family)

- [x] **Featured listing boost**: paid pin on city / city×niche directories + Public page promo.
- [x] **Suite vacancy spotlight**: paid pin for one vacant suite on city / city×niche directories (7–14 days default).
- [ ] **Open-house promo blast**: tour window + consented waitlist SMS/email + city banner (one checkout SKU).
- [ ] **Verified listing badge**: quarterly trust badge after photo/address/docs checklist.
- [ ] **City category sponsor**: scarce #1 slot for a city×niche for 30 days.
- [ ] **Weekly city digest feature**: paid slot in automated prospect email for that city.
- [ ] **Prospect alert Pro (B2C)**: prospects pay for early vacancy alerts by city + specialty.
- [ ] **Renter referral bounty**: owner-defined move-in reward + attribution (optional platform fee).
- [ ] **Launch-week listing pack**: 7-day featured + story/QR assets + waitlist CTA for new openings.
- [ ] **Homepage / marketplace carousel slot**: paid rotation on NXRENT marketing or booth-rent hub.
- [ ] **Multi-location boost bundle**: discounted featured pack across N sites.
- [ ] **White-label salon page**: remove NXRENT chrome / custom domain (Scale add-on).
- [ ] **Lead credits marketplace**: warm niche-matched intros as credit packs (high trust risk).
- [ ] **Partner attach**: background-check / COI order from waitlist (affiliate or markup).

### Multi-location operations

- [ ] **Shared-resource booking**: shampoo bowls, photo rooms, and other limited resources across suites.

### International / currency

- [x] **CAD workspace currency** (US+CA on one login): country/currency/TZ, `/ca`, CA addresses, CAD renter Stripe/Square, financial lock. NXRENT plan stays USD.
- [x] **Canada demo sandbox**: `/demo/ca` + `createDemoSandbox` market seed (CAD, provinces, CA copy).
- [x] **Web CAD invoice/collections display**: `collectionMoney` / salon currency on new invoice, Collections, portal payments (native sweep still open).
- [~] **Native CAD / currency parity**: major owner/tenant money surfaces swept; spot-check ops screens.
- [ ] **CAD NXRENT plan prices** (optional): only when explicitly configured in admin/Stripe.
- [x] **GST/HST / sales-tax line items** on renter invoices (owner rate + label).

### Compliance and move-out

- [x] **Verified license registry prefill** for NY / CO / TX; CA/other boards remain link-only.
- [x] **Province/state lease packs** (ON / BC / TX / FL template keys) — legal review still open.
- [x] **COI move-in / portal gate**: waitlist move-in requires insurance reviewed when gate on; portal provision blocked until current COI on file.
- [ ] **House rules + amenity ack** as a one-time portal step (separate from lease).
- [ ] **Access codes / keys vault** with audit log.
- [ ] **Background-check / ID partner hooks** from waitlist stage.

### Admin / platform billing (ops polish)

- [x] **Missed vs next bill labels**; **Charge now** catch-up path (catchup-v4).
- [x] **Annual NXRENT plan prepay** Checkout interval.
- [x] **Owner payout pulse** on Providers reconciliation.

## Growth experiments

- [ ] Suite-specific vacancy subscriptions for prospects.
- [x] **Self-serve tours + no-show recovery** (cron + waitlist toggles) — paid open-house blast SKU still open above.
- [ ] Renter referral links with move-in attribution and owner-defined rewards *(owner referrals shipped; renter-side not)*.
- [ ] Vacancy revenue forecasts and suggested follow-up priority.
- [ ] Read-only accountant seats for finance reports and exports.
- [ ] Owner health summary combining occupancy, collections, compliance, and churn risk *(half-built — Finish queue)*.
- [ ] Instagram / QR listing kit (tracked creatives for bio + stories).
- [ ] Notice-to-vacate → auto waitlist blast for that suite type.
- [ ] **Owner AI copilot UI** (Growth+ API exists; no product surface yet).
- [x] **Won-lead auto-close** on owner register / Google signup.
- [x] **Trial setup nudges** day-3/6 cron (missing suite / processor).
- [x] **Featured boost + application questions** on native Public page.

## New feature batch (discovery · 2026-10)

Fresh ideas beyond the boost family and finish queue — promote into **Next up** when picked.

### Owner ops (high leverage)

- [ ] **Smart collections playbooks**: one-tap sequences (reminder → pay-by-text → late fee) with preview + undo.
- [ ] **Vacancy scoreboard**: per-suite days vacant, estimated lost rent, suggested waitlist actions.
- [ ] **Lease renewal campaign**: 60/30/14-day pipeline with bulk SMS/email + `needsResign` tracking.
- [ ] **Vendor directory**: save plumbers/HVAC/cleaners, assign from repairs, optional cost on work order.
- [ ] **Key / access handoff checklist**: move-in and move-out steps with owner + renter ack.
- [ ] **Bulk rent change wizard**: select renters → new amount/effective date → notice + optional lease re-sign *(extends rent-increase campaigns)*.
- [ ] **Quiet hours + timezone digests**: no SMS outside window; weekly digest at local morning.

### Marketplace & demand

- [ ] **Compare nearby listings** (anonymous): price range / amenities in same city for prospects (no competitor names).
- [ ] **Saved searches for prospects**: email when a matching booth opens (free tier + Pro upgrade).
- [x] **Tour calendar embed**: public bookable slots on salon page (beyond current self-serve token links).
- [x] **Before/after suite photo stories** on public listing (lightweight gallery chapters).
- [ ] **“Available this month” filter** on city pages + sitemap priority for vacant suites.
- [ ] **Owner review / star rating** after move-out (opt-in, moderated) for public trust.

### AI / automation

- [ ] **AI waitlist reply drafts**: suggest first response from application answers (owner approves send).
- [ ] **AI lease clause explainers**: plain-language tips beside merge tags (not legal advice disclaimer).
- [ ] **Inbox triage labels**: auto-tag repairs vs billing vs lease from message text (Growth+).
- [ ] **Collections risk hints**: “likely to pay late” based on history (owner-only, no scoring sold externally).

### Renter portal

- [ ] **Split rent with roommate** (invite + % or fixed share; secondary payer lite).
- [ ] **Maintenance photo → auto ticket** with suggested priority.
- [x] **Benefits hub**: Viator and Trip.com cards, salon-city default, Trip.com hotels card, and click log. Tour-date hotels link is still open.
- [ ] **Rent receipt archive** (PDF zip by year) for taxes.
- [ ] **Preferred payment method reminder** when card expires before next due date.

### Platform / admin / sales

- [ ] **Salon success score** for CS: setup %, occupancy, collections health, listing live.
- [ ] **In-app product tours** for first 7 days (suites → payments → public page → first invoice).
- [ ] **Changelog / “What’s new” drawer** for owners (pull from CHANGELOG highlights).
- [ ] **Partner portal**: agencies see attached salons’ plan status (no renter PII) + referral payouts.
- [ ] **SMS credit gift packs** as sales close tools (admin grant).

## Ideas batch B (discovery · 2026-10)

Second brainstorm — salon-vertical specifics, mobile, trust, and light monetization not covered above.

### Salon / booth vertical

- [ ] **Chair / station map**: floor sketch with suite pins + vacant/occupied color (owner-drawn or upload).
- [ ] **Retail / product backcharge**: log chair-side product use → optional invoice line to renter.
- [ ] **Front-desk guest pass**: day passes for guest stylists with expiry + waiver ack.
- [ ] **Parking / locker inventory**: assignable assets with deposit hold.
- [x] **Hours & holiday calendar** on public salon page (auto “closed today” banner).
- [ ] **Specialty badges** on listings (bridal, color, barber, medspa) driven by workspace type + tags.
- [ ] **Kit / booth amenity packages**: preset amenity bundles per suite type at listing time.

### Trust & compliance

- [ ] **Renter ID selfie match** (optional partner) at move-in — confirm-to-order.
- [ ] **W-9 / tax form vault** with yearly re-request automation.
- [ ] **Incident log**: damage / noise / policy breaches with photo + renter response window.
- [ ] **Policy versioning**: house rules updates require re-ack before next rent period.
- [ ] **Insurance certificate OCR** → expiry date prefill (confirm before save).

### Mobile & notifications

- [ ] **Owner home widgets**: overdue count, tours today, vacant suites (iOS/Android).
- [ ] **Shake-to-report** bug from native with screen + account id (opt-in).
- [ ] **Offline draft invoices** then sync when online.
- [ ] **Watch / glanceable** rent-due for renters (optional).
- [ ] **Siri / Google Assistant shortcuts**: “NXRENT overdue” / “log cash payment”.

### Light monetization (non-boost)

- [ ] **SMS top-up packs** in-app (owner buys credits beyond plan allotment).
- [ ] **Premium email templates** marketplace (community or NXRENT packs).
- [ ] **Priority support SLA** add-on for Scale (4h first response).
- [ ] **Custom domain email From** (owner domain for renter mail) — Scale add-on.
- [ ] **Export API** (read-only renters/invoices) for accountants — paid meter.

### Community & content

- [ ] **Owner peer tips** (moderated): “how I filled 3 chairs in March” short posts.
- [ ] **City demand heat**: anonymized inquiry volume by city for owners considering expansion.
- [ ] **Template swap**: owners share lease addendum snippets (sanitized).
- [ ] **Renter spotlight** (opt-in) on public page — business name + specialty + Instagram.

### Quality-of-life

- [ ] **Undo toast** for void invoice / void payment (30s).
- [x] **Bulk suite photo upload** with drag-reorder + progress on Public page.
- [x] **Duplicate suite** (clone amenities/pricing + public photos for next chair).
- [ ] **Saved Collections filters** (named views: “ACH pending”, “cash this week”).
- [ ] **Keyboard shortcuts** on web hub (n = new invoice, / = search).
- [ ] **Print-friendly renter ledger** one-pager for in-person sit-downs.

## Ideas batch C (discovery · 2026-10-17)

From the Billing, Providers, and Benefits hub pass. These are the gaps the new layouts made obvious.

### Billing (owner → NXRENT)

- [x] **Platform invoice list**: last Stripe invoices on Settings → Billing (date, amount, status, hosted PDF). Credit ledger stays for referral months.
- [x] **Card on file summary**: brand, last4, and expiry read from the Stripe customer. “Update” opens the portal. No card numbers stored in NXRENT.
- [x] **Plan-change preview**: show proration vs the next full renewal before a tier or month/year switch, so a $0.78 `subscription_update` is not mistaken for the plan payment.
- [x] **Open invoice callout**: if Stripe has an open renewal, Billing shows that amount and a pay link beside the last full payment.

### Benefits

- [x] **Salon-city default**: tours and Trip.com open on the workspace city (renter portal uses the suite city).
- [x] **Outbound click log**: Trip.com searches and Viator product clicks append to the workspace audit log. No resale of renter data.
- [ ] **Tour-day hotels**: from a booked self-serve tour, a hotels search prefilled with that city and date.
- [x] **Trip.com hotels card**: live affiliate link for the salon city. Same card on the renter portal. No invented promo code.
- [x] **Renter card parity**: portal Benefits uses the same tour, travel, and hotels card as the owner hub.

### Providers and collections

- [ ] **Webhook heartbeat**: last successful owner Stripe or Square webhook time on the active path card.
- [ ] **Renter checkout preview**: what that path actually offers (card, Stripe ACH) on the Providers page.
- [ ] **Saved Collections views**: named filters such as “ACH pending” and “cash this week” (also listed under quality-of-life).

## Ideas parking lot (not prioritized)

### Money & collections

- [ ] **Rent increase campaigns**: bulk select → effective date → notice email/SMS → optional lease re-sign.
- [ ] **Billing anomaly digest** for marketplace staff (skipped cycles, $0 invoices, past_due Stripe).
- [ ] **Auto late-fee preview** on invoice before apply (show math + grace remaining).

### Growth & sales

- [x] **Support→trial pipeline** (2026-09-28).
- [x] **Founding spots countdown** on public contact thank-you + trial CTA.
- [x] **City + niche landing experiments** (booth-rent city×niche routes).
- [ ] **One-click demo workspace** for sales calls (seeded suites + fake renters, auto-expire).
- [ ] **Franchise / multi-brand parent account**: roll-up metrics across independently billed locations.
- [ ] **Agency / consultant partner program**: referral codes on owner signup attribution.
- [x] **Trial day-3 / day-6 nudge**: email to trialing owners missing suite or payments.
- [x] **Won-lead auto-close**: public-lead email registers as owner → ticket `WON` + owner link.
- [ ] **Broker / landlord co-marketing kit**: one-pager PDF + tracked referral link.
- [ ] **Lead→trial conversion board**: funnel by stage + time-to-trial / time-to-paid.
- [ ] **Webinar / office-hours booking** from support macros (reuse sales calendar URL).

### Day-to-day ops

- [ ] **Shared amenity booking** (same epic as multi-location shared-resource).
- [ ] **Supply closet / amenity charges**: consumables → optional invoice line.
- [x] **Maintenance SLA boards** (inbox repairs aging filters).
- [ ] **Occupancy heatmap** by location on dashboard.
- [ ] **Quiet hours / SMS quiet window** per location timezone.
- [ ] **Staff shift notes** (location managers leave handoff for next day).

### Renter experience

- [ ] **Rent-due push polish + wallet pass** *(push deep-link partial; wallet deferred)*.
- [ ] **Renter document checklist** progress (license · insurance · tax form · lease).
- [ ] **Community board** (optional / plan-gated).
- [ ] **Move-in day timeline** for new renters.
- [ ] **Pay-by-link in ticket replies** for a specific open invoice.
- [ ] **Portal dark mode** (system preference).

### Platform / admin

- [x] **Workspace currency + locale pack**.
- [x] **Staff macros** for support replies.
- [ ] **CA license registry** live API when terms allow.

## Engineering watchlist

- Keep legacy NXRENT Payments transaction and payout history read-only until settlement retention is complete. New rent collection remains owner-connected Stripe or Square.
- Keep compatibility data adapters and old route aliases only while production records or links still use them; remove them after measured migration, not by filename alone.
- Add cursor pagination only where page-number pagination shows a real database or usability limit.
- Do not increase the CSS `!important` budget. Prefer local specificity fixes when touching existing styles.
- Continue narrowing location-manager authorization at the API query boundary, not only in the interface.
- Keep OCR output as a suggestion that requires confirmation before it changes compliance status.
- After schema changes, run `npx prisma db push` on each deploy host before build (local push may fail if DB credentials differ).
- Prove Featured boost purchase → inquiry lift before stacking many marketplace SKUs.

## Deployment checks

- Run `npx prisma db push` before the production build when the Prisma schema changes.
- Keep `NEXT_PUBLIC_APP_URL` correct for production and demo hosts.
- Keep the verified Telnyx sender set to `+18337512362`.
- Run owner billing standing every 15 minutes for grace, hold, suspension, and restoration transitions.
- Run the daily cron bundle for reminders, digests, compliance, vacancy follow-up, payment recovery, pending transfers, and maintenance jobs.
- Run `npm run check:quality` and `npm run build` before deployment.
