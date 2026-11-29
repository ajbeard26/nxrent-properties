import { createHmac, timingSafeEqual } from "crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { DEMO_EMAIL_DOMAIN, isDemoEmail } from "@/lib/demo-sandbox";
import { isDemoDeployment, productionSiteHref, sandboxStartHref } from "@/lib/site-urls";
import {
  GLOW_LOCATION_NAME,
  GLOW_SALON_NAME,
  SANDBOX_RETENTION_MS,
  seedGlowSuitesSample,
  wipeGlowSampleData,
  type GlowSeedIds,
} from "@/lib/sandbox-glow-seed";

export { SANDBOX_RETENTION_MS };

export type SandboxTryKey =
  | "collectPayment"
  | "sendReminder"
  | "approveWorkOrder"
  | "renewalAlert";

export type GuidedSandboxOwner = {
  id: string;
  email: string;
  isGuidedSandbox: boolean;
  sandboxExpiresAt: Date | null;
  sandboxConvertedAt: Date | null;
};

export function isActiveGuidedSandbox(owner: {
  isGuidedSandbox?: boolean | null;
  sandboxConvertedAt?: Date | null;
} | null | undefined): boolean {
  return Boolean(owner?.isGuidedSandbox && !owner.sandboxConvertedAt);
}

/** Whole hours left in the live demo (minimum 1 while still active). */
export function sandboxHoursLeft(expiresAt: Date | null | undefined, now = new Date()): number {
  if (!expiresAt) return 0;
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
}

/** @deprecated use sandboxHoursLeft — demos are 2 hours, not days. */
export function sandboxDaysLeft(expiresAt: Date | null | undefined, now = new Date()): number {
  return sandboxHoursLeft(expiresAt, now);
}

/** Gate + explore are allowed on demo and production. */
export function canProvisionGuidedSandboxOnThisHost(): boolean {
  return true;
}

/** In-place convert (same DB) — production only. Demo host issues a claim redirect instead. */
export function canConvertGuidedSandboxInPlace(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  if (process.env.ALLOW_GUIDED_SANDBOX_CONVERT === "1" || process.env.ALLOW_GUIDED_SANDBOX_CONVERT === "true") {
    return true;
  }
  return !isDemoDeployment();
}

/** Demo marketing / gate entry URL. */
export function guidedSandboxStartHref(opts?: { source?: string; country?: string }) {
  return sandboxStartHref({
    source: opts?.source,
    country: opts?.country,
  });
}

export async function recordSandboxFunnelEvent(input: {
  ownerId?: string | null;
  email?: string | null;
  event: string;
  meta?: Record<string, unknown> | null;
}) {
  try {
    await prisma.sandboxFunnelEvent.create({
      data: {
        ownerId: input.ownerId || null,
        email: input.email ? input.email.trim().toLowerCase().slice(0, 320) : null,
        event: input.event.slice(0, 64),
        meta: (input.meta ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (err) {
    console.error("[sandbox funnel]", err);
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type CreateGuidedSandboxInput = {
  name: string;
  email: string;
  salonName: string;
  source?: string | null;
  country?: "US" | "CAD" | "CA" | string | null;
  currency?: "USD" | "CAD" | null;
  seedSample?: boolean;
};

/** Instant preview — no email gate; Glow Suites sample data; convert asks for email later. */
export async function createPreviewGuidedSandbox(opts?: {
  country?: string | null;
  source?: string | null;
}): Promise<CreateGuidedSandboxResult> {
  const countryRaw = String(opts?.country || "US").toUpperCase();
  const country = countryRaw === "CA" || countryRaw === "CAD" ? "CA" : "US";
  const currency = country === "CA" ? "CAD" : "USD";
  const timeZone = country === "CA" ? "America/Toronto" : "America/New_York";
  const invoiceTaxRate = country === "CA" ? 13 : 0;
  const invoiceTaxLabel = country === "CA" ? "HST" : null;
  const stamp = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  const marketTag = country === "CA" ? "ca" : "us";
  const email = `preview-${marketTag}+${stamp}${DEMO_EMAIL_DOMAIN}`;
  const password = await hashPassword(`Preview-${stamp}-${Date.now()}`);
  const expiresAt = new Date(Date.now() + SANDBOX_RETENTION_MS);

  const result = await prisma.$transaction(async (tx) => {
    const ownerUser = await tx.user.create({
      data: {
        email,
        password,
        name: "Demo Owner",
        role: "OWNER",
        ownerEmailVerifiedAt: new Date(),
        signupStatus: "ACTIVE",
      },
    });

    const owner = await tx.salonOwner.create({
      data: {
        email,
        name: "Demo Owner",
        userId: ownerUser.id,
        salonName: GLOW_SALON_NAME,
        selectedPlan: "GROWTH",
        country,
        currency,
        timeZone,
        invoiceTaxRate,
        invoiceTaxLabel,
        foundingDiscountApplied: false,
        foundingDiscountPercent: 0,
        onboardingCompleted: true,
        acceptCashPayments: true,
        acceptSquarePayments: false,
        acceptStripePayments: Boolean(process.env.SANDBOX_STRIPE_SECRET_KEY?.trim()),
        acceptStripeAch: false,
        stripeSecretKey: process.env.SANDBOX_STRIPE_SECRET_KEY?.trim() || null,
        stripePublishableKey: process.env.SANDBOX_STRIPE_PUBLISHABLE_KEY?.trim() || null,
        inviteCode: `PVW${stamp.toUpperCase().slice(0, 8)}`,
        isGuidedSandbox: true,
        sandboxExpiresAt: expiresAt,
        sandboxLeadSource: (opts?.source || "preview").slice(0, 80),
        sandboxSetupProgress: { skipped: true, done: true } as Prisma.InputJsonValue,
        leaseAgreementsEnabled: true,
        defaultLeaseTemplateKey: "STANDARD_SUITE",
        leaseLandlordDisplayName: GLOW_SALON_NAME,
      },
    });

    const location = await tx.location.create({
      data: {
        ownerId: owner.id,
        name: GLOW_LOCATION_NAME,
        city: country === "CA" ? "Toronto" : "Austin",
        state: country === "CA" ? "ON" : "TX",
      },
    });

    const sampleMeta = await seedGlowSuitesSample(tx, {
      ownerId: owner.id,
      locationId: location.id,
      currency,
      invoiceTaxRate,
      invoiceTaxLabel,
    });

    await tx.salonOwner.update({
      where: { id: owner.id },
      data: {
        sandboxSampleMeta: sampleMeta as unknown as Prisma.InputJsonValue,
        defaultMapLocationId: location.id,
      },
    });

    return { ownerId: owner.id, userId: ownerUser.id };
  });

  await recordSandboxFunnelEvent({
    ownerId: result.ownerId,
    email,
    event: "entered_sandbox",
    meta: { preview: true, source: opts?.source || "preview" },
  });

  return {
    ok: true,
    ownerId: result.ownerId,
    userId: result.userId,
    resumed: false,
    redirectTo: "/dashboard",
    expiresAt: expiresAt.toISOString(),
  };
}

export type CreateGuidedSandboxResult =
  | {
      ok: true;
      ownerId: string;
      userId: string;
      resumed: boolean;
      redirectTo: string;
      expiresAt: string;
    }
  | { ok: false; error: string; code: "EXISTS" | "RATE" | "HOST" | "INVALID" };

export async function createGuidedSandbox(
  input: CreateGuidedSandboxInput,
): Promise<CreateGuidedSandboxResult> {
  if (!canProvisionGuidedSandboxOnThisHost()) {
    return {
      ok: false,
      error: "Guided sandboxes start on nxrent.com so you can keep your data.",
      code: "HOST",
    };
  }

  const email = normalizeEmail(input.email);
  const name = input.name.trim().slice(0, 120);
  const salonName = (input.salonName.trim() || GLOW_SALON_NAME).slice(0, 200);
  if (!email || !email.includes("@") || email.length > 320 || !name) {
    return { ok: false, error: "Name and a valid email are required.", code: "INVALID" };
  }
  if (isDemoEmail(email)) {
    return { ok: false, error: "Use your real work email.", code: "INVALID" };
  }

  const countryRaw = String(input.country || "US").toUpperCase();
  const country = countryRaw === "CA" || countryRaw === "CAD" ? "CA" : "US";
  const currency =
    input.currency === "CAD" || country === "CA" ? "CAD" : "USD";
  const timeZone = country === "CA" ? "America/Toronto" : "America/New_York";
  const invoiceTaxRate = country === "CA" ? 13 : 0;
  const invoiceTaxLabel = country === "CA" ? "HST" : null;

  const existingOwner = await prisma.salonOwner.findUnique({
    where: { email },
    select: {
      id: true,
      userId: true,
      isGuidedSandbox: true,
      sandboxConvertedAt: true,
      sandboxExpiresAt: true,
      onboardingCompleted: true,
    },
  });

  if (existingOwner && (!existingOwner.isGuidedSandbox || existingOwner.sandboxConvertedAt)) {
    return {
      ok: false,
      error: "An NXRENT account already exists for this email. Log in instead.",
      code: "EXISTS",
    };
  }

  if (existingOwner?.isGuidedSandbox && !existingOwner.sandboxConvertedAt && existingOwner.userId) {
    const expiresAt =
      existingOwner.sandboxExpiresAt && existingOwner.sandboxExpiresAt > new Date()
        ? existingOwner.sandboxExpiresAt
        : new Date(Date.now() + SANDBOX_RETENTION_MS);
    if (!existingOwner.sandboxExpiresAt || existingOwner.sandboxExpiresAt <= new Date()) {
      await prisma.salonOwner.update({
        where: { id: existingOwner.id },
        data: { sandboxExpiresAt: expiresAt },
      });
    }
    await recordSandboxFunnelEvent({
      ownerId: existingOwner.id,
      email,
      event: "entered_sandbox",
      meta: { resumed: true },
    });
    return {
      ok: true,
      ownerId: existingOwner.id,
      userId: existingOwner.userId,
      resumed: true,
      redirectTo: existingOwner.onboardingCompleted ? "/dashboard" : "/sandbox/setup",
      expiresAt: expiresAt.toISOString(),
    };
  }

  const stamp = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  const password = await hashPassword(`Sandbox-${stamp}-${Date.now()}`);
  const expiresAt = new Date(Date.now() + SANDBOX_RETENTION_MS);
  const seedSample = input.seedSample !== false;

  const result = await prisma.$transaction(async (tx) => {
    const ownerUser = await tx.user.create({
      data: {
        email,
        password,
        name,
        role: "OWNER",
        ownerEmailVerifiedAt: new Date(),
        signupStatus: "ACTIVE",
      },
    });

    const owner = await tx.salonOwner.create({
      data: {
        email,
        name,
        userId: ownerUser.id,
        salonName,
        selectedPlan: "GROWTH",
        country,
        currency,
        timeZone,
        invoiceTaxRate,
        invoiceTaxLabel,
        foundingDiscountApplied: false,
        foundingDiscountPercent: 0,
        onboardingCompleted: false,
        acceptCashPayments: true,
        acceptSquarePayments: false,
        acceptStripePayments: Boolean(process.env.SANDBOX_STRIPE_SECRET_KEY?.trim()),
        acceptStripeAch: false,
        stripeSecretKey: process.env.SANDBOX_STRIPE_SECRET_KEY?.trim() || null,
        stripePublishableKey: process.env.SANDBOX_STRIPE_PUBLISHABLE_KEY?.trim() || null,
        inviteCode: `SBX${stamp.toUpperCase().slice(0, 8)}`,
        isGuidedSandbox: true,
        sandboxExpiresAt: expiresAt,
        sandboxLeadSource: (input.source || "sandbox").slice(0, 80),
        leaseAgreementsEnabled: true,
        defaultLeaseTemplateKey: "STANDARD_SUITE",
        leaseLandlordDisplayName: salonName,
      },
    });

    const location = await tx.location.create({
      data: {
        ownerId: owner.id,
        name: GLOW_LOCATION_NAME,
        city: country === "CA" ? "Toronto" : "Austin",
        state: country === "CA" ? "ON" : "TX",
      },
    });

    let sampleMeta: GlowSeedIds | Record<string, never> = {};
    if (seedSample) {
      sampleMeta = await seedGlowSuitesSample(tx, {
        ownerId: owner.id,
        locationId: location.id,
        currency,
        invoiceTaxRate,
        invoiceTaxLabel,
      });
    }

    await tx.salonOwner.update({
      where: { id: owner.id },
      data: {
        sandboxSampleMeta: sampleMeta as unknown as Prisma.InputJsonValue,
        defaultMapLocationId: location.id,
      },
    });

    return { ownerId: owner.id, userId: ownerUser.id };
  });

  await recordSandboxFunnelEvent({
    ownerId: result.ownerId,
    email,
    event: "entered_sandbox",
    meta: { resumed: false, source: input.source || "sandbox" },
  });

  return {
    ok: true,
    ownerId: result.ownerId,
    userId: result.userId,
    resumed: false,
    redirectTo: "/sandbox/setup",
    expiresAt: expiresAt.toISOString(),
  };
}

export async function updateSandboxSetup(
  ownerId: string,
  patch: {
    salonName?: string;
    locationName?: string;
    city?: string;
    state?: string;
    currency?: "USD" | "CAD";
    useSampleSuites?: boolean;
    useSampleRenters?: boolean;
    customSuites?: Array<{ name: string; rent?: number }>;
    customRenters?: Array<{ name: string; email?: string; suiteName?: string; rent?: number }>;
    skip?: boolean;
    step?: "business" | "suites" | "renters" | "done";
  },
) {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      isGuidedSandbox: true,
      sandboxConvertedAt: true,
      sandboxSetupProgress: true,
      sandboxSampleMeta: true,
      currency: true,
      invoiceTaxRate: true,
      invoiceTaxLabel: true,
      locations: { orderBy: { createdAt: "asc" }, take: 1, select: { id: true } },
    },
  });
  if (!owner || !isActiveGuidedSandbox(owner)) {
    throw new Error("Sandbox not found");
  }

  const progress = {
    ...((owner.sandboxSetupProgress as Record<string, unknown>) || {}),
  };

  if (patch.salonName?.trim()) {
    await prisma.salonOwner.update({
      where: { id: ownerId },
      data: {
        salonName: patch.salonName.trim().slice(0, 200),
        leaseLandlordDisplayName: patch.salonName.trim().slice(0, 200),
      },
    });
  }

  const locationId = owner.locations[0]?.id;
  if (locationId && (patch.locationName || patch.city || patch.state)) {
    await prisma.location.update({
      where: { id: locationId },
      data: {
        ...(patch.locationName ? { name: patch.locationName.trim().slice(0, 120) } : {}),
        ...(patch.city ? { city: patch.city.trim().slice(0, 80) } : {}),
        ...(patch.state ? { state: patch.state.trim().slice(0, 40) } : {}),
      },
    });
  }

  if (patch.currency === "USD" || patch.currency === "CAD") {
    const country = patch.currency === "CAD" ? "CA" : "US";
    await prisma.salonOwner.update({
      where: { id: ownerId },
      data: {
        currency: patch.currency,
        country,
        timeZone: country === "CA" ? "America/Toronto" : "America/New_York",
        invoiceTaxRate: country === "CA" ? 13 : 0,
        invoiceTaxLabel: country === "CA" ? "HST" : null,
      },
    });
  }

  if (patch.step === "business" || patch.skip) progress.business = true;

  if (patch.step === "suites" || (patch.skip && !progress.suites)) {
    progress.suites = true;
    if (patch.useSampleSuites === false && locationId && patch.customSuites?.length) {
      const meta = (owner.sandboxSampleMeta || {}) as Partial<GlowSeedIds>;
      await prisma.$transaction(async (tx) => {
        await wipeGlowSampleData(tx, {
          ...meta,
          // Keep renters/invoices wipe with suites when replacing
          tenantIds: meta.tenantIds,
          invoiceIds: meta.invoiceIds,
          suiteIds: meta.suiteIds,
          workOrderIds: meta.workOrderIds,
          waitlistIds: meta.waitlistIds,
          messageIds: meta.messageIds,
          documentIds: meta.documentIds,
          agreementIds: meta.agreementIds,
        });
        const suiteIds: string[] = [];
        for (const row of patch.customSuites!.slice(0, 12)) {
          const suite = await tx.suite.create({
            data: {
              locationId,
              name: row.name.trim().slice(0, 80) || "Suite",
              publicListingPrice: row.rent ?? null,
            },
          });
          suiteIds.push(suite.id);
        }
        await tx.salonOwner.update({
          where: { id: ownerId },
          data: {
            sandboxSampleMeta: { suiteIds } as unknown as Prisma.InputJsonValue,
          },
        });
      });
    }
  }

  if (patch.step === "renters" || patch.step === "done" || patch.skip) {
    progress.renters = true;
    if (patch.useSampleRenters === false && locationId && patch.customRenters?.length) {
      const suites = await prisma.suite.findMany({
        where: { locationId },
        orderBy: { createdAt: "asc" },
      });
      await prisma.$transaction(async (tx) => {
        const tenantIds: string[] = [];
        for (let i = 0; i < Math.min(patch.customRenters!.length, suites.length); i++) {
          const row = patch.customRenters![i]!;
          const suite = suites.find((s) => s.name === row.suiteName) || suites[i];
          if (!suite) continue;
          const tenant = await tx.tenant.create({
            data: {
              locationId,
              suiteId: suite.id,
              name: row.name.trim().slice(0, 120),
              email: row.email?.trim().slice(0, 320) || null,
              monthlyRent: row.rent ?? 0,
              status: "ACTIVE",
              leadSource: "SANDBOX_CUSTOM",
            },
          });
          tenantIds.push(tenant.id);
        }
        const prev = (owner.sandboxSampleMeta || {}) as Record<string, unknown>;
        await tx.salonOwner.update({
          where: { id: ownerId },
          data: {
            sandboxSampleMeta: { ...prev, tenantIds } as Prisma.InputJsonValue,
          },
        });
      });
    }
  }

  if (patch.skip) progress.skipped = true;
  if (patch.step === "done" || patch.skip) {
    progress.done = true;
    await prisma.salonOwner.update({
      where: { id: ownerId },
      data: {
        onboardingCompleted: true,
        sandboxSetupProgress: progress as Prisma.InputJsonValue,
      },
    });
    await recordSandboxFunnelEvent({
      ownerId,
      event: "setup_done",
      meta: { skipped: Boolean(patch.skip) },
    });
  } else {
    await prisma.salonOwner.update({
      where: { id: ownerId },
      data: { sandboxSetupProgress: progress as Prisma.InputJsonValue },
    });
  }

  return progress;
}

export async function markSandboxTryProgress(ownerId: string, key: SandboxTryKey) {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { sandboxTryProgress: true, isGuidedSandbox: true, sandboxConvertedAt: true },
  });
  if (!owner || !isActiveGuidedSandbox(owner)) return;
  const progress = {
    ...((owner.sandboxTryProgress as Record<string, unknown>) || {}),
    [key]: true,
  };
  await prisma.salonOwner.update({
    where: { id: ownerId },
    data: { sandboxTryProgress: progress as Prisma.InputJsonValue },
  });
  if (key === "collectPayment") {
    await recordSandboxFunnelEvent({ ownerId, event: "tried_billing" });
  }
}

export async function markSandboxTooltipSeen(ownerId: string, screen: string) {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { sandboxTooltipsSeen: true, isGuidedSandbox: true, sandboxConvertedAt: true },
  });
  if (!owner || !isActiveGuidedSandbox(owner)) return;
  const seen = Array.isArray(owner.sandboxTooltipsSeen)
    ? (owner.sandboxTooltipsSeen as string[])
    : [];
  if (seen.includes(screen)) return;
  await prisma.salonOwner.update({
    where: { id: ownerId },
    data: { sandboxTooltipsSeen: [...seen, screen].slice(0, 40) as Prisma.InputJsonValue },
  });
}

export type ConvertGuidedSandboxResult =
  | { ok: true; wipeSample: boolean; redirectTo?: string; claim?: boolean }
  | { ok: false; error: string; code: "HOST" | "NOT_SANDBOX" | "INVALID" };

type SandboxClaimPayload = {
  email: string;
  name: string;
  salonName: string;
  country: string;
  currency: string;
  wipeSample: boolean;
  seedSample: boolean;
  exp: number;
};

function claimSigningSecret(): string {
  return (
    process.env.NXRENT_SANDBOX_CLAIM_SECRET?.trim() ||
    process.env.NXRENT_CRON_SECRET?.trim() ||
    process.env.NXRENT_PAYMENT_SECRETS_KEY?.trim() ||
    ""
  );
}

export function signSandboxClaimToken(payload: Omit<SandboxClaimPayload, "exp"> & { exp?: number }): string | null {
  const secret = claimSigningSecret();
  if (!secret) return null;
  const body: SandboxClaimPayload = {
    ...payload,
    exp: payload.exp ?? Date.now() + 60 * 60 * 1000,
  };
  const json = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(json).digest("base64url");
  return `${json}.${sig}`;
}

export function verifySandboxClaimToken(token: string): SandboxClaimPayload | null {
  const secret = claimSigningSecret();
  if (!secret || !token.includes(".")) return null;
  const [json, sig] = token.split(".");
  if (!json || !sig) return null;
  const expected = createHmac("sha256", secret).update(json).digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(json, "base64url").toString("utf8")) as SandboxClaimPayload;
    if (!payload?.email || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Production claim URL after exploring on demo.nxrent.com. */
export function sandboxClaimHref(token: string): string {
  return productionSiteHref(`/api/sandbox/claim?token=${encodeURIComponent(token)}`);
}

export async function convertGuidedSandbox(input: {
  ownerId: string;
  wipeSample?: boolean;
  /** Collected when they choose Create My Workspace (preview demos have no real email yet). */
  name?: string;
  email?: string;
  salonName?: string;
}): Promise<ConvertGuidedSandboxResult> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: input.ownerId },
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
      country: true,
      currency: true,
      isGuidedSandbox: true,
      sandboxConvertedAt: true,
      sandboxSampleMeta: true,
    },
  });
  if (!owner || !isActiveGuidedSandbox(owner)) {
    return { ok: false, error: "This workspace is not an active sandbox.", code: "NOT_SANDBOX" };
  }

  const wipeSample = Boolean(input.wipeSample);
  const leadEmail = normalizeEmail(input.email || "");
  const needsLead = isDemoEmail(owner.email) || !owner.email.includes("@");
  if (needsLead) {
    if (!leadEmail || !leadEmail.includes("@") || isDemoEmail(leadEmail)) {
      return { ok: false, error: "Enter your work email to create your workspace.", code: "INVALID" };
    }
    if (!(input.name || "").trim()) {
      return { ok: false, error: "Enter your name to create your workspace.", code: "INVALID" };
    }
  }

  const claimEmail = needsLead ? leadEmail : owner.email;
  const claimName = (input.name || owner.name || "Owner").trim().slice(0, 120);
  const claimSalon = (input.salonName || owner.salonName || GLOW_SALON_NAME).trim().slice(0, 200);

  // Demo host: keep exploring here; convert continues on nxrent.com with a signed claim.
  if (!canConvertGuidedSandboxInPlace()) {
    const token = signSandboxClaimToken({
      email: claimEmail,
      name: claimName,
      salonName: claimSalon,
      country: owner.country || "US",
      currency: owner.currency || "USD",
      wipeSample,
      seedSample: !wipeSample,
    });
    if (!token) {
      return {
        ok: false,
        error: "Convert is not configured (missing claim secret). Set NXRENT_SANDBOX_CLAIM_SECRET on both hosts.",
        code: "HOST",
      };
    }
    await recordSandboxFunnelEvent({
      ownerId: owner.id,
      email: claimEmail,
      event: "convert_claim_issued",
      meta: { wipeSample },
    });
    return {
      ok: true,
      wipeSample,
      claim: true,
      redirectTo: sandboxClaimHref(token),
    };
  }

  // In-place convert on production / local — attach real email if this was a preview.
  if (needsLead) {
    const taken = await prisma.salonOwner.findFirst({
      where: { email: claimEmail, NOT: { id: owner.id } },
      select: { id: true },
    });
    if (taken) {
      return {
        ok: false,
        error: "An NXRENT account already exists for this email. Log in instead.",
        code: "INVALID",
      };
    }
    if (owner.userId) {
      await prisma.user.update({
        where: { id: owner.userId },
        data: { email: claimEmail, name: claimName },
      });
    }
    await prisma.salonOwner.update({
      where: { id: owner.id },
      data: {
        email: claimEmail,
        name: claimName,
        salonName: claimSalon,
        leaseLandlordDisplayName: claimSalon,
      },
    });
  }

  const now = new Date();

  await prisma.$transaction(async (tx) => {
    if (wipeSample) {
      await wipeGlowSampleData(tx, (owner.sandboxSampleMeta || {}) as Partial<GlowSeedIds>);
    }
    await tx.salonOwner.update({
      where: { id: owner.id },
      data: {
        isGuidedSandbox: false,
        sandboxConvertedAt: now,
        trialStartedAt: now,
        sandboxExpiresAt: null,
        onboardingCompleted: true,
        acceptStripePayments: false,
        stripeSecretKey: null,
        stripePublishableKey: null,
        sandboxSampleMeta: wipeSample ? {} : (owner.sandboxSampleMeta as Prisma.InputJsonValue),
      },
    });
  });

  await recordSandboxFunnelEvent({
    ownerId: owner.id,
    email: claimEmail,
    event: "converted",
    meta: { wipeSample },
  });

  return { ok: true, wipeSample };
}

/**
 * Production: redeem a demo-host claim token into a real 7-day trial (same email — no re-entry).
 * Returns the user id to session.
 */
export async function claimGuidedSandboxFromToken(token: string): Promise<
  | { ok: true; userId: string; ownerId: string; created: boolean }
  | { ok: false; error: string }
> {
  const payload = verifySandboxClaimToken(token);
  if (!payload) return { ok: false, error: "This convert link expired or is invalid. Open your demo and try again." };

  const email = payload.email.trim().toLowerCase();
  const existing = await prisma.salonOwner.findUnique({
    where: { email },
    select: {
      id: true,
      userId: true,
      isGuidedSandbox: true,
      sandboxConvertedAt: true,
      sandboxSampleMeta: true,
    },
  });

  const now = new Date();

  if (existing?.userId && (!existing.isGuidedSandbox || existing.sandboxConvertedAt)) {
    await recordSandboxFunnelEvent({
      ownerId: existing.id,
      email,
      event: "converted",
      meta: { via: "claim_existing" },
    });
    return { ok: true, userId: existing.userId, ownerId: existing.id, created: false };
  }

  if (existing?.userId && isActiveGuidedSandbox(existing)) {
    await convertGuidedSandbox({ ownerId: existing.id, wipeSample: payload.wipeSample });
    return { ok: true, userId: existing.userId, ownerId: existing.id, created: false };
  }

  const stamp = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  const password = await hashPassword(`Sandbox-${stamp}-${Date.now()}`);
  const country = payload.country === "CA" ? "CA" : "US";
  const currency = payload.currency === "CAD" || country === "CA" ? "CAD" : "USD";

  const created = await prisma.$transaction(async (tx) => {
    const ownerUser = await tx.user.create({
      data: {
        email,
        password,
        name: payload.name.slice(0, 120),
        role: "OWNER",
        ownerEmailVerifiedAt: now,
        signupStatus: "ACTIVE",
      },
    });
    const owner = await tx.salonOwner.create({
      data: {
        email,
        name: payload.name.slice(0, 120),
        userId: ownerUser.id,
        salonName: payload.salonName.slice(0, 200),
        selectedPlan: "GROWTH",
        country,
        currency,
        timeZone: country === "CA" ? "America/Toronto" : "America/New_York",
        invoiceTaxRate: country === "CA" ? 13 : 0,
        invoiceTaxLabel: country === "CA" ? "HST" : null,
        onboardingCompleted: true,
        isGuidedSandbox: false,
        sandboxConvertedAt: now,
        trialStartedAt: now,
        sandboxLeadSource: "demo-claim",
        inviteCode: `SBX${stamp.toUpperCase().slice(0, 8)}`,
        leaseAgreementsEnabled: true,
        defaultLeaseTemplateKey: "STANDARD_SUITE",
        leaseLandlordDisplayName: payload.salonName.slice(0, 200),
      },
    });
    const location = await tx.location.create({
      data: {
        ownerId: owner.id,
        name: GLOW_LOCATION_NAME,
        city: country === "CA" ? "Toronto" : "Austin",
        state: country === "CA" ? "ON" : "TX",
      },
    });
    let sampleMeta: GlowSeedIds | Record<string, never> = {};
    if (payload.seedSample && !payload.wipeSample) {
      sampleMeta = await seedGlowSuitesSample(tx, {
        ownerId: owner.id,
        locationId: location.id,
        currency,
        invoiceTaxRate: country === "CA" ? 13 : 0,
        invoiceTaxLabel: country === "CA" ? "HST" : null,
      });
    }
    await tx.salonOwner.update({
      where: { id: owner.id },
      data: {
        defaultMapLocationId: location.id,
        sandboxSampleMeta: sampleMeta as unknown as Prisma.InputJsonValue,
      },
    });
    return { userId: ownerUser.id, ownerId: owner.id };
  });

  await recordSandboxFunnelEvent({
    ownerId: created.ownerId,
    email,
    event: "converted",
    meta: { via: "claim_create", wipeSample: payload.wipeSample },
  });

  return { ok: true, userId: created.userId, ownerId: created.ownerId, created: true };
}

/** Prisma where clause fragment: exclude unconverted sandboxes + legacy demo emails. */
export function excludeSandboxFromMetricsWhere(): Prisma.SalonOwnerWhereInput {
  return {
    AND: [
      { NOT: { email: { endsWith: "@nxrent.demo" } } },
      {
        OR: [{ isGuidedSandbox: false }, { sandboxConvertedAt: { not: null } }],
      },
    ],
  };
}
