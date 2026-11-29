import { prisma } from "@/lib/prisma";
import { billingCadencePlain } from "@/lib/billing-cadence-label";
import type { AgreementMergeContext } from "@/lib/agreements/merge-tags";
import { buildPublicLocationLines } from "@/lib/location-display";

function money(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}

function day(d: Date | null | undefined) {
  if (!d) return "";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

/** Build merge-tag values from owner + optional tenant/suite/property-lease records. */
export async function resolveAgreementMergeContext(options: {
  ownerId: string;
  tenantId?: string | null;
  suiteId?: string | null;
  locationId?: string | null;
  propertyLeaseId?: string | null;
}): Promise<AgreementMergeContext> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: options.ownerId },
    select: {
      salonName: true,
      name: true,
      leaseLandlordDisplayName: true,
      defaultMapLocationId: true,
    },
  });

  if (options.propertyLeaseId) {
    const lease = await prisma.propertyLease.findFirst({
      where: { id: options.propertyLeaseId, ownerId: options.ownerId },
      select: {
        startDate: true,
        endDate: true,
        agreedRentCents: true,
        property: {
          select: {
            name: true,
            addressLine1: true,
            addressLine2: true,
            city: true,
            state: true,
            postalCode: true,
          },
        },
        unit: { select: { name: true } },
        tenants: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: {
            isPrimary: true,
            tenant: { select: { name: true, email: true, phone: true } },
          },
        },
      },
    });

    const primary = lease?.tenants.find((t) => t.isPrimary)?.tenant || lease?.tenants[0]?.tenant || null;
    const addressParts = [
      lease?.property.addressLine1,
      lease?.property.addressLine2,
      [lease?.property.city, lease?.property.state].filter(Boolean).join(", "),
      lease?.property.postalCode,
    ].filter((part) => Boolean(part && String(part).trim()));

    return {
      salon_name: lease?.property.name?.trim() || owner?.salonName?.trim() || owner?.name?.trim() || "",
      salon_address: addressParts.join(", "),
      owner_name: owner?.leaseLandlordDisplayName?.trim() || owner?.name?.trim() || "",
      renter_name: primary?.name?.trim() || "",
      renter_email: primary?.email?.trim() || "",
      renter_phone: primary?.phone?.trim() || "",
      suite_number: lease?.unit.name?.trim() || "",
      rental_amount: lease ? money(lease.agreedRentCents / 100) : "",
      payment_frequency: "Monthly",
      security_deposit: "",
      agreement_start_date: lease ? day(lease.startDate) : "",
      agreement_end_date: lease ? day(lease.endDate) : "",
      signature_date: day(new Date()),
    };
  }

  const locationId =
    options.locationId ||
    (options.suiteId
      ? (
          await prisma.suite.findFirst({
            where: { id: options.suiteId, location: { ownerId: options.ownerId } },
            select: { locationId: true },
          })
        )?.locationId
      : null) ||
    owner?.defaultMapLocationId ||
    null;

  const [location, tenant, suite] = await Promise.all([
    locationId
      ? prisma.location.findFirst({
          where: { id: locationId, ownerId: options.ownerId },
          select: { name: true, address: true, city: true, state: true, zipCode: true },
        })
      : Promise.resolve(null),
    options.tenantId
      ? prisma.tenant.findFirst({
          where: { id: options.tenantId, location: { ownerId: options.ownerId } },
          select: {
            name: true,
            email: true,
            phone: true,
            monthlyRent: true,
            billingCadence: true,
            securityDepositAmount: true,
            leaseStartsAt: true,
            leaseEndsAt: true,
            suite: { select: { id: true, name: true } },
            locationId: true,
          },
        })
      : Promise.resolve(null),
    options.suiteId
      ? prisma.suite.findFirst({
          where: { id: options.suiteId, location: { ownerId: options.ownerId } },
          select: { name: true },
        })
      : Promise.resolve(null),
  ]);

  const addressLines = location ? buildPublicLocationLines(location) : [];
  const suiteName = suite?.name || tenant?.suite?.name || "";

  return {
    salon_name: owner?.salonName?.trim() || owner?.name?.trim() || "",
    salon_address: addressLines.join(", "),
    owner_name: owner?.leaseLandlordDisplayName?.trim() || owner?.name?.trim() || "",
    renter_name: tenant?.name?.trim() || "",
    renter_email: tenant?.email?.trim() || "",
    renter_phone: tenant?.phone?.trim() || "",
    suite_number: suiteName,
    rental_amount: tenant ? money(tenant.monthlyRent) : "",
    payment_frequency: tenant ? billingCadencePlain(tenant.billingCadence, null) : "",
    security_deposit: tenant ? money(tenant.securityDepositAmount) : "",
    agreement_start_date: tenant ? day(tenant.leaseStartsAt) : "",
    agreement_end_date: tenant ? day(tenant.leaseEndsAt) : "",
    signature_date: day(new Date()),
  };
}
