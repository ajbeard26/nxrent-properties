import { prisma } from "@/lib/prisma";
import { getPlanLimits } from "@/lib/plans";
import { ownerProviderStatusFromSettings } from "@/lib/payment-options";
import { SUITE_UNIT_KIND_LABELS, type SuiteUnitKindCode } from "@/lib/suite-unit-kind";
import { NextResponse } from "next/server";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getSessionUserLite } from "@/lib/session";
import { ownerLocationWhere, requireOwnerCtx } from "@/lib/owner-permissions";
import { getSmsQuotaSnapshot, resolveSmsOwnerGate } from "@/lib/sms";

export async function GET(req: Request) {
  const user = await getSessionUserLite();

  if (!user) {
    return NextResponse.json({ suites: [] }, { status: 401 });
  }

  const g = await gateOwnerOrTeamWorkspace(req, user);
  if (g) return g;

  const access = await requireOwnerCtx(user, "tenants.read");
  if ("error" in access) return access.error;
  const ownerId = access.ctx.ownerId;

  const [owner, locationsRaw, activeTenantCount, smsOwnerGate] = await Promise.all([
    prisma.salonOwner.findUnique({
      where: { id: ownerId },
      select: {
        name: true,
        salonName: true,
        country: true,
        currency: true,
        timeZone: true,
        defaultMapLocationId: true,
        leaseAgreementsEnabled: true,
        defaultLeaseTemplateKey: true,
        leaseLandlordDisplayName: true,
        leaseAdditionalTerms: true,
        leaseCustomBody: true,
        leaseExpiryAlertDays: true,
        squareApplicationId: true,
        squareAccessToken: true,
        squareLocationId: true,
        stripePublishableKey: true,
        stripeSecretKey: true,
        stripeWebhookSecret: true,
        paymentMode: true,
        acceptCashPayments: true,
        acceptSquarePayments: true,
        acceptStripePayments: true,
        acceptStripeAch: true,
        stripeConnectAccountId: true,
        stripeConnectChargesEnabled: true,
        stripeConnectPayoutsEnabled: true,
        lateFeePolicy: true,
      },
    }),
    prisma.location.findMany({
      where: ownerLocationWhere(access.ctx),
      include: {
        suites: {
          include: {
            tenants: {
              select: { id: true, name: true, email: true, phone: true },
              orderBy: { createdAt: "asc" },
            },
          },
        },
      },
    }),
    prisma.tenant.count({
      where: {
        suite: { location: ownerLocationWhere(access.ctx) },
        status: { not: "INACTIVE" },
      },
    }),
    resolveSmsOwnerGate(ownerId),
  ]);

  if (!owner) {
    return NextResponse.json({ suites: [] });
  }

  const suites = locationsRaw.flatMap((location) =>
    location.suites.map((suite) => {
      const kind = suite.unitKind as SuiteUnitKindCode;
      const kindLabel = SUITE_UNIT_KIND_LABELS[kind] ?? "Suite";
      const tenantCount = suite.tenants.length;
      return {
        id: suite.id,
        rawName: suite.name,
        unitKind: kind,
        locationId: location.id,
        locationName: location.name,
        name:
          tenantCount > 0
            ? `${location.name} - ${kindLabel} · ${suite.name} (${tenantCount} assigned)`
            : `${location.name} - ${kindLabel} · ${suite.name}`,
      };
    }),
  );

  const locations = locationsRaw.map((location) => ({
    id: location.id,
    name: location.name,
    address: location.address,
    city: location.city,
    state: location.state,
    zipCode: location.zipCode,
    phone: location.phone,
    totalSuites: location.suites.length,
    occupiedSuites: location.suites.filter((suite) => suite.tenants.length > 0).length,
  }));

  const planLimits = getPlanLimits(access.ctx.plan);
  const policy = owner.lateFeePolicy;
  const smsQuota = smsOwnerGate ? await getSmsQuotaSnapshot(smsOwnerGate) : null;

  const mapSuites = locationsRaw.flatMap((location) =>
    location.suites.map((suite) => {
      const kind = suite.unitKind as SuiteUnitKindCode;
      return {
        id: suite.id,
        rawName: suite.name,
        unitKind: kind,
        unitKindLabel: SUITE_UNIT_KIND_LABELS[kind] ?? "Suite",
        locationId: location.id,
        occupied: suite.tenants.length > 0,
        tenantCount: suite.tenants.length,
        tenantId: suite.tenants[0]?.id ?? null,
        tenantName: suite.tenants[0]?.name ?? null,
        tenantEmail: suite.tenants[0]?.email ?? null,
        tenants: suite.tenants.map((tenant) => ({
          id: tenant.id,
          name: tenant.name,
          email: tenant.email ?? null,
          phone: tenant.phone ?? null,
        })),
      };
    }),
  );

  return NextResponse.json({
    suites,
    mapSuites,
    locations,
    country: owner.country || "US",
    currency: owner.currency || "USD",
    timeZone: owner.timeZone || "America/New_York",
    defaultMapLocationId: owner.defaultMapLocationId ?? null,
    plan: access.ctx.plan,
    salonName: owner.salonName?.trim() || "",
    ownerDisplayName: owner.name?.trim() || user.name?.trim() || "",
    leaseAgreementsEnabled: owner.leaseAgreementsEnabled,
    defaultLeaseTemplateKey: owner.defaultLeaseTemplateKey,
    leaseLandlordDisplayName: owner.leaseLandlordDisplayName,
    leaseAdditionalTerms: owner.leaseAdditionalTerms,
    leaseCustomBody: owner.leaseCustomBody,
    leaseExpiryAlertDays: owner.leaseExpiryAlertDays,
    limits: {
      maxTenants: Number.isFinite(planLimits.maxTenants) ? planLimits.maxTenants : null,
      maxLocations: Number.isFinite(planLimits.maxLocations) ? planLimits.maxLocations : null,
      autopay: planLimits.autopay,
    },
    activeTenantCount,
    smsStatus: smsQuota
      ? {
          mode: smsQuota.mode,
          included: smsQuota.included,
          remaining: smsQuota.remaining,
          canSend: smsQuota.mode !== "disabled" && smsQuota.remaining > 0,
          label: smsQuota.label,
          upgradeHint: smsQuota.upgradeHint,
        }
      : {
          mode: "disabled",
          included: 0,
          remaining: 0,
          canSend: false,
          label: "SMS is unavailable for this workspace",
          upgradeHint: null,
        },
    providerStatus: ownerProviderStatusFromSettings({
      paymentMode: owner.paymentMode,
      acceptCashPayments: owner.acceptCashPayments,
      acceptSquarePayments: owner.acceptSquarePayments,
      acceptStripePayments: owner.acceptStripePayments,
      acceptStripeAch: owner.acceptStripeAch,
      squareApplicationId: owner.squareApplicationId,
      squareAccessToken: owner.squareAccessToken,
      squareLocationId: owner.squareLocationId,
      stripePublishableKey: owner.stripePublishableKey,
      stripeSecretKey: owner.stripeSecretKey,
      stripeWebhookSecret: owner.stripeWebhookSecret,
      stripeConnectAccountId: owner.stripeConnectAccountId,
      stripeConnectChargesEnabled: owner.stripeConnectChargesEnabled,
      stripeConnectPayoutsEnabled: owner.stripeConnectPayoutsEnabled,
    }),
    lateFeePolicy: policy
      ? {
          enabled: policy.enabled,
          feeType: policy.feeType,
          feeAmount: policy.feeAmount,
          gracePeriodDays: policy.gracePeriodDays,
        }
      : null,
  });
}
