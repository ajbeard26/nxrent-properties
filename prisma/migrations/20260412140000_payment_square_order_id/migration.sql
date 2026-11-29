-- Match Square payment webhooks to hosted checkout rows when reference_id is missing
ALTER TABLE "Payment" ADD COLUMN "squareOrderId" VARCHAR(64);
CREATE INDEX "Payment_squareOrderId_idx" ON "Payment"("squareOrderId");
