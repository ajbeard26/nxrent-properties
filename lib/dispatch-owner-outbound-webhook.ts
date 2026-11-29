import "server-only";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { canUseOutboundWebhooks } from "@/lib/plans";
import { normalizeOutboundWebhookUrl } from "@/lib/outbound-webhook-url";
import { requestPublicHttps } from "@/lib/safe-outbound-https";

type OutboundWebhookEvent = "invoice.paid" | "tenant.created" | "tenant.move_out";

/** Fire-and-forget POST to owner-configured Scale webhook with optional HMAC signature. */
export async function dispatchOwnerOutboundWebhook(
  ownerId: string,
  event: OutboundWebhookEvent,
  data: Record<string, unknown>,
): Promise<void> {
  try {
    const owner = await prisma.salonOwner.findUnique({
      where: { id: ownerId },
      select: {
        selectedPlan: true,
        outboundWebhookEnabled: true,
        outboundWebhookUrl: true,
        outboundWebhookSecret: true,
      },
    });
    if (!owner || !canUseOutboundWebhooks(owner.selectedPlan)) return;
    if (!owner.outboundWebhookEnabled) return;
    const url = normalizeOutboundWebhookUrl(owner.outboundWebhookUrl);
    if (!url) return;

    const payload = {
      event,
      createdAt: new Date().toISOString(),
      data,
    };
    const body = JSON.stringify(payload);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "User-Agent": "NXRENT-Webhook/1.0",
      "X-NXRENT-Event": event,
    };
    const secret = owner.outboundWebhookSecret?.trim();
    if (secret) {
      const sig = crypto.createHmac("sha256", secret).update(body).digest("hex");
      headers["X-NXRENT-Signature"] = `sha256=${sig}`;
    }

    await requestPublicHttps(url, {
      method: "POST",
      headers,
      body,
      timeoutMs: 10_000,
      maxResponseBytes: 64 * 1024,
    });
  } catch (err) {
    console.error("[outbound-webhook]", event, ownerId, err);
  }
}
