import "server-only";
import { prisma } from "@/lib/prisma";
import { workOrderDisplayStatus } from "@/lib/work-order-status";

export async function appendWorkOrderSystemMessage(opts: {
  workOrderId: string;
  body: string;
}): Promise<void> {
  const body = opts.body.trim().slice(0, 10_000);
  if (!body) return;
  await prisma.workOrderMessage.create({
    data: {
      workOrderId: opts.workOrderId,
      authorUserId: null,
      authorRole: "OWNER",
      body,
      isSystem: true,
    },
  });
}

export async function appendWorkOrderStatusSystemMessage(opts: {
  workOrderId: string;
  fromStatus: string;
  toStatus: string;
}): Promise<void> {
  if (opts.fromStatus === opts.toStatus) return;
  await appendWorkOrderSystemMessage({
    workOrderId: opts.workOrderId,
    body: `Status changed from ${workOrderDisplayStatus(opts.fromStatus)} to ${workOrderDisplayStatus(opts.toStatus)}.`,
  });
}

export async function appendWorkOrderCreatedSystemMessage(opts: {
  workOrderId: string;
  title: string;
}): Promise<void> {
  await appendWorkOrderSystemMessage({
    workOrderId: opts.workOrderId,
    body: `Repair request received: ${opts.title.trim() || "Maintenance"}.`,
  });
}
