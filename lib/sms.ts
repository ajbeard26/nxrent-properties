import "server-only";
import { createHash, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import {
  PLAN_SMS_INCLUDED,
  SMS_TRIAL_INCLUDED,
  SMS_TRIAL_UPGRADE_REMAINING,
  normalizePlan,
  planAllowsSmsEvent,
} from "@/lib/plans";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import type { EventTypeKey } from "@/lib/notification-preference-events";
import { isOwnerWithinBillingTrial } from "@/lib/owner-subscription-next-charge";
import {
  getSmsProviderConfig,
  hasTelnyxCredentials,
  hasTwilioCredentials,
  isSmsConfigReady,
  isTelnyxReady,
  isTwilioReady,
  sanitizeMessagingProfileId,
  type SmsProviderConfig,
} from "@/lib/sms-config";
import { formatSmsProviderError } from "@/lib/sms-provider-errors";
import { SMS_STOP_FOOTER, SMS_VERIFY_FOOTER } from "@/lib/sms-consent-copy";
import { isSmsQuietHours } from "@/lib/zoned-time";
import {
  ownerHasAppliedCreditSmsAccess,
  ownerHasPaidSmsAccess,
} from "@/lib/sms-plan-access";

const STOP_FOOTER = SMS_STOP_FOOTER;

type TenantSmsConsent = {
  phone?: string | null;
  smsNotificationsEnabled?: boolean | null;
  smsConsentAt?: Date | null;
  phoneVerifiedAt?: Date | null;
};

export type SmsOwnerGate = {
  id: string;
  createdAt: Date;
  trialStartedAt?: Date | null;
  selectedPlan?: string | null;
  billingInterval?: string | null;
  stripeSubscriptionId?: string | null;
  stripeSubscriptionStatus?: string | null;
  referralCreditRedeemedMonths?: number | null;
  ownerSubscriptionNextChargeAt?: Date | null;
  workspaceStanding?: "ACTIVE" | "PAYMENT_REQUIRED" | "SUSPENDED" | null;
  timeZone?: string | null;
  isGuidedSandbox?: boolean | null;
  sandboxConvertedAt?: Date | null;
};

/** Prisma select for every caller that builds an SmsOwnerGate. */
export const SMS_OWNER_GATE_SELECT = {
  id: true,
  createdAt: true,
  trialStartedAt: true,
  selectedPlan: true,
  billingInterval: true,
  stripeSubscriptionId: true,
  stripeSubscriptionStatus: true,
  referralCreditRedeemedMonths: true,
  ownerSubscriptionNextChargeAt: true,
  workspaceStanding: true,
  timeZone: true,
  isGuidedSandbox: true,
  sandboxConvertedAt: true,
} as const;

type SmsQuotaMode = "trial" | "subscribed" | "disabled";

export type SmsQuotaSnapshot = {
  mode: SmsQuotaMode;
  included: number;
  used: number;
  remaining: number;
  canPurchasePacks: boolean;
  label: string;
  upgradeHint: string | null;
};

async function isSmsProviderConfigured(): Promise<boolean> {
  return isSmsConfigReady(await getSmsProviderConfig());
}

export function tenantSmsConsentOk(tenant: TenantSmsConsent): boolean {
  return Boolean(
    tenant.smsNotificationsEnabled &&
      tenant.smsConsentAt &&
      tenant.phone?.trim() &&
      tenant.phoneVerifiedAt,
  );
}

export function digitsPhone(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("+") && digits.length >= 11) return digits;
  const only = digits.replace(/\D/g, "");
  if (only.length === 10) return `+1${only}`;
  if (only.length === 11 && only.startsWith("1")) return `+${only}`;
  if (only.length >= 10) return `+${only}`;
  return null;
}

export function phoneLast10(raw: string | null | undefined): string | null {
  const e164 = digitsPhone(raw);
  if (!e164) return null;
  const only = e164.replace(/\D/g, "");
  return only.length >= 10 ? only.slice(-10) : null;
}

function utcYearMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function hashPhoneVerifyCode(tenantId: string, code: string): string {
  return createHash("sha256").update(`${tenantId}:${code.trim()}`).digest("hex");
}

export async function resolveSmsOwnerGate(ownerId: string): Promise<SmsOwnerGate | null> {
  return prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: SMS_OWNER_GATE_SELECT,
  });
}

const QUOTA_STATUSES = ["sent", "delivered", "inbound"] as const;

export function assertCanPurchaseSmsPack(owner: SmsOwnerGate): { ok: true } | { ok: false; error: string } {
  if (isOwnerWithinBillingTrial(owner.createdAt, new Date(), owner.trialStartedAt)) {
    return {
      ok: false,
      error: "SMS packs are available after you subscribe. The trial includes 25 messages for reminders and two-way texts.",
    };
  }
  if (!ownerHasPaidSmsAccess(owner)) {
    return { ok: false, error: "Subscribe to turn SMS back on before buying extra packs." };
  }
  return { ok: true };
}

async function hydrateSmsOwnerGate(owner: SmsOwnerGate): Promise<SmsOwnerGate> {
  // Dunning and other crons historically passed a partial owner. Without standing /
  // next-charge fields, paid annual and credit coverage looked like trial_ended.
  const missingPaidThroughFields =
    owner.workspaceStanding == null || owner.ownerSubscriptionNextChargeAt === undefined;
  const missingTrialAnchor = owner.trialStartedAt === undefined;
  if (!missingPaidThroughFields && !missingTrialAnchor) return owner;
  return (await resolveSmsOwnerGate(owner.id)) ?? owner;
}

export async function getSmsQuotaSnapshot(owner: SmsOwnerGate): Promise<SmsQuotaSnapshot> {
  const gate = await hydrateSmsOwnerGate(owner);
  const inTrial = isOwnerWithinBillingTrial(gate.createdAt, new Date(), gate.trialStartedAt);
  const paid = ownerHasPaidSmsAccess(gate);
  const credited = ownerHasAppliedCreditSmsAccess(gate);

  if (inTrial) {
    const used = await prisma.smsLog.count({
      where: { ownerId: gate.id, status: { in: [...QUOTA_STATUSES] } },
    });
    const remaining = Math.max(0, SMS_TRIAL_INCLUDED - used);
    const nearLimit = remaining <= SMS_TRIAL_UPGRADE_REMAINING;
    return {
      mode: "trial",
      included: SMS_TRIAL_INCLUDED,
      used,
      remaining,
      canPurchasePacks: false,
      label: `SMS Trial — ${remaining} of ${SMS_TRIAL_INCLUDED} messages remaining`,
      upgradeHint: nearLimit
        ? "Subscribe to keep SMS after trial and unlock monthly allotments plus extra packs."
        : null,
    };
  }

  if (!paid && !credited) {
    return {
      mode: "disabled",
      included: 0,
      used: 0,
      remaining: 0,
      canPurchasePacks: false,
      label: "SMS is paused — subscribe to turn it back on",
      upgradeHint: "Your trial SMS allotment ended. Upgrade to send rent reminders and renter texts again.",
    };
  }

  const included = PLAN_SMS_INCLUDED[normalizePlan(gate.selectedPlan)];
  const yearMonth = utcYearMonth();
  const row = await prisma.smsUsageMonth.findUnique({
    where: { ownerId_yearMonth: { ownerId: gate.id, yearMonth } },
    select: { sentCount: true },
  });
  const used = row?.sentCount ?? 0;
  const remaining = Math.max(0, included - used);
  return {
    mode: "subscribed",
    included,
    used,
    remaining,
    canPurchasePacks: paid,
    label: credited && !paid
      ? `SMS active with plan credit - ${remaining.toLocaleString()} of ${included.toLocaleString()} remaining this month`
      : `${remaining.toLocaleString()} of ${included.toLocaleString()} SMS remaining this month`,
    upgradeHint:
      remaining <= SMS_TRIAL_UPGRADE_REMAINING
        ? paid
          ? "Add an SMS pack when you need more volume."
          : "Set up automatic plan billing to unlock extra SMS packs."
        : null,
  };
}

async function canDeliverTenantSms(opts: {
  owner: SmsOwnerGate;
  eventType: EventTypeKey;
  tenant: TenantSmsConsent & { userId?: string | null };
}): Promise<{ ok: true; quota: SmsQuotaSnapshot } | { ok: false; reason: string }> {
  const quota = await getSmsQuotaSnapshot(opts.owner);
  if (quota.mode === "disabled") return { ok: false, reason: "trial_ended" };
  const inTrial = isOwnerWithinBillingTrial(
    opts.owner.createdAt,
    new Date(),
    opts.owner.trialStartedAt,
  );
  if (!inTrial && !planAllowsSmsEvent(opts.owner.selectedPlan, opts.eventType)) {
    return { ok: false, reason: "plan" };
  }
  if (!tenantSmsConsentOk(opts.tenant)) {
    return { ok: false, reason: "consent" };
  }
  if (!digitsPhone(opts.tenant.phone || "")) {
    return { ok: false, reason: "phone" };
  }
  if (opts.tenant.userId) {
    const prefOn = await isNotificationChannelEnabled(opts.tenant.userId, opts.eventType, "sms");
    if (!prefOn) return { ok: false, reason: "preference" };
  }
  if (!(await isSmsProviderConfigured())) {
    return { ok: false, reason: "not_configured" };
  }
  if (quota.remaining <= 0) return { ok: false, reason: "quota" };
  return { ok: true, quota };
}

async function recordSmsSend(opts: {
  ownerId: string;
  to: string;
  type: string;
  relatedInvoiceId?: string | null;
  incrementMonthly: boolean;
  body: string;
  providerMessageId?: string;
  providerStatus?: string;
  status?: string;
}): Promise<string> {
  const yearMonth = utcYearMonth();
  return prisma.$transaction(async (tx) => {
    const log = await tx.smsLog.create({
      data: {
        ownerId: opts.ownerId,
        to: opts.to,
        type: opts.type,
        status: opts.status || "sent",
        body: opts.body,
        providerMessageId: opts.providerMessageId ?? null,
        providerStatus: opts.providerStatus ?? null,
        relatedInvoiceId: opts.relatedInvoiceId ?? null,
      },
    });
    if (opts.incrementMonthly) {
      await tx.smsUsageMonth.upsert({
        where: { ownerId_yearMonth: { ownerId: opts.ownerId, yearMonth } },
        create: { ownerId: opts.ownerId, yearMonth, sentCount: 1 },
        update: { sentCount: { increment: 1 } },
      });
    }
    return log.id;
  });
}

type ProviderSmsResult =
  | { ok: true; messageId?: string; status?: string }
  | { ok: false; error: string };

type TelnyxMessagePayload = {
  data?: {
    id?: string;
    errors?: Array<{ title?: string; detail?: string; code?: string }>;
    to?: Array<{ phone_number?: string; status?: string }>;
  };
  errors?: Array<{ title?: string; detail?: string; code?: string }>;
};

function telnyxPayloadError(parsed: TelnyxMessagePayload): string {
  const first = parsed.data?.errors?.[0] || parsed.errors?.[0];
  const raw = [first?.code, first?.title, first?.detail].filter(Boolean).join(" ");
  return raw ? formatSmsProviderError(raw) : "";
}

function parseTelnyxMessage(raw: string): { id?: string; status?: string; error?: string } {
  try {
    const parsed = JSON.parse(raw) as TelnyxMessagePayload;
    const status = parsed.data?.to?.[0]?.status?.trim() || "";
    const failed = status === "sending_failed" || status === "delivery_failed";
    const err = telnyxPayloadError(parsed);
    if (failed) return { id: parsed.data?.id, status, error: err || `Telnyx status: ${status}` };
    if (err && !parsed.data?.id) return { error: err };
    return { id: parsed.data?.id, status: status || undefined };
  } catch {
    return {};
  }
}

async function telnyxMessageDetail(apiKey: string, messageId: string) {
  const res = await fetch(`https://api.telnyx.com/v2/messages/${encodeURIComponent(messageId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  const raw = await res.text().catch(() => "");
  if (!res.ok) return { error: formatSmsProviderError(raw, res.status) };
  return parseTelnyxMessage(raw);
}

export async function waitForTelnyxMessageStatus(
  apiKey: string,
  messageId: string,
): Promise<{ status: string; error?: string }> {
  let last = { status: "queued" };
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    const detail = await telnyxMessageDetail(apiKey, messageId);
    if (detail.error && !detail.status) return { status: last.status, error: detail.error };
    if (detail.status) last = { status: detail.status };
    if (detail.status === "sending_failed" || detail.status === "delivery_failed") {
      return { status: detail.status, error: detail.error || `Telnyx status: ${detail.status}` };
    }
    if (detail.status === "delivered" || detail.status === "sent") {
      return { status: detail.status };
    }
  }
  return last;
}

async function dispatchTelnyxSms(
  to: string,
  body: string,
  cfg: SmsProviderConfig,
): Promise<ProviderSmsResult> {
  const apiKey = cfg.telnyxApiKey.trim();
  const from = cfg.telnyxFromNumber.trim();
  const messagingProfileId = sanitizeMessagingProfileId(cfg.telnyxMessagingProfileId);
  const payload: Record<string, string> = { from, to, text: body, type: "SMS" };
  if (messagingProfileId) payload.messaging_profile_id = messagingProfileId;
  const res = await fetch("https://api.telnyx.com/v2/messages", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const raw = await res.text().catch(() => "");
  if (!res.ok) {
    return { ok: false, error: formatSmsProviderError(raw, res.status) };
  }
  const parsed = parseTelnyxMessage(raw);
  if (parsed.error) return { ok: false, error: parsed.error };
  return { ok: true, messageId: parsed.id, status: parsed.status };
}

async function dispatchTwilioSms(
  to: string,
  body: string,
  cfg: SmsProviderConfig,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sid = cfg.twilioAccountSid.trim();
  const token = cfg.twilioAuthToken.trim();
  const from = cfg.twilioFromNumber.trim();
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return { ok: false, error: formatSmsProviderError(errText, res.status) };
  }
  return { ok: true };
}

/** Lowest-level send. Prefers Telnyx when configured. */
export async function dispatchProviderSms(
  to: string,
  body: string,
  cfgOverride?: SmsProviderConfig,
  opts?: { allowDisabled?: boolean },
): Promise<ProviderSmsResult> {
  const cfg = cfgOverride ?? (await getSmsProviderConfig());
  const telnyxOk = opts?.allowDisabled ? hasTelnyxCredentials(cfg) : isTelnyxReady(cfg);
  const twilioOk = opts?.allowDisabled ? hasTwilioCredentials(cfg) : isTwilioReady(cfg);
  if (telnyxOk) return dispatchTelnyxSms(to, body, cfg);
  if (twilioOk) return dispatchTwilioSms(to, body, cfg);
  if (hasTelnyxCredentials(cfg) || hasTwilioCredentials(cfg)) {
    return { ok: false, error: "SMS is saved but disabled. Turn Enabled on and save to send live texts." };
  }
  return { ok: false, error: "Add a Telnyx API key and from number, then save." };
}

export type OwnerSmsAlertRecipient = {
  id: string;
  ownerSmsPhone?: string | null;
  ownerSmsAlertsEnabled?: boolean | null;
  ownerSmsPaymentReceivedEnabled?: boolean | null;
  ownerSmsBillingEnabled?: boolean | null;
  ownerSmsConsentAt?: Date | null;
  timeZone?: string | null;
};

/** Transactional owner alerts use the platform sender and do not consume renter-plan SMS quota. */
export async function sendOwnerAlertSms(opts: {
  owner: OwnerSmsAlertRecipient;
  category: "payment" | "billing" | "digest";
  type: string;
  body: string;
  relatedInvoiceId?: string | null;
  respectQuietHours?: boolean;
}): Promise<{ ok: boolean; skipped?: string; error?: string }> {
  const enabledForCategory =
    opts.category === "payment"
      ? opts.owner.ownerSmsPaymentReceivedEnabled !== false
      : opts.category === "billing"
        ? opts.owner.ownerSmsBillingEnabled !== false
        : true;
  if (!opts.owner.ownerSmsAlertsEnabled || !opts.owner.ownerSmsConsentAt || !enabledForCategory) {
    return { ok: false, skipped: "preference" };
  }
  const to = digitsPhone(opts.owner.ownerSmsPhone);
  if (!to) return { ok: false, skipped: "phone" };
  if (!(await isSmsProviderConfigured())) return { ok: false, skipped: "not_configured" };

  if (
    opts.respectQuietHours &&
    isSmsQuietHours(new Date(), opts.owner.timeZone)
  ) {
    const existing = await prisma.smsLog.findFirst({
      where: {
        ownerId: opts.owner.id,
        type: opts.type,
        to,
        status: "deferred",
        ...(opts.relatedInvoiceId ? { relatedInvoiceId: opts.relatedInvoiceId } : {}),
      },
      select: { id: true },
    });
    if (!existing) {
      await prisma.smsLog.create({
        data: {
          ownerId: opts.owner.id,
          to,
          type: opts.type,
          status: "deferred",
          body: opts.body.trim().slice(0, 1600),
          relatedInvoiceId: opts.relatedInvoiceId ?? null,
          error: "quiet_hours",
        },
      });
    }
    return { ok: false, skipped: "quiet_hours" };
  }

  if (opts.relatedInvoiceId) {
    const duplicate = await prisma.smsLog.findFirst({
      where: {
        ownerId: opts.owner.id,
        type: opts.type,
        relatedInvoiceId: opts.relatedInvoiceId,
        status: { in: ["sent", "delivered"] },
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (duplicate) return { ok: false, skipped: "duplicate" };
  }

  const text = `${opts.body.trim()}\n\n${STOP_FOOTER}`.slice(0, 1600);
  try {
    const sent = await dispatchProviderSms(to, text);
    await prisma.smsLog.create({
      data: {
        ownerId: opts.owner.id,
        to,
        type: opts.type,
        status: sent.ok ? "sent" : "failed",
        body: text,
        providerMessageId: sent.ok ? sent.messageId ?? null : null,
        providerStatus: sent.ok ? sent.status ?? null : null,
        error: sent.ok ? null : sent.error,
        relatedInvoiceId: opts.relatedInvoiceId ?? null,
      },
    });
    return sent.ok ? { ok: true } : { ok: false, error: "SMS provider rejected the message." };
  } catch (error) {
    const message = error instanceof Error ? error.message : "SMS send failed.";
    await prisma.smsLog.create({
      data: {
        ownerId: opts.owner.id,
        to,
        type: opts.type,
        status: "failed",
        body: text,
        error: message.slice(0, 400),
        relatedInvoiceId: opts.relatedInvoiceId ?? null,
      },
    }).catch(() => {});
    return { ok: false, error: message };
  }
}

export async function sendTenantSms(opts: {
  owner: SmsOwnerGate;
  eventType: EventTypeKey;
  type: string;
  tenant: TenantSmsConsent & { userId?: string | null };
  body: string;
  relatedInvoiceId?: string | null;
  respectQuietHours?: boolean;
}): Promise<{ ok: boolean; skipped?: string; error?: string; smsLogId?: string; preview?: boolean }> {
  const guidedSandbox =
    Boolean(opts.owner.isGuidedSandbox) && !opts.owner.sandboxConvertedAt;

  if (guidedSandbox) {
    const toPreview = digitsPhone(opts.tenant.phone || "") || "5550000000";
    const text = `${opts.body.trim()}\n\n${STOP_FOOTER}`.slice(0, 1600);
    const preview = await prisma.smsLog.create({
      data: {
        ownerId: opts.owner.id,
        to: toPreview,
        type: opts.type,
        status: "preview",
        body: `[SANDBOX PREVIEW — not sent]\n${text}`,
        relatedInvoiceId: opts.relatedInvoiceId ?? null,
        error: "guided_sandbox_preview",
      },
    });
    return { ok: true, preview: true, smsLogId: preview.id };
  }

  const gate = await canDeliverTenantSms(opts);
  if (!gate.ok) return { ok: false, skipped: gate.reason };

  const to = digitsPhone(opts.tenant.phone || "");
  if (!to) return { ok: false, skipped: "phone" };

  if (opts.respectQuietHours && isSmsQuietHours(new Date(), opts.owner.timeZone)) {
    const existing = await prisma.smsLog.findFirst({
      where: {
        ownerId: opts.owner.id,
        type: opts.type,
        relatedInvoiceId: opts.relatedInvoiceId ?? null,
        status: "deferred",
      },
      select: { id: true },
    });
    if (!existing) {
      await prisma.smsLog.create({
        data: {
          ownerId: opts.owner.id,
          to,
          type: opts.type,
          status: "deferred",
          body: opts.body.trim().slice(0, 1600),
          relatedInvoiceId: opts.relatedInvoiceId ?? null,
          error: gate.quota.mode === "subscribed" ? "quiet_hours:quota" : "quiet_hours",
        },
      });
    }
    return { ok: false, skipped: "quiet_hours" };
  }

  const text = `${opts.body.trim()}\n\n${STOP_FOOTER}`.slice(0, 1600);
  try {
    const sent = await dispatchProviderSms(to, text);
    if (!sent.ok) {
      const failed = await prisma.smsLog.create({
        data: {
          ownerId: opts.owner.id,
          to,
          type: opts.type,
          status: "failed",
          body: text,
          error: sent.error,
          relatedInvoiceId: opts.relatedInvoiceId ?? null,
        },
      });
      return { ok: false, error: "SMS provider rejected the message.", smsLogId: failed.id };
    }
    const smsLogId = await recordSmsSend({
      ownerId: opts.owner.id,
      to,
      type: opts.type,
      relatedInvoiceId: opts.relatedInvoiceId,
      incrementMonthly: gate.quota.mode === "subscribed",
      body: text,
      providerMessageId: sent.messageId,
      providerStatus: sent.status,
      status: sent.status === "queued" ? "queued" : "sent",
    });
    return { ok: true, smsLogId };
  } catch (e) {
    const message = e instanceof Error ? e.message : "SMS send failed.";
    const failed = await prisma.smsLog
      .create({
        data: {
          ownerId: opts.owner.id,
          to,
          type: opts.type,
          status: "failed",
          body: text,
          error: message.slice(0, 400),
          relatedInvoiceId: opts.relatedInvoiceId ?? null,
        },
      })
      .catch(() => null);
    return { ok: false, error: message, smsLogId: failed?.id };
  }
}

/** Verification texts count against the trial/monthly quota. */
export async function sendPhoneVerifySms(opts: {
  owner: SmsOwnerGate;
  tenantId: string;
  phone: string;
}): Promise<{ ok: boolean; skipped?: string; error?: string }> {
  const quota = await getSmsQuotaSnapshot(opts.owner);
  if (quota.mode === "disabled") return { ok: false, skipped: "trial_ended" };
  if (quota.remaining <= 0) return { ok: false, skipped: "quota" };
  if (!(await isSmsProviderConfigured())) return { ok: false, skipped: "not_configured" };

  const existing = await prisma.tenant.findUnique({
    where: { id: opts.tenantId },
    select: { phoneVerifySentAt: true },
  });
  if (existing?.phoneVerifySentAt && Date.now() - existing.phoneVerifySentAt.getTime() < 45_000) {
    return { ok: false, skipped: "cooldown" };
  }

  const to = digitsPhone(opts.phone);
  if (!to) return { ok: false, skipped: "phone" };

  const code = String(100000 + Math.floor(Math.random() * 900000));
  const text = `NXRENT: your verification code is ${code}. It expires in 10 minutes. ${SMS_VERIFY_FOOTER}`;
  const logBody = "NXRENT verification code sent. Code redacted.";
  try {
    const sent = await dispatchProviderSms(to, text);
    if (!sent.ok) {
      await prisma.smsLog.create({
        data: {
          ownerId: opts.owner.id,
          to,
          type: "sms_phone_verify",
          status: "failed",
          body: logBody,
          error: sent.error,
        },
      });
      return { ok: false, error: "Could not send the verification text." };
    }
    await prisma.tenant.update({
      where: { id: opts.tenantId },
      data: {
        phoneVerifyCodeHash: hashPhoneVerifyCode(opts.tenantId, code),
        phoneVerifyExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
        phoneVerifySentAt: new Date(),
        phoneVerifiedAt: null,
      },
    });
    await recordSmsSend({
      ownerId: opts.owner.id,
      to,
      type: "sms_phone_verify",
      incrementMonthly: quota.mode === "subscribed",
      body: logBody,
      providerMessageId: sent.messageId,
      providerStatus: sent.status,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not send the verification text." };
  }
}

export async function confirmPhoneVerify(opts: {
  tenantId: string;
  code: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const code = opts.code.trim();
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: "Enter the 6-digit code from the text." };
  }
  const tenant = await prisma.tenant.findUnique({
    where: { id: opts.tenantId },
    select: {
      phoneVerifyCodeHash: true,
      phoneVerifyExpiresAt: true,
    },
  });
  if (!tenant?.phoneVerifyCodeHash || !tenant.phoneVerifyExpiresAt) {
    return { ok: false, error: "Send a new verification code first." };
  }
  if (tenant.phoneVerifyExpiresAt.getTime() < Date.now()) {
    return { ok: false, error: "That code expired. Send a new one." };
  }
  const expected = tenant.phoneVerifyCodeHash;
  const received = hashPhoneVerifyCode(opts.tenantId, code);
  if (expected.length !== received.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(received))) {
    return { ok: false, error: "That code does not match. Try again." };
  }
  await prisma.tenant.update({
    where: { id: opts.tenantId },
    data: {
      phoneVerifiedAt: new Date(),
      phoneVerifyCodeHash: null,
      phoneVerifyExpiresAt: null,
      phoneVerifySentAt: null,
    },
  });
  return { ok: true };
}

export async function fanoutOwnerMessageSms(opts: {
  owner: SmsOwnerGate;
  tenant: TenantSmsConsent & { userId?: string | null };
  salonName: string;
  body: string;
}): Promise<{ ok: boolean; skipped?: string; error?: string; smsLogId?: string }> {
  const preview = opts.body.trim().slice(0, 280);
  if (!preview) return { ok: false, skipped: "empty" };
  return sendTenantSms({
    owner: opts.owner,
    eventType: "tenant.message.new",
    type: "sms_owner_message",
    tenant: opts.tenant,
    body: `${opts.salonName}: ${preview}`,
  });
}
