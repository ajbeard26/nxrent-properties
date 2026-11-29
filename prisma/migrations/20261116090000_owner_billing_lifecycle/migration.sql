-- CreateTable
CREATE TABLE "OwnerBillingSubscription" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "currentOwnerId" TEXT,
    "providerSubscriptionId" TEXT NOT NULL,
    "providerCustomerId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "providerStatus" TEXT NOT NULL,
    "billingPeriodStart" TIMESTAMP(3),
    "billingPeriodEnd" TIMESTAMP(3),
    "originalPaymentFailedAt" TIMESTAMP(3),
    "nextRetryAt" TIMESTAMP(3),
    "holdAt" TIMESTAMP(3),
    "suspendAt" TIMESTAMP(3),
    "cancelAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "reactivatedAt" TIMESTAMP(3),
    "lastSuccessfulPaymentAt" TIMESTAMP(3),
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "lastReconciledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnerBillingSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerBillingInvoice" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "providerInvoiceId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "amountRemaining" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "failedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "retryStartedAt" TIMESTAMP(3),
    "retryCompletedAt" TIMESTAMP(3),
    "retryAttemptCount" INTEGER,
    "retryError" TEXT,
    "hostedInvoiceUrl" TEXT,
    "invoicePdf" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnerBillingInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerBillingEvent" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "notify" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3),
    "deliveryLeaseUntil" TIMESTAMP(3),
    "deliveryError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnerBillingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerBillingCheckout" (
    "ownerId" TEXT NOT NULL,
    "attemptKey" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "sessionId" TEXT,
    "url" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnerBillingCheckout_pkey" PRIMARY KEY ("ownerId")
);

-- CreateIndex
CREATE UNIQUE INDEX "OwnerBillingSubscription_currentOwnerId_key" ON "OwnerBillingSubscription"("currentOwnerId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerBillingSubscription_providerSubscriptionId_key" ON "OwnerBillingSubscription"("providerSubscriptionId");

-- CreateIndex
CREATE INDEX "OwnerBillingSubscription_ownerId_createdAt_idx" ON "OwnerBillingSubscription"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "OwnerBillingSubscription_currentOwnerId_status_idx" ON "OwnerBillingSubscription"("currentOwnerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerBillingInvoice_providerInvoiceId_key" ON "OwnerBillingInvoice"("providerInvoiceId");

-- CreateIndex
CREATE INDEX "OwnerBillingInvoice_subscriptionId_status_failedAt_idx" ON "OwnerBillingInvoice"("subscriptionId", "status", "failedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerBillingEvent_dedupeKey_key" ON "OwnerBillingEvent"("dedupeKey");

-- CreateIndex
CREATE INDEX "OwnerBillingEvent_notify_sentAt_deliveryLeaseUntil_idx" ON "OwnerBillingEvent"("notify", "sentAt", "deliveryLeaseUntil");

-- CreateIndex
CREATE INDEX "OwnerBillingEvent_subscriptionId_createdAt_idx" ON "OwnerBillingEvent"("subscriptionId", "createdAt");

-- AddForeignKey
ALTER TABLE "OwnerBillingSubscription" ADD CONSTRAINT "OwnerBillingSubscription_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "SalonOwner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerBillingInvoice" ADD CONSTRAINT "OwnerBillingInvoice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "OwnerBillingSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerBillingEvent" ADD CONSTRAINT "OwnerBillingEvent_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "OwnerBillingSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Database invariants also protect writes outside the application.
ALTER TABLE "OwnerBillingSubscription" ADD CONSTRAINT "OwnerBillingSubscription_status_check"
  CHECK ("status" IN ('active', 'past_due', 'on_hold', 'suspended', 'canceled'));
ALTER TABLE "OwnerBillingSubscription" ADD CONSTRAINT "OwnerBillingSubscription_workspace_slot_check"
  CHECK ("currentOwnerId" IS NULL OR "currentOwnerId" = "ownerId");
ALTER TABLE "OwnerBillingInvoice" ADD CONSTRAINT "OwnerBillingInvoice_amount_check"
  CHECK ("amountRemaining" >= 0);
ALTER TABLE "OwnerBillingCheckout" ADD CONSTRAINT "OwnerBillingCheckout_interval_check"
  CHECK ("interval" IN ('month', 'year'));
