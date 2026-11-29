import {
  asEnum,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

const ENTRY_TYPES = ["CHARGE", "PAYMENT", "ADJUSTMENT"] as const;

type Ctx = { params: Promise<{ leaseId: string }> };

export async function POST(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { leaseId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-ledger", ctx.actorUserId, {
    perIp: 60,
    perUser: 40,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const lease = await prisma.propertyLease.findFirst({
    where: { id: leaseId, ownerId: ctx.ownerId },
    select: { id: true },
  });
  if (!lease) return noStoreJson({ error: "Lease not found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    return noStoreJson({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const type = asEnum(body.type, "type", ENTRY_TYPES);
    const amountCents = Math.floor(Number(body.amountCents ?? 0));
    if (!Number.isFinite(amountCents) || amountCents === 0) {
      return noStoreJson({ error: "amountCents must be a non-zero integer" }, { status: 400 });
    }
    const description = asTrimmedString(body.description, "description", { min: 1, max: 500 });
    const occurredRaw = typeof body.occurredAt === "string" ? body.occurredAt.trim() : "";
    const occurredAt = occurredRaw ? new Date(occurredRaw) : new Date();

    const entry = await prisma.propertyLedgerEntry.create({
      data: {
        ownerId: ctx.ownerId,
        leaseId: lease.id,
        type,
        amountCents: type === "PAYMENT" ? -Math.abs(amountCents) : amountCents,
        description,
        occurredAt,
        createdByUserId: ctx.actorUserId,
      },
      select: {
        id: true,
        type: true,
        amountCents: true,
        description: true,
        occurredAt: true,
      },
    });

    const balanceCents = await getPropertyLeaseBalanceCents({
      ownerId: ctx.ownerId,
      leaseId: lease.id,
    });

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.ledger.created",
      targetType: "propertyLedgerEntry",
      targetId: entry.id,
      meta: { leaseId: lease.id, type: entry.type, amountCents: entry.amountCents },
    });

    return noStoreJson(
      {
        entry: { ...entry, occurredAt: entry.occurredAt.toISOString() },
        balanceCents,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
