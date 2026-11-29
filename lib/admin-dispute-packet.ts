import { prisma, prismaAdminOwnerDispute } from "@/lib/prisma";
import { formatOwnerPlanLabel } from "@/lib/admin-format";
import { OWNER_BILLING_TRIAL_DAYS, PLAN_PRICES } from "@/lib/referral-constants";
import { ownerBillingTrialEndsAt } from "@/lib/owner-subscription-next-charge";
import { getPlanLimits } from "@/lib/plans";
import {
  SAAS_BILLING_CANCEL_REFUND_BULLETS,
  SAAS_BILLING_TERMS_VERSION,
} from "@/lib/saas-billing-terms";

const PAYMENT_LIMIT = 24;
const TICKET_LIMIT = 12;
const EMAIL_LIMIT = 20;
const SMS_LIMIT = 12;
const AUDIT_LIMIT = 24;
const AI_LIMIT = 6;

export type DisputePacketCase = {
  disputeId: string;
  amount: string;
  reason: string;
  networkCode: string;
  evidenceDue: string;
  paidOn: string;
  cardLast4: string;
};

export type DisputePacket = {
  generatedAt: string;
  owner: {
    id: string;
    salonName: string;
    contactName: string;
    email: string;
    joinedAt: string;
    signupMethod: string;
    signupStatus: string;
    phone: string | null;
    teamSize: string | null;
    currentSoftware: string | null;
    country: string;
    timeZone: string;
    onboarding: string;
    login: string;
    paymentTermsAcceptedAt: string | null;
    saasBillingTermsAcceptedAt: string | null;
    saasBillingTermsVersion: string | null;
  };
  /** Click-to-agree evidence for NXRENT SaaS cancel/refund terms (Stripe plan charges). */
  billingTermsAcceptance: {
    currentVersion: string;
    acceptedAt: string | null;
    acceptedVersion: string | null;
    status: "accepted" | "missing" | "outdated";
    disclosureBullets: string[];
    audit: Array<{ createdAt: string; source: string; ip: string | null; userAgent: string | null }>;
  };
  subscription: {
    planLabel: string;
    listPrice: string;
    interval: string;
    standing: string;
    standingNote: string | null;
    trialEndsAt: string;
    stripeStatus: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    periodEnd: string | null;
    nextChargeAt: string | null;
    foundingDiscount: string;
  };
  service: {
    summary: string;
    locationCount: number;
    suiteCount: number;
    renterCount: number;
    openInvoiceCount: number;
    openInvoiceTotal: number;
    locations: Array<{ name: string; place: string; suites: number; renters: number; createdAt: string }>;
    lastSeenAt: string | null;
    lastSeenIp: string | null;
    lastSecurityLoginIp: string | null;
    lastSeenUserAgent: string | null;
  };
  payments: Array<{
    paidAt: string;
    amountCents: number;
    plan: string;
    source: string;
    billingReason: string | null;
    stripeInvoiceId: string | null;
    refundedCents: number;
  }>;
  tickets: Array<{
    id: string;
    number: string | null;
    createdAt: string;
    status: string;
    subject: string;
    body: string;
    replies: Array<{ createdAt: string; role: string; body: string; internal: boolean }>;
  }>;
  emails: Array<{ createdAt: string; type: string; subject: string; status: string; to: string }>;
  sms: Array<{ createdAt: string; type: string; status: string; body: string }>;
  activity: Array<{ createdAt: string; action: string; target: string; detail: string }>;
  aiChats: Array<{
    createdAt: string;
    status: string;
    visitorIp: string | null;
    summary: string;
  }>;
};

function clip(value: string | null | undefined, max = 360): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}...`;
}

export type SavedOwnerDispute = {
  id: string;
  ownerId: string;
  salonName: string;
  email: string;
  disputeId: string;
  amount: string;
  reason: string;
  networkCode: string;
  evidenceDue: string;
  paidOn: string;
  cardLast4: string;
  closedAt: string | null;
  updatedAt: string;
};

export function normalizeDisputeCase(input: Partial<DisputePacketCase> | null | undefined): DisputePacketCase {
  const pick = (value: unknown, max: number) =>
    String(value ?? "")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, max);
  return {
    disputeId: pick(input?.disputeId, 80),
    amount: pick(input?.amount, 24),
    reason: pick(input?.reason, 80),
    networkCode: pick(input?.networkCode, 12),
    evidenceDue: pick(input?.evidenceDue, 40),
    paidOn: pick(input?.paidOn, 40),
    cardLast4: pick(input?.cardLast4, 4).replace(/\D/g, "").slice(0, 4),
  };
}

function asSaved(row: Record<string, unknown>): SavedOwnerDispute {
  const owner = (row.owner ?? {}) as { salonName?: string | null; name?: string | null; email?: string };
  return {
    id: String(row.id ?? ""),
    ownerId: String(row.ownerId ?? ""),
    salonName: owner.salonName?.trim() || owner.name?.trim() || "Workspace",
    email: owner.email || "",
    disputeId: String(row.disputeId ?? ""),
    amount: String(row.amount ?? ""),
    reason: String(row.reason ?? ""),
    networkCode: String(row.networkCode ?? ""),
    evidenceDue: String(row.evidenceDue ?? ""),
    paidOn: String(row.paidOn ?? ""),
    cardLast4: String(row.cardLast4 ?? ""),
    closedAt:
      row.closedAt instanceof Date
        ? row.closedAt.toISOString()
        : row.closedAt
          ? String(row.closedAt)
          : null,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt ?? ""),
  };
}

export async function listSavedOwnerDisputes(
  ownerId?: string,
  opts?: { includeClosed?: boolean },
): Promise<SavedOwnerDispute[]> {
  try {
    const includeClosed = opts?.includeClosed !== false;
    const rows = await prismaAdminOwnerDispute.findMany({
      where: {
        ...(ownerId ? { ownerId } : {}),
        ...(includeClosed ? {} : { closedAt: null }),
      },
      orderBy: [{ closedAt: "asc" }, { updatedAt: "desc" }],
      take: ownerId ? 40 : 40,
      include: { owner: { select: { salonName: true, name: true, email: true } } },
    });
    return rows.map((row) => asSaved(row as unknown as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function setOwnerDisputeClosed(input: {
  id: string;
  closed: boolean;
}): Promise<SavedOwnerDispute> {
  const row = await prismaAdminOwnerDispute.update({
    where: { id: input.id },
    data: { closedAt: input.closed ? new Date() : null },
    include: { owner: { select: { salonName: true, name: true, email: true } } },
  });
  return asSaved(row as unknown as Record<string, unknown>);
}

export async function deleteOwnerDispute(id: string): Promise<void> {
  await prismaAdminOwnerDispute.delete({ where: { id } });
}

export async function saveOwnerDispute(input: {
  ownerId: string;
  fields: DisputePacketCase;
  actorUserId: string;
}): Promise<SavedOwnerDispute> {
  const fields = normalizeDisputeCase(input.fields);
  const data = {
    ownerId: input.ownerId,
    disputeId: fields.disputeId || null,
    amount: fields.amount || null,
    reason: fields.reason || null,
    networkCode: fields.networkCode || null,
    evidenceDue: fields.evidenceDue || null,
    paidOn: fields.paidOn || null,
    cardLast4: fields.cardLast4 || null,
    createdByUserId: input.actorUserId,
  };
  const existing =
    fields.disputeId.length > 0
      ? await prismaAdminOwnerDispute.findFirst({
          where: { ownerId: input.ownerId, disputeId: fields.disputeId },
        })
      : null;
  const row = existing
    ? await prismaAdminOwnerDispute.update({
        where: { id: existing.id },
        data,
        include: { owner: { select: { salonName: true, name: true, email: true } } },
      })
    : await prismaAdminOwnerDispute.create({
        data,
        include: { owner: { select: { salonName: true, name: true, email: true } } },
      });
  return asSaved(row as unknown as Record<string, unknown>);
}

export function parseDisputeCase(url: URL): DisputePacketCase {
  return normalizeDisputeCase({
    disputeId: url.searchParams.get("disputeId") ?? "",
    amount: url.searchParams.get("amount") ?? "",
    reason: url.searchParams.get("reason") ?? "",
    networkCode: url.searchParams.get("networkCode") ?? "",
    evidenceDue: url.searchParams.get("evidenceDue") ?? "",
    paidOn: url.searchParams.get("paidOn") ?? "",
    cardLast4: url.searchParams.get("cardLast4") ?? "",
  });
}

export function disputePacketFilename(packet: DisputePacket): string {
  const slug = `${packet.owner.salonName} ${packet.owner.contactName}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48)
    .toLowerCase();
  return `nxrent-dispute-${slug || "owner"}.pdf`;
}

export async function loadDisputePacket(ownerId: string): Promise<DisputePacket | null> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      name: true,
      email: true,
      salonName: true,
      createdAt: true,
      country: true,
      timeZone: true,
      signupPhone: true,
      teamSize: true,
      currentSoftware: true,
      googleSignupStartedAt: true,
      onboardingCompleted: true,
      nxrentPaymentsTermsAcceptedAt: true,
      saasBillingTermsAcceptedAt: true,
      saasBillingTermsVersion: true,
      selectedPlan: true,
      billingInterval: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      foundingDiscountApplied: true,
      foundingDiscountPercent: true,
      stripeCustomerIdPlatform: true,
      stripeSubscriptionId: true,
      stripeSubscriptionStatus: true,
      stripeCurrentPeriodEnd: true,
      ownerSubscriptionNextChargeAt: true,
      user: {
        select: {
          name: true,
          email: true,
          isActive: true,
          signupStatus: true,
          googleSub: true,
          lastSeenAt: true,
          lastSeenIp: true,
          lastSeenUserAgent: true,
          lastSecurityLoginIp: true,
        },
      },
    },
  });
  if (!owner) return null;

  const [
    locations,
    openInvoices,
    payments,
    tickets,
    emails,
    sms,
    activity,
    aiChats,
    termsAudits,
  ] = await Promise.all([
    prisma.location.findMany({
      where: { ownerId },
      orderBy: { createdAt: "asc" },
      take: 8,
      select: {
        name: true,
        city: true,
        state: true,
        createdAt: true,
        _count: { select: { suites: true, tenants: true } },
      },
    }),
    prisma.invoice.aggregate({
      where: {
        status: { in: ["PENDING", "OVERDUE"] },
        tenant: { location: { ownerId } },
      },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.nxrentPlanPayment.findMany({
      where: { ownerId },
      orderBy: { paidAt: "desc" },
      take: PAYMENT_LIMIT,
      select: {
        paidAt: true,
        amountCents: true,
        plan: true,
        source: true,
        billingReason: true,
        stripeInvoiceId: true,
        refundedCents: true,
      },
    }),
    prisma.supportTicket.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      take: TICKET_LIMIT,
      select: {
        id: true,
        ticketNumber: true,
        createdAt: true,
        status: true,
        subject: true,
        body: true,
        replies: {
          orderBy: { createdAt: "asc" },
          take: 6,
          select: { createdAt: true, authorRole: true, body: true, isInternal: true },
        },
      },
    }),
    prisma.emailLog.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      take: EMAIL_LIMIT,
      select: { createdAt: true, type: true, subject: true, status: true, to: true },
    }),
    prisma.smsLog.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      take: SMS_LIMIT,
      select: { createdAt: true, type: true, status: true, body: true },
    }),
    prisma.ownerWorkspaceAuditLog.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      take: AUDIT_LIMIT,
      select: { createdAt: true, action: true, targetType: true, targetId: true, meta: true },
    }),
    prisma.aiSupportConversation.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
      take: AI_LIMIT,
      select: {
        createdAt: true,
        status: true,
        visitorIp: true,
        summary: true,
        messages: {
          where: { role: "USER" },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { body: true },
        },
      },
    }),
    prisma.ownerWorkspaceAuditLog.findMany({
      where: { ownerId, action: "saas_billing_terms_accepted" },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { createdAt: true, meta: true },
    }),
  ]);

  const acceptedAtIso = owner.saasBillingTermsAcceptedAt?.toISOString() ?? null;
  const acceptedVersion = owner.saasBillingTermsVersion ?? null;
  const termsStatus: "accepted" | "missing" | "outdated" = !acceptedAtIso
    ? "missing"
    : acceptedVersion === SAAS_BILLING_TERMS_VERSION
      ? "accepted"
      : "outdated";

  const planKey = owner.selectedPlan as keyof typeof PLAN_PRICES;
  const listPrice = PLAN_PRICES[planKey] ?? PLAN_PRICES.GROWTH;
  const limits = getPlanLimits(owner.selectedPlan);
  const locationCount = locations.length;
  const suiteCount = locations.reduce((sum, row) => sum + row._count.suites, 0);
  const renterCount = locations.reduce((sum, row) => sum + row._count.tenants, 0);
  const contactName = owner.user?.name?.trim() || owner.name?.trim() || "—";
  const trialEnd = ownerBillingTrialEndsAt(owner.createdAt);

  return {
    generatedAt: new Date().toISOString(),
    owner: {
      id: owner.id,
      salonName: owner.salonName?.trim() || owner.name?.trim() || "Workspace",
      contactName,
      email: owner.email,
      joinedAt: owner.createdAt.toISOString(),
      signupMethod: owner.googleSignupStartedAt || owner.user?.googleSub ? "Google" : "Email",
      signupStatus: owner.user?.signupStatus || "—",
      phone: owner.signupPhone,
      teamSize: owner.teamSize,
      currentSoftware: owner.currentSoftware,
      country: owner.country,
      timeZone: owner.timeZone,
      onboarding: owner.onboardingCompleted ? "Complete" : "In progress",
      login: owner.user?.isActive === false ? "Disabled" : "Active",
      paymentTermsAcceptedAt: owner.nxrentPaymentsTermsAcceptedAt?.toISOString() ?? null,
      saasBillingTermsAcceptedAt: acceptedAtIso,
      saasBillingTermsVersion: acceptedVersion,
    },
    billingTermsAcceptance: {
      currentVersion: SAAS_BILLING_TERMS_VERSION,
      acceptedAt: acceptedAtIso,
      acceptedVersion,
      status: termsStatus,
      disclosureBullets: [...SAAS_BILLING_CANCEL_REFUND_BULLETS],
      audit: termsAudits.map((row) => {
        const meta = (row.meta ?? {}) as Record<string, unknown>;
        return {
          createdAt: row.createdAt.toISOString(),
          source: typeof meta.source === "string" ? meta.source : "—",
          ip: typeof meta.ip === "string" ? meta.ip : null,
          userAgent: typeof meta.userAgent === "string" ? meta.userAgent : null,
        };
      }),
    },
    subscription: {
      planLabel: formatOwnerPlanLabel(owner.selectedPlan),
      listPrice: `$${listPrice}/${owner.billingInterval === "year" ? "year" : "month"}`,
      interval: owner.billingInterval,
      standing: owner.workspaceStanding.replaceAll("_", " "),
      standingNote: owner.workspaceStandingNote,
      trialEndsAt: trialEnd.toISOString(),
      stripeStatus: owner.stripeSubscriptionStatus?.replaceAll("_", " ") || "Not connected",
      stripeCustomerId: owner.stripeCustomerIdPlatform,
      stripeSubscriptionId: owner.stripeSubscriptionId,
      periodEnd: owner.stripeCurrentPeriodEnd?.toISOString() ?? null,
      nextChargeAt: owner.ownerSubscriptionNextChargeAt?.toISOString() ?? null,
      foundingDiscount: owner.foundingDiscountApplied
        ? `${owner.foundingDiscountPercent}% founding discount`
        : "None",
    },
    service: {
      summary: `${formatOwnerPlanLabel(owner.selectedPlan)} workspace. ${limits.maxLocations} location${limits.maxLocations === 1 ? "" : "s"} included, renter billing, ${limits.supportLane.toLowerCase()}. Trial is ${OWNER_BILLING_TRIAL_DAYS} days, then the list price.`,
      locationCount,
      suiteCount,
      renterCount,
      openInvoiceCount: openInvoices._count,
      openInvoiceTotal: openInvoices._sum.amount ?? 0,
      locations: locations.map((row) => ({
        name: row.name,
        place: [row.city, row.state].filter(Boolean).join(", ") || "—",
        suites: row._count.suites,
        renters: row._count.tenants,
        createdAt: row.createdAt.toISOString(),
      })),
      lastSeenAt: owner.user?.lastSeenAt?.toISOString() ?? null,
      lastSeenIp: owner.user?.lastSeenIp ?? null,
      lastSecurityLoginIp: owner.user?.lastSecurityLoginIp ?? null,
      lastSeenUserAgent: owner.user?.lastSeenUserAgent ? clip(owner.user.lastSeenUserAgent, 180) : null,
    },
    payments: payments.map((row) => ({
      paidAt: row.paidAt.toISOString(),
      amountCents: row.amountCents,
      plan: formatOwnerPlanLabel(row.plan),
      source: row.source,
      billingReason: row.billingReason,
      stripeInvoiceId: row.stripeInvoiceId,
      refundedCents: row.refundedCents,
    })),
    tickets: tickets.map((ticket) => ({
      id: ticket.id,
      number: ticket.ticketNumber,
      createdAt: ticket.createdAt.toISOString(),
      status: ticket.status,
      subject: clip(ticket.subject, 160),
      body: clip(ticket.body, 500),
      replies: ticket.replies.map((reply) => ({
        createdAt: reply.createdAt.toISOString(),
        role: reply.authorRole,
        body: clip(reply.body, 320),
        internal: reply.isInternal,
      })),
    })),
    emails: emails.map((row) => ({
      createdAt: row.createdAt.toISOString(),
      type: row.type,
      subject: clip(row.subject, 140),
      status: row.status,
      to: row.to,
    })),
    sms: sms.map((row) => ({
      createdAt: row.createdAt.toISOString(),
      type: row.type,
      status: row.status,
      body: clip(row.body, 180),
    })),
    activity: activity.map((row) => ({
      createdAt: row.createdAt.toISOString(),
      action: row.action,
      target: [row.targetType, row.targetId].filter(Boolean).join(" ") || "—",
      detail: clip(row.meta ? JSON.stringify(row.meta) : "", 140),
    })),
    aiChats: aiChats.map((row) => ({
      createdAt: row.createdAt.toISOString(),
      status: row.status,
      visitorIp: row.visitorIp,
      summary: clip(row.summary || row.messages[0]?.body || "No summary", 240),
    })),
  };
}
