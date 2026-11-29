-- Owner-direct Stripe connects before acceptStripeAch was set on OAuth should offer ACH.
UPDATE "SalonOwner"
SET "acceptStripeAch" = true
WHERE "acceptStripePayments" = true
  AND "stripeSecretKey" IS NOT NULL
  AND trim("stripeSecretKey") <> ''
  AND "paymentMode" = 'OWNER_DIRECT'
  AND "acceptStripeAch" = false;
