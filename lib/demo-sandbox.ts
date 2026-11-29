import { InvoiceStatus, PaymentMethod, PaymentRecordStatus, TenantStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import {
  getDemoOwner,
  getDemoTenant,
  normalizeDemoMarket,
  type DemoMarket,
} from "@/lib/demo-data";
import { applyInvoiceTax, invoiceTaxCreateFields } from "@/lib/invoice-tax";

export const DEMO_EMAIL_DOMAIN = "@nxrent.demo";
export const DEMO_RETENTION_MS = 2 * 60 * 60 * 1000;

export function isDemoEmail(email: string | null | undefined): boolean {
  return String(email || "").trim().toLowerCase().endsWith(DEMO_EMAIL_DOMAIN);
}

export function isDemoSessionUser(user: {
  email?: string | null;
  salonOwner?: { email?: string | null } | null;
  tenant?: { email?: string | null } | null;
} | null | undefined): boolean {
  if (!user) return false;
  return (
    isDemoEmail(user.email) ||
    isDemoEmail(user.salonOwner?.email) ||
    isDemoEmail(user.tenant?.email)
  );
}

function sandboxStamp() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
}

type CreateDemoSandboxOptions = {
  market?: DemoMarket | string | null;
};

export async function createDemoSandbox(
  role: "owner" | "tenant",
  options: CreateDemoSandboxOptions = {},
) {
  const market = normalizeDemoMarket(options.market);
  const demoOwner = getDemoOwner(market);
  const demoTenant = getDemoTenant(market);
  const stamp = sandboxStamp();
  const marketTag = market === "CA" ? "ca" : "us";
  const ownerEmail = `demo-owner-${marketTag}+${stamp}${DEMO_EMAIL_DOMAIN}`;
  const tenantEmail = `demo-tenant-${marketTag}+${stamp}${DEMO_EMAIL_DOMAIN}`;
  const password = await hashPassword(`Demo-${stamp}-Only`);

  const result = await prisma.$transaction(async (tx) => {
    const ownerUser = await tx.user.create({
      data: {
        email: ownerEmail,
        password,
        name: demoOwner.name,
        role: "OWNER",
        ownerEmailVerifiedAt: new Date(),
        signupStatus: "ACTIVE",
      },
    });

    const owner = await tx.salonOwner.create({
      data: {
        email: ownerEmail,
        name: demoOwner.name,
        userId: ownerUser.id,
        salonName: demoOwner.company,
        selectedPlan: "SCALE",
        country: demoOwner.country,
        currency: demoOwner.currency,
        timeZone: demoOwner.timeZone,
        invoiceTaxRate: demoOwner.invoiceTaxRate,
        invoiceTaxLabel: demoOwner.invoiceTaxLabel,
        foundingDiscountApplied: false,
        foundingDiscountPercent: 0,
        onboardingCompleted: false,
        acceptCashPayments: false,
        acceptSquarePayments: false,
        acceptStripePayments: false,
        acceptStripeAch: false,
        inviteCode: `DEMO${marketTag.toUpperCase()}${stamp.toUpperCase().slice(0, 6)}`,
      },
    });

    const location = await tx.location.create({
      data: {
        ownerId: owner.id,
        name: demoOwner.location,
        city: demoOwner.city,
        state: demoOwner.state,
      },
    });

    // Prisma interactive transactions use a single pg client; concurrent `tx.*` calls
    // inside the same transaction can fail with the pg driver (see Prisma adapter-pg + pg 8.2x).
    const suites = [];
    for (let index = 0; index < demoOwner.totalSuites; index++) {
      suites.push(
        await tx.suite.create({
          data: {
            locationId: location.id,
            name: `Suite ${201 + index}`,
          },
        }),
      );
    }

    const tenantUsers = {
      primary:
        role === "tenant"
          ? await tx.user.create({
              data: {
                email: tenantEmail,
                password,
                name: demoTenant.name,
                role: "TENANT",
              },
            })
          : null,
    };

    const tenantSeed = [
      {
        source: demoOwner.tenants[0],
        suiteId: suites[0].id,
        email: `renter1-${marketTag}+${stamp}${DEMO_EMAIL_DOMAIN}`,
        status: TenantStatus.ACTIVE,
        userId: null as string | null,
      },
      {
        source: demoOwner.tenants[1],
        suiteId: suites[3].id,
        email: role === "tenant" ? tenantEmail : `renter2-${marketTag}+${stamp}${DEMO_EMAIL_DOMAIN}`,
        status: TenantStatus.PAST_DUE,
        userId: tenantUsers.primary?.id ?? null,
      },
      {
        source: demoOwner.tenants[2],
        suiteId: suites[7].id,
        email: `renter3-${marketTag}+${stamp}${DEMO_EMAIL_DOMAIN}`,
        status: TenantStatus.ACTIVE,
        userId: null as string | null,
      },
    ];

    const tenants = [];
    for (const tenant of tenantSeed) {
      const useAch =
        market === "US" && tenant.source.paymentMethod.toUpperCase().includes("ACH");
      tenants.push(
        await tx.tenant.create({
          data: {
            locationId: location.id,
            suiteId: tenant.suiteId,
            userId: tenant.userId,
            name: tenant.source.name,
            email: tenant.email,
            phone: tenant.source.phone,
            monthlyRent: tenant.source.monthlyRent,
            leaseEndsAt: new Date(tenant.source.leaseEndsAt),
            status: tenant.status,
            paymentMethod: useAch ? PaymentMethod.ACH : PaymentMethod.CARD,
            paymentLast4: useAch ? "Demo" : "4242",
            leaseTemplateKey: demoOwner.leaseTemplateKey,
            leaseAgreementRendered:
              tenant.source.name === demoTenant.name
                ? demoTenant.leasePreview
                : demoOwner.leasePreview,
          },
        }),
      );
    }

    for (const payment of demoOwner.payments) {
      const tenant = tenants.find((entry) => entry.name === payment.tenantName);
      if (!tenant) continue;
      const invoiceStatus =
        payment.status === "Settled"
          ? InvoiceStatus.PAID
          : payment.status === "Late"
            ? InvoiceStatus.OVERDUE
            : InvoiceStatus.PENDING;

      const rentSubtotal = payment.rentSubtotal ?? payment.amount;
      const taxFields = invoiceTaxCreateFields(
        applyInvoiceTax(rentSubtotal, {
          invoiceTaxRate: demoOwner.invoiceTaxRate,
          invoiceTaxLabel: demoOwner.invoiceTaxLabel,
        }),
      );

      const useAch = market === "US" && payment.method.toUpperCase().includes("ACH");
      const currencyNote = market === "CA" ? "CAD · " : "";
      const invoice = await tx.invoice.create({
        data: {
          tenantId: tenant.id,
          amount: taxFields.amount,
          rentSubtotal: taxFields.rentSubtotal,
          taxRate: taxFields.taxRate,
          taxAmount: taxFields.taxAmount,
          taxLabel: taxFields.taxLabel,
          status: invoiceStatus,
          dueDate: new Date("2026-04-05T12:00:00.000Z"),
          paidAt: invoiceStatus === InvoiceStatus.PAID ? new Date("2026-04-03T12:00:00.000Z") : null,
          note:
            payment.status === "Settled"
              ? `${currencyNote}Paid via ${useAch ? "ACH" : "Card"} (Demo)`
              : payment.status === "Late"
                ? `${currencyNote}Card (Demo) requires follow-up`
                : `${currencyNote}Pending demo payment`,
        },
      });

      if (invoiceStatus === InvoiceStatus.PAID) {
        await tx.payment.create({
          data: {
            tenantId: tenant.id,
            invoiceId: invoice.id,
            amount: taxFields.amount,
            method: useAch ? PaymentMethod.ACH : PaymentMethod.CARD,
            recordStatus: PaymentRecordStatus.CONFIRMED,
            note: payment.method,
            settledAt: new Date("2026-04-03T12:00:00.000Z"),
          },
        });
      }
    }

    return {
      ownerUserId: ownerUser.id,
      tenantUserId: tenantUsers.primary?.id ?? null,
      market,
    };
  });

  if (role === "tenant") {
    if (!result.tenantUserId) {
      throw new Error("Demo tenant bootstrap failed: renter user was not created.");
    }
    return {
      userId: result.tenantUserId,
      market: result.market,
      /** Live portal (same APIs as production) so sidebar links like /portal work. */
      redirectTo: "/portal",
    };
  }

  return {
    userId: result.ownerUserId,
    market: result.market,
    redirectTo: "/onboarding?demo=1",
  };
}
