import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { ownerBillingNotificationRelevant } from "@/lib/owner-billing-lifecycle-policy";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export async function flushOwnerBillingNotifications(subscriptionId?: string) {
  const events = await prisma.ownerBillingEvent.findMany({
    where: { ...(subscriptionId ? { subscriptionId } : {}), notify: true, sentAt: null, OR: [{ deliveryLeaseUntil: null }, { deliveryLeaseUntil: { lt: new Date() } }] },
    include: { subscription: { include: { owner: true, invoices: { where: { status: "open" } } } } },
    orderBy: { createdAt: "asc" }, take: 100,
  });
  for (const event of events) {
    const now = new Date();
    if (event.subscription.currentOwnerId !== event.subscription.ownerId || event.subscription.owner.closureRequestedAt ||
      !ownerBillingNotificationRelevant(event.kind, event.subscription.status, event.subscription, now)) {
      await prisma.ownerBillingEvent.updateMany({ where: { id: event.id, sentAt: null }, data: { notify: false } });
      continue;
    }
    const lease = new Date(now.getTime() + 180_000);
    const claim = await prisma.ownerBillingEvent.updateMany({ where: {
      id: event.id, sentAt: null, OR: [{ deliveryLeaseUntil: null }, { deliveryLeaseUntil: { lt: now } }],
    }, data: { deliveryLeaseUntil: lease } });
    if (!claim.count) continue;
    const sub = event.subscription;
    const owner = sub.owner;
    const format = (d: Date | null) => d ? new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short", timeZone: owner.timeZone }).format(d) : "—";
    const balance = sub.invoices.reduce((sum, i) => sum + i.amountRemaining, 0);
    const currency = sub.invoices[0]?.currency ?? "usd";
    const amount = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(balance / 100);
    const url = new URL("/settings?tab=billing", process.env.NEXT_PUBLIC_APP_URL || "https://nxrent.com").href;
    const text = `${event.detail}\n\nOutstanding balance: ${amount}\nAutomatic retry: ${format(sub.nextRetryAt)}\nSuspension: ${format(sub.suspendAt)}\nCancellation: ${format(sub.cancelAt)}\n\nManage billing securely: ${url}`;
    try {
      const result = await sendEmail({ to: owner.email, ownerId: owner.id, requireSmtp: true,
        subject: `NXRENT billing: ${event.kind.replaceAll("_", " ")}`,
        type: `owner_billing_${event.kind}`, text,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h1>NXRENT Workspace</h1><p>${escapeHtml(text).replaceAll("\n", "<br>")}</p><p><a href="${escapeHtml(url)}">Manage billing</a></p></div>`,
        headers: { "Message-ID": `<owner-billing-${event.id}@nxrent.com>` },
      });
      await prisma.ownerBillingEvent.updateMany({ where: { id: event.id, deliveryLeaseUntil: lease }, data: result.ok
        ? { sentAt: new Date(), deliveryError: null, deliveryLeaseUntil: null }
        : { deliveryError: result.error?.slice(0, 500), deliveryLeaseUntil: new Date(Date.now() + 15 * 60_000) } });
    } catch (error) {
      await prisma.ownerBillingEvent.updateMany({ where: { id: event.id, deliveryLeaseUntil: lease }, data: {
        deliveryError: String(error).slice(0, 500), deliveryLeaseUntil: new Date(Date.now() + 15 * 60_000),
      } });
    }
  }
}
