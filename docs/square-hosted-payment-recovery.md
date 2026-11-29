# Square hosted payment stuck in Collections — 2026-11-17

The screenshot shows a $187.79 hosted checkout for Mandi Darbee / Shear Beauty
still pending in Collections. The owner reports receiving payment. Production
Square/payment/SMTP records were not accessed during implementation, so the exact
live event/delivery failure has not been asserted or manually overwritten.

## Defects fixed

- Hosted recovery used the stored Square token directly, bypassing the existing
  encrypted-secret reader and OAuth refresh. It now uses `ensureSquareAccessToken`
  with the invoice owner's credentials and production/sandbox application choice.
- Old recovery inferred completion from order state/tender authorization. Recovery
  now retrieves the actual Payment through its order tender, verifies its ID,
  order, location, currency, amount and COMPLETED status. APPROVED/PENDING,
  missing confirmation, split tender and mismatches remain for review.
- A failed webhook could leave pending payments whose invoice was already paid
  invisible to the open-invoice reconciliation batch. Collections also checks
  those rows directly, and old FAILED hosted attempts can be recovered rather
  than remaining abandoned after an incorrect earlier clear.
- Square settlement, invoice standing and notification-queue enrollment now commit
  in one invoice-locked transaction. Delayed failures cannot downgrade a confirmed
  payment. Unknown settlement amounts are not treated as proof of payment.
- Receipt delivery was fire-and-forget, and SMTP failures were ignored. Square
  settlement now awaits a durable delivery attempt. Owner and renter email attempts
  are independent; successful sends are deduplicated against sent invoice logs
  across retries, with stable Message-IDs. SMTP-disabled is a delivery failure,
  not a successful receipt. User notification preferences remain respected.
- Failed receipt attempts retain their error, next retry, attempt counter and
  lease in Payment. The existing five-minute reconciliation job retries them,
  including when there are no longer open invoices. No scheduler was added.
- Admin single/bulk Clear and owner-history cleanup now verify Square first.
  Completed payments settle instead of being cleared; unknown/open/processing
  checkouts are blocked. An unpaid checkout must be canceled in Square before
  local clearing. New hosted checkout is blocked until prior Square attempts have
  been verified, avoiding a second purchase while an earlier payment is uncertain.
- Collections shows a warning for confirmed payments with pending notification
  delivery, with a link to Email & SMS logs/configuration.

Recovery makes no charge, capture, refund or subscription request. The only
provider mutations this recovery may use are existing OAuth token renewal.
Renter payments remain owner-direct; NXRENT's platform Stripe is not involved.

The provider lookup follows Square's documented
[order-to-payment retrieval](https://developer.squareup.com/docs/orders-api/manage-orders/retrieve-orders).

## Rollout and the existing payment

1. Back up and review schema drift, then apply the additive migration
   `20261117090000_square_settlement_notifications` with `npx prisma migrate deploy`
   before starting the new application. Generate Prisma and build/restart normally.
2. Verify the existing payment KEK, owner Square OAuth connection, Square webhook
   URL/signature configuration, SMTP and the existing five-minute payment-recovery
   schedule. No new environment variable or scheduler is required.
3. Refresh Admin → Collections. The existing stored order ID is looked up with
   that salon's Square credentials. Only verified capture updates the payment and
   invoice and removes the stale entry. Do not take payment again or mark it paid
   solely from a screenshot. Unverifiable rows remain pending for review.
4. Check owner `owner_payment_received` and renter `payment_confirmation` email
   logs. Temporary failures remain queued and retry; a Collections warning remains
   until delivery completes. Required notification preferences are respected.

The migration defaults pending-notification enrollment to false. It does not send
receipts to every historical confirmed payment, alter amounts, make charges or
repair the live record by itself. Existing stale rows enroll after verified
settlement. As with any SMTP acknowledgement, a crash after SMTP accepts mail but
before the sent log commits can still cause a duplicate on retry; delivery is
at-least-once rather than a claim of transactional exactly-once email.

## Verification

- 341 tests pass, including 11 new recovery/delivery tests: tender ID formats,
  captured versus authorized/processing funds, merchant/location/order/currency
  mismatch, split-tender review, provider failures, safe cancellation, awaited
  receipt delivery and restart retry after SMTP failure.
- TypeScript, Prisma schema validation and targeted lint pass.
- The Collections panel keeps its one pre-existing lint error (one before and
  one after); the edited email helper has zero lint errors. No new lint errors
  were introduced in either integration file.
- Provider and SMTP workflow tests use mocks. No production DB migration, live
  settlement change, charge, refund, email send or deployment was performed.
- Staging database concurrency, Square sandbox and SMTP integration acceptance
  still need to run before production rollout.
- Production build compiled successfully, completed TypeScript and generated all
  472 pages with dummy database credentials. Its final exit was blocked by the
  installed Next.js security advisory (`SecurityFatalError`); the framework
  security upgrade should be addressed before deployment. No unrelated framework
  upgrade was performed as part of this payment fix.
