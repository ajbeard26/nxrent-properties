# NXRENT Beauty Industry Ambassador Program

Unified on **nxrent.com** (no subdomain). Partner Center: `/ambassadors/partners/*`. Admin: **Tools → Ambassadors**.

## Payout methods (only)

- **ACH** direct deposit (encrypted bank details; admin-manual send + confirm)
- **Paper check** by mail (admin issue / mail / clear / void)

PayPal, debit cards, crypto, and digital wallets are not supported and are not in the schema.

## Defaults (Admin → Ambassadors → Config)

| Setting | Default |
|---------|---------|
| Minimum payout | $25 |
| Commission hold | 30 days |
| Processing day | 15th UTC |
| Commission rate | 10% (1000 bps) |
| Duration | 12 paid months / referral |
| ACH fee | $0 |
| Check fee | $0 |
| Tax docs required before payout | yes |
| Security hold after payout-detail change | 72 hours |

## External providers & deployment blockers

| Need | v1 | Blocker for automation |
|------|----|------------------------|
| ACH send | Manual from NXRENT business bank; admin records transaction ref; **Paid only after confirm** | Stripe Treasury / bank ACH API / Plaid not wired |
| Bank verify | Manual `verificationStatus` | Instant account verification provider TBD |
| Check printing / mailing | Admin workflow | Print vendor optional |
| 1099 e-file | Status + annual earnings; TIN encrypted; admin UI shows last4 only | IRS e-file partner TBD |
| Tax file storage | `data/ambassador-tax/{profileId}/` on disk | Confirm durable private object storage in production |
| Encryption KEK | `NXRENT_PAYMENT_SECRETS_KEY` (same as payment secrets) | Must be set in production before ACH/TIN enrollment |

## Cron

- Slug: `ambassador-commissions` (daily bundle)
- Promotes held ledger rows, posts monthly commissions for active referred SaaS subscriptions, generates eligible payouts on the processing day

## Auth

Reuses NXRENT `User` sessions. Existing customers apply without a second account. `/ambassadors/login` redirects to `/login?next=/ambassadors/partners`.

## Legal

Apply form requires acceptance of Terms of Service, Privacy Policy, and Ambassador Program acknowledgements. Acceptance is stored on `AmbassadorApplication` (`termsAcceptedAt`, `privacyAcceptedAt`, `termsVersion`). Program terms: `/terms#ambassador-program`. Privacy: `/privacy#ambassador-program`.

## Migration

```bash
npx prisma migrate deploy
# or
npx prisma db push
```

## Tests

```bash
npm test
```

Unit coverage under `lib/ambassador/*.test.ts`: payout state machine, ledger fingerprint + 30-day hold + min-balance carry-forward, tax gate, ACH/TIN encryption + masking, partner status / IDOR ownership guard.
