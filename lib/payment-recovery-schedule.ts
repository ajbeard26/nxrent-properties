export type PaymentRecoveryReason = "FAILED" | "ABANDONED";

const FAILED_PAYMENT_RECOVERY_STAGES = [
  {
    subject: "Payment still needs attention",
    waitMinutesBefore: 15,
    copy: "Please reopen your invoice and try the payment again.",
  },
  {
    subject: "Payment retry needed",
    waitMinutesBefore: 24 * 60,
    copy: "Your balance is still open. Updating your payment method usually resolves this quickly.",
  },
  {
    subject: "Final payment follow-up",
    waitMinutesBefore: 48 * 60,
    copy: "Please contact your workspace if you need help arranging payment.",
  },
] as const;

const ABANDONED_PAYMENT_RECOVERY_STAGES = [
  {
    subject: "Finish your payment",
    waitMinutesBefore: 30,
    copy: "Your checkout was not completed. Your invoice is still ready when you are.",
  },
  {
    subject: "Your invoice is still open",
    waitMinutesBefore: 24 * 60,
    copy: "You can return to your invoice and finish securely with your workspace's payment provider.",
  },
] as const;

export function paymentRecoveryStages(reason: string | null | undefined) {
  return reason === "ABANDONED" ? ABANDONED_PAYMENT_RECOVERY_STAGES : FAILED_PAYMENT_RECOVERY_STAGES;
}

export function recoveryNextAtAfterStage(
  stageIndex: number,
  from = new Date(),
  reason: PaymentRecoveryReason = "FAILED",
): Date | null {
  const stage = paymentRecoveryStages(reason)[stageIndex];
  if (!stage) return null;
  return new Date(from.getTime() + stage.waitMinutesBefore * 60_000);
}
