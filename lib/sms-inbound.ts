import "server-only";
import { createHmac, createPublicKey, timingSafeEqual, verify } from "crypto";
import { prisma, prismaMessageThreadState } from "@/lib/prisma";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { digitsPhone, dispatchProviderSms, phoneLast10 } from "@/lib/sms";
import { getSmsProviderConfig, sanitizeTelnyxPublicKey } from "@/lib/sms-config";
import { SMS_HELP_REPLY, SMS_START_REPLY, SMS_STOP_REPLY } from "@/lib/sms-consent-copy";
import { getConfiguredAppBaseUrl } from "@/lib/workspace-domain";

function escapeXml(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function twimlMessage(text: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(text)}</Message></Response>`;
}

export function twimlEmpty(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
}

function inboundSmsKeyword(body: string): "stop" | "start" | "help" | null {
  const token = body.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  if (["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"].includes(token)) return "stop";
  if (["START", "UNSTOP", "YES"].includes(token)) return "start";
  if (["HELP", "INFO"].includes(token)) return "help";
  return null;
}

export function inboundWebhookUrl(): string {
  return `${getConfiguredAppBaseUrl().replace(/\/$/, "")}/api/sms/inbound`;
}

export async function verifyTelnyxSignature(opts: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
}): Promise<boolean> {
  const cfg = await getSmsProviderConfig();
  const publicKeyRaw = sanitizeTelnyxPublicKey(cfg.telnyxPublicKey);
  const signature = opts.signature?.trim() || "";
  const timestamp = opts.timestamp?.trim() || "";
  if (!publicKeyRaw || !signature || !timestamp) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 5 * 60) return false;
  try {
    const key = publicKeyRaw.includes("BEGIN PUBLIC KEY")
      ? createPublicKey(publicKeyRaw)
      : createPublicKey({
          key: Buffer.concat([
            Buffer.from("302a300506032b6570032100", "hex"),
            Buffer.from(publicKeyRaw, "base64"),
          ]),
          format: "der",
          type: "spki",
        });
    return verify(null, Buffer.from(`${timestamp}|${opts.rawBody}`), key, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

export function parseTelnyxInbound(
  rawBody: string,
): { from: string; to: string; body: string } | { ignore: true } | null {
  try {
    const parsed = JSON.parse(rawBody) as {
      data?: {
        event_type?: string;
        payload?: {
          direction?: string;
          text?: string;
          from?: { phone_number?: string } | string;
          to?: Array<{ phone_number?: string } | string> | { phone_number?: string } | string;
        };
      };
    };
    const eventType = parsed.data?.event_type || "";
    if (eventType && eventType !== "message.received") return { ignore: true };
    const payload = parsed.data?.payload;
    if (!payload) return null;
    if (payload.direction && payload.direction !== "inbound") return { ignore: true };
    const from =
      typeof payload.from === "string" ? payload.from : payload.from?.phone_number || "";
    let to = "";
    if (typeof payload.to === "string") to = payload.to;
    else if (Array.isArray(payload.to)) {
      const first = payload.to[0];
      to = typeof first === "string" ? first : first?.phone_number || "";
    } else if (payload.to && typeof payload.to === "object") {
      to = payload.to.phone_number || "";
    }
    return { from, to, body: payload.text || "" };
  } catch {
    return null;
  }
}

/** Apply Telnyx message lifecycle webhooks to the matching outbound log row. */
export async function processTelnyxDeliveryUpdate(rawBody: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(rawBody) as {
      data?: {
        event_type?: string;
        payload?: {
          id?: string;
          to?: Array<{ status?: string }>;
          errors?: Array<{ title?: string; detail?: string; code?: string }>;
        };
      };
    };
    const eventType = parsed.data?.event_type ?? "";
    if (!["message.sent", "message.finalized"].includes(eventType)) return false;
    const messageId = parsed.data?.payload?.id?.trim();
    if (!messageId) return true;
    const providerStatus = parsed.data?.payload?.to?.[0]?.status?.trim() || eventType.replace("message.", "");
    const failed = providerStatus.includes("failed");
    const error = parsed.data?.payload?.errors?.[0];
    await prisma.smsLog.updateMany({
      where: { providerMessageId: messageId },
      data: {
        providerStatus,
        status: failed ? "failed" : providerStatus === "delivered" ? "delivered" : "sent",
        error: failed ? [error?.code, error?.title, error?.detail].filter(Boolean).join(" ").slice(0, 1000) || "Delivery failed" : null,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function verifyTwilioSignature(opts: {
  signature: string | null;
  params: Record<string, string>;
  url?: string;
}): Promise<boolean> {
  const cfg = await getSmsProviderConfig();
  const token = cfg.twilioAuthToken.trim();
  const signature = opts.signature?.trim() || "";
  if (!token || !signature) return false;
  const url = opts.url || inboundWebhookUrl();
  const data = Object.keys(opts.params)
    .sort()
    .reduce((acc, key) => acc + key + opts.params[key], url);
  const expected = createHmac("sha1", token).update(Buffer.from(data, "utf8")).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

type MatchedTenant = {
  id: string;
  name: string;
  userId: string | null;
  ownerId: string;
  ownerUserId: string | null;
  ownerName: string | null;
};

async function matchTenantsByPhone(from: string): Promise<MatchedTenant[]> {
  const last10 = phoneLast10(from);
  if (!last10) return [];
  const rows = await prisma.tenant.findMany({
    where: { phone: { contains: last10 } },
    select: {
      id: true,
      name: true,
      phone: true,
      userId: true,
      location: {
        select: {
          ownerId: true,
          owner: { select: { userId: true, name: true } },
        },
      },
    },
    take: 25,
  });
  return rows
    .filter((row) => phoneLast10(row.phone) === last10)
    .map((row) => ({
      id: row.id,
      name: row.name,
      userId: row.userId,
      ownerId: row.location.ownerId,
      ownerUserId: row.location.owner.userId,
      ownerName: row.location.owner.name,
    }));
}

async function matchOwnersByPhone(from: string): Promise<{ id: string }[]> {
  const last10 = phoneLast10(from);
  if (!last10) return [];
  const rows = await prisma.salonOwner.findMany({
    where: { ownerSmsPhone: { contains: last10 } },
    select: { id: true, ownerSmsPhone: true },
    take: 10,
  });
  return rows.filter((row) => phoneLast10(row.ownerSmsPhone) === last10).map((row) => ({ id: row.id }));
}

async function pickReplyTenant(from: string, matches: MatchedTenant[]): Promise<MatchedTenant | null> {
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  const to = digitsPhone(from) || from;
  const recent = await prisma.smsLog.findFirst({
    where: {
      to: { contains: phoneLast10(from) || to },
      ownerId: { in: matches.map((m) => m.ownerId) },
      status: { in: ["sent", "delivered", "queued", "inbound"] },
    },
    orderBy: { createdAt: "desc" },
    select: { ownerId: true },
  });
  // Do not invent a salon from phone alone when multiple renters share a number.
  if (!recent?.ownerId) return null;
  return matches.find((m) => m.ownerId === recent.ownerId) ?? null;
}

async function recordInbound(
  ownerId: string | null,
  from: string,
  type: string,
  body?: string,
): Promise<string> {
  const log = await prisma.smsLog.create({
    data: {
      ownerId,
      to: digitsPhone(from) || from,
      type,
      status: "inbound",
      body: body?.slice(0, 20_000) || null,
    },
  });
  return log.id;
}

/** Destination must match the platform Telnyx From number (shared sender). */
async function inboundDestinationAllowed(to: string | undefined): Promise<boolean> {
  const dest = phoneLast10(to || "");
  if (!dest) return true; // Twilio / legacy payloads without To still process
  const cfg = await getSmsProviderConfig();
  const from10 = phoneLast10(cfg.telnyxFromNumber);
  if (!from10) return true;
  return dest === from10;
}

async function matchWaitlistByPhone(from: string) {
  const last10 = phoneLast10(from);
  if (!last10) return [] as { id: string; ownerId: string }[];
  const rows = await prisma.waitlistEntry.findMany({
    where: {
      phone: { contains: last10 },
      status: { in: ["WAITING", "CONTACTED"] },
      followUpSequencePausedAt: null,
    },
    select: { id: true, ownerId: true, phone: true },
    take: 20,
  });
  return rows
    .filter((row) => phoneLast10(row.phone) === last10)
    .map((row) => ({ id: row.id, ownerId: row.ownerId }));
}

async function pauseWaitlistFollowUpsForPhone(from: string, clearConsent: boolean) {
  const matches = await matchWaitlistByPhone(from);
  if (!matches.length) {
    // Also pause already-matched rows even if sequence paused filter — re-query without pause gate for STOP.
    if (!clearConsent) return;
    const last10 = phoneLast10(from);
    if (!last10) return;
    const rows = await prisma.waitlistEntry.findMany({
      where: { phone: { contains: last10 }, status: { in: ["WAITING", "CONTACTED"] } },
      select: { id: true, phone: true },
      take: 20,
    });
    const ids = rows.filter((r) => phoneLast10(r.phone) === last10).map((r) => r.id);
    if (!ids.length) return;
    await prisma.waitlistEntry.updateMany({
      where: { id: { in: ids } },
      data: {
        followUpSequencePausedAt: new Date(),
        followUpSequenceNextAt: null,
        smsNotificationsEnabled: false,
        smsConsentAt: null,
      },
    });
    return;
  }
  await prisma.waitlistEntry.updateMany({
    where: { id: { in: matches.map((m) => m.id) } },
    data: {
      followUpSequencePausedAt: new Date(),
      followUpSequenceNextAt: null,
      ...(clearConsent
        ? { smsNotificationsEnabled: false, smsConsentAt: null }
        : {}),
    },
  });
}

export async function processInboundSms(opts: {
  from: string;
  body: string;
  to?: string;
}): Promise<{ reply: string | null }> {
  const from = opts.from.trim();
  const body = opts.body.trim();
  if (!(await inboundDestinationAllowed(opts.to))) {
    await recordInbound(null, from, "sms_unresolved_destination", body);
    return { reply: null };
  }
  const keyword = inboundSmsKeyword(body);
  const matches = await matchTenantsByPhone(from);
  const ownerMatches = await matchOwnersByPhone(from);

  if (keyword === "stop") {
    if (matches.length) {
      await prisma.tenant.updateMany({
        where: { id: { in: matches.map((m) => m.id) } },
        data: { smsNotificationsEnabled: false, smsConsentAt: null },
      });
      await Promise.all(matches.map((m) => recordInbound(m.ownerId, from, "sms_opt_out", body)));
    }
    if (ownerMatches.length) {
      await prisma.salonOwner.updateMany({
        where: { id: { in: ownerMatches.map((owner) => owner.id) } },
        data: { ownerSmsAlertsEnabled: false, ownerSmsConsentAt: null },
      });
      await Promise.all(ownerMatches.map((owner) => recordInbound(owner.id, from, "sms_owner_opt_out", body)));
    }
    await pauseWaitlistFollowUpsForPhone(from, true);
    return { reply: SMS_STOP_REPLY };
  }

  if (keyword === "start") {
    if (matches.length) {
      await prisma.tenant.updateMany({
        where: { id: { in: matches.map((m) => m.id) } },
        data: {
          smsNotificationsEnabled: true,
          smsConsentAt: new Date(),
          phoneVerifiedAt: new Date(),
          phoneVerifyCodeHash: null,
          phoneVerifyExpiresAt: null,
          phoneVerifySentAt: null,
        },
      });
      await Promise.all(matches.map((m) => recordInbound(m.ownerId, from, "sms_opt_in", body)));
    }
    if (ownerMatches.length) {
      await prisma.salonOwner.updateMany({
        where: { id: { in: ownerMatches.map((owner) => owner.id) } },
        data: { ownerSmsAlertsEnabled: true, ownerSmsConsentAt: new Date() },
      });
      await Promise.all(ownerMatches.map((owner) => recordInbound(owner.id, from, "sms_owner_opt_in", body)));
    }
    return { reply: SMS_START_REPLY };
  }

  if (keyword === "help") {
    if (matches[0]) await recordInbound(matches[0].ownerId, from, "sms_help", body);
    if (ownerMatches[0]) await recordInbound(ownerMatches[0].id, from, "sms_owner_help", body);
    return { reply: SMS_HELP_REPLY };
  }

  // Any other inbound from a prospect pauses the vacancy follow-up sequence.
  await pauseWaitlistFollowUpsForPhone(from, false);

  const tenant = await pickReplyTenant(from, matches);
  if (!tenant || !body) {
    if (ownerMatches[0] && body) {
      await recordInbound(ownerMatches[0].id, from, "sms_owner_reply", body);
    } else if (body) {
      // Restricted queue: do not invent a tenant from phone alone when resolution fails.
      await recordInbound(
        null,
        from,
        matches.length > 1 ? "sms_unresolved_ambiguous" : "sms_unresolved",
        body,
      );
    }
    return { reply: null };
  }

  const smsLogId = await recordInbound(tenant.ownerId, from, "sms_renter_reply", body);
  await prisma.message.create({
    data: {
      ownerId: tenant.ownerId,
      tenantId: tenant.id,
      senderRole: "TENANT",
      senderUserId: tenant.userId,
      body: body.slice(0, 20_000),
      channel: "SMS",
      smsLogId,
    },
  });
  await prismaMessageThreadState.upsert({
    where: { ownerId_tenantId: { ownerId: tenant.ownerId, tenantId: tenant.id } },
    update: { ownerArchivedAt: null, tenantArchivedAt: null },
    create: {
      ownerId: tenant.ownerId,
      tenantId: tenant.id,
      ownerArchivedAt: null,
      tenantArchivedAt: null,
    },
  });
  if (tenant.ownerUserId) {
    void createInAppNotificationAndPush(tenant.ownerUserId, {
      title: "New text message",
      body: `From renter: ${tenant.name}`,
      href: "/messages",
      kind: "owner_message",
      eventType: "message.new",
    });
  }
  return { reply: null };
}

export async function sendInboundKeywordReply(to: string, body: string): Promise<void> {
  const e164 = digitsPhone(to);
  if (!e164) return;
  await dispatchProviderSms(e164, body, undefined, { allowDisabled: true }).catch(() => {});
}
