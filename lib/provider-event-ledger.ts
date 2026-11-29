import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { safeCronError } from "@/lib/cron-result";

const STALE_MS = 2 * 60 * 1000;

type ProviderEventClaim = { id: string | null; duplicate: boolean };

function prismaCode(error: unknown): string | null {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
}

/** Claim a provider event id. Missing table does not block the webhook. */
async function claimProviderEvent(input: {
  provider: "stripe" | "square";
  eventId: string;
  eventType: string;
}): Promise<ProviderEventClaim> {
  const eventId = input.eventId.trim().slice(0, 128);
  const eventType = input.eventType.trim().slice(0, 80) || "unknown";
  if (!eventId) return { id: null, duplicate: false };

  try {
    const row = await prisma.paymentProviderEvent.create({
      data: { provider: input.provider, eventId, eventType, status: "processing" },
      select: { id: true },
    });
    return { id: row.id, duplicate: false };
  } catch (error) {
    const code = prismaCode(error);
    if (code === "P2021" || code === "P2022") {
      console.error("[provider-event] ledger table is not ready");
      return { id: null, duplicate: false };
    }
    if (code !== "P2002") throw error;
  }

  const existing = await prisma.paymentProviderEvent.findUnique({
    where: { provider_eventId: { provider: input.provider, eventId } },
    select: { id: true, status: true, receivedAt: true },
  });
  if (!existing || existing.status === "processed") return { id: existing?.id ?? null, duplicate: true };

  const staleBefore = new Date(Date.now() - STALE_MS);
  const retryable =
    existing.status === "failed" || (existing.status === "processing" && existing.receivedAt < staleBefore);
  if (!retryable) return { id: existing.id, duplicate: true };

  const reclaimed = await prisma.paymentProviderEvent.updateMany({
    where: { id: existing.id, status: existing.status },
    data: { status: "processing", error: null, eventType },
  });
  return { id: existing.id, duplicate: reclaimed.count !== 1 };
}

async function completeProviderEvent(id: string | null) {
  if (!id) return;
  await prisma.paymentProviderEvent
    .update({
      where: { id },
      data: { status: "processed", processedAt: new Date(), error: null },
    })
    .catch((error) => console.error("[provider-event] complete failed", safeCronError(error)));
}

async function failProviderEvent(id: string | null, error: unknown) {
  if (!id) return;
  await prisma.paymentProviderEvent
    .update({
      where: { id },
      data: { status: "failed", error: safeCronError(error).slice(0, 500) },
    })
    .catch((writeError) => console.error("[provider-event] fail record failed", safeCronError(writeError)));
}

export async function withProviderEvent(
  provider: "stripe" | "square",
  eventId: string,
  eventType: string,
  work: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const claim = await claimProviderEvent({ provider, eventId, eventType });
  if (claim.duplicate) return NextResponse.json({ received: true, duplicate: true });
  try {
    const response = await work();
    if (response.status >= 500) {
      await failProviderEvent(claim.id, `HTTP ${response.status}`);
    } else {
      await completeProviderEvent(claim.id);
    }
    return response;
  } catch (error) {
    await failProviderEvent(claim.id, error);
    console.error(`[${provider}-webhook]`, safeCronError(error));
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
