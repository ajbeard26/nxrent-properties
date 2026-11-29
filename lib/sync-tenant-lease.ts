import { prisma } from "@/lib/prisma";
import { canUseLeaseAgreementsAndBillingSchedules } from "@/lib/plans";
import { formatLocationAddressLine } from "@/lib/location-display";
import { renderLeaseAgreement } from "@/lib/lease-templates";
import { billingCadencePlain } from "@/lib/billing-cadence-label";

type SyncTenantLeaseOptions = {
  /** When true, keeps existing acknowledgment after re-rendering (refresh merge fields only). */
  preserveAcknowledgment?: boolean;
};

/**
 * Regenerates `leaseAgreementRendered` when the owner has lease agreements enabled.
 * By default clears `leaseAcknowledgedAt` so the renter must re-acknowledge after material changes.
 */
export async function syncTenantLeaseRendered(tenantId: string, options?: SyncTenantLeaseOptions) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      location: true,
      suite: true,
    },
  });

  if (!tenant) return;

  const owner = await prisma.salonOwner.findUnique({
    where: { id: tenant.location.ownerId },
    select: {
      id: true,
      selectedPlan: true,
      leaseAgreementsEnabled: true,
      defaultLeaseTemplateKey: true,
      leaseLandlordDisplayName: true,
      leaseCoOwnerDisplayName: true,
      leaseAdditionalTerms: true,
      leaseCustomBody: true,
      agreementTerminology: true,
      agreementGoverningLawNote: true,
      salonName: true,
      name: true,
      locations: {
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { address: true, city: true, state: true, zipCode: true, phone: true },
      },
    },
  });

  if (!owner) return;

  if (!canUseLeaseAgreementsAndBillingSchedules(owner.selectedPlan)) {
    return;
  }

  if (!owner.leaseAgreementsEnabled) {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        leaseAgreementRendered: null,
        leaseAcknowledgedAt: null,
        leaseSignatureData: null,
        leaseSignedName: null,
      },
    });
    return;
  }

  const templateKey = tenant.leaseTemplateKey || owner.defaultLeaseTemplateKey || "BOOTH_RENTAL_STANDARD";
  const landlord =
    owner.leaseLandlordDisplayName?.trim() ||
    owner.name?.trim() ||
    owner.salonName?.trim() ||
    "Salon Owner";
  const salon = owner.salonName?.trim() || "Salon";
  const locationAddress = formatLocationAddressLine(tenant.location);

  const rendered = renderLeaseAgreement(
    templateKey,
    {
      tenantName: tenant.name,
      tenantEmail: tenant.email,
      suiteName: tenant.suite?.name ?? "Unassigned",
      locationName: tenant.location.name,
      locationAddress,
      landlordDisplayName: landlord,
      coOwnerDisplayName: owner.leaseCoOwnerDisplayName,
      salonName: salon,
      monthlyRent: tenant.monthlyRent,
      billingCadenceLabel: billingCadencePlain(tenant.billingCadence, tenant.billingCadenceCustom),
      leaseEndsAt: tenant.leaseEndsAt,
      billingMonthlyChargeDays: tenant.billingMonthlyChargeDays,
      billingWorkScheduleNote: tenant.billingWorkScheduleNote,
      leaseAdditionalTerms: owner.leaseAdditionalTerms,
    },
    {
      ownerCustomBody: owner.leaseCustomBody,
      terminology: owner.agreementTerminology,
      governingLawNote: owner.agreementGoverningLawNote,
      jurisdictionState: tenant.location.state,
    },
  );

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      leaseAgreementRendered: rendered,
      ...(options?.preserveAcknowledgment
        ? {}
        : { leaseAcknowledgedAt: null, leaseSignatureData: null, leaseSignedName: null }),
    },
  });
}
