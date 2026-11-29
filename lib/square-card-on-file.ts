import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { squareApiFetch } from "@/lib/square-api";
import {
  createSquareIdempotencyKey,
  createSquareReferenceId,
} from "@/lib/square-request-ids";
import { tenantWorkspaceAllowsAutopay } from "@/lib/tenant-workspace-plan";

type DbLike = Pick<PrismaClient, "tenant">;

export function extractSquareCardLast4(card: Record<string, unknown> | undefined): string | null {
  if (!card) return null;
  const last4 = String(card.last_4 ?? card.last4 ?? "").trim();
  return last4 || null;
}

export async function ensureSquareCustomerForTenant(
  db: DbLike,
  params: {
    tenantId: string;
    tenantName: string;
    tenantEmail: string | null;
    squareApplicationId: string | null;
    squareAccessToken: string;
    existingCustomerId: string | null;
  },
): Promise<{ ok: true; customerId: string } | { ok: false; error: string }> {
  if (params.existingCustomerId) {
    return { ok: true, customerId: params.existingCustomerId };
  }

  const { res, data } = await squareApiFetch(
    params.squareApplicationId,
    params.squareAccessToken,
    "/v2/customers",
    {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: createSquareIdempotencyKey("customer", params.tenantId),
        given_name: params.tenantName,
        email_address: params.tenantEmail || undefined,
        reference_id: createSquareReferenceId(params.tenantId),
      }),
    },
  );

  const customerId = String(data?.customer?.id ?? "").trim();
  if (!res.ok || !customerId) {
    return {
      ok: false,
      error: data?.errors?.[0]?.detail || "Could not create Square customer profile",
    };
  }

  await db.tenant.update({
    where: { id: params.tenantId },
    data: { squareCustomerId: customerId },
  });

  return { ok: true, customerId };
}

export async function createSquareCardOnFile(params: {
  squareApplicationId: string | null;
  squareAccessToken: string;
  customerId: string;
  sourceId: string;
  tenantId: string;
}): Promise<
  | { ok: true; cardId: string; last4: string | null }
  | { ok: false; error: string }
> {
  const { res, data } = await squareApiFetch(
    params.squareApplicationId,
    params.squareAccessToken,
    "/v2/cards",
    {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: createSquareIdempotencyKey(
          "card",
          params.tenantId,
          params.sourceId,
        ),
        source_id: params.sourceId,
        card: { customer_id: params.customerId },
      }),
    },
  );

  const card = data?.card as Record<string, unknown> | undefined;
  const cardId = String(card?.id ?? "").trim();
  if (!res.ok || !cardId) {
    return {
      ok: false,
      error: data?.errors?.[0]?.detail || "Could not save card on file",
    };
  }

  return { ok: true, cardId, last4: extractSquareCardLast4(card) };
}

export async function persistTenantSquarePaymentMethod(
  db: DbLike,
  params: {
    tenantId: string;
    squareCustomerId: string;
    squareCardId: string;
    last4: string | null;
    enrollAutopay: boolean;
  },
) {
  const data: Prisma.TenantUpdateInput = {
    paymentProvider: "SQUARE",
    paymentMethod: "CARD",
    paymentLast4: params.last4,
    squareCustomerId: params.squareCustomerId,
    squareCardId: params.squareCardId,
  };
  const enroll = params.enrollAutopay && (await tenantWorkspaceAllowsAutopay(db, params.tenantId));
  if (enroll) {
    data.autoPayEnabled = true;
  }
  await db.tenant.update({ where: { id: params.tenantId }, data });
}
