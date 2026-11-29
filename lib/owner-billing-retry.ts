import { recoveryRetryDecision } from "@/lib/owner-billing-lifecycle-policy";

export type RecoveryInvoice = { id: string; status: string | null; attempt_count: number };
export type RecoveryAttempt = { retryStartedAt: Date | null; retryCompletedAt: Date | null; retryAttemptCount: number | null };

/** Persist first, collect using one stable key, reconcile unknown outcomes. */
export async function executeOwnerRecoveryRetry<T extends RecoveryInvoice>(input: {
  now: Date; retryAt: Date; invoice: T; attempt: RecoveryAttempt;
  persist: (patch: Partial<RecoveryAttempt> & { retryError?: string }) => Promise<unknown>;
  pay: (id: string, key: string) => Promise<T>;
  retrieve: (id: string) => Promise<T>;
}): Promise<T> {
  const { invoice, attempt, now } = input;
  const decision = recoveryRetryDecision({ now, retryAt: input.retryAt, invoiceStatus: invoice.status ?? "unknown",
    startedAt: attempt.retryStartedAt, completedAt: attempt.retryCompletedAt,
    attemptsBefore: attempt.retryAttemptCount, providerAttempts: invoice.attempt_count });
  if (decision === "failed") {
    await input.persist({ retryCompletedAt: attempt.retryCompletedAt ?? now });
    return invoice;
  }
  if (decision !== "pay") return invoice;
  if (!attempt.retryStartedAt) await input.persist({ retryStartedAt: now, retryAttemptCount: invoice.attempt_count });
  try {
    const result = await input.pay(invoice.id, `owner-recovery:${invoice.id}:12h`);
    // A processing payment is not a decline. Its next webhook/run resolves it.
    if (result.status === "paid") await input.persist({ retryCompletedAt: now });
    return result;
  } catch (error) {
    const err = error as { type?: string; message?: string };
    await input.persist({ retryError: err.message?.slice(0, 500) ?? "Provider request failed",
      ...(err.type === "StripeCardError" ? { retryCompletedAt: now } : {}),
    });
    return input.retrieve(invoice.id);
  }
}
