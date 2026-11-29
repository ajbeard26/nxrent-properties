import {
  InvoiceStatus,
  PaymentMethod,
  PaymentRecordStatus,
  TenantStatus,
  WaitlistStatus,
  WorkOrderPriority,
  WorkOrderStatus,
  type Prisma,
} from "@/generated/prisma/client";
import { applyInvoiceTax, invoiceTaxCreateFields } from "@/lib/invoice-tax";

/** Live demo preview window (same length as legacy open demos). */
export const SANDBOX_RETENTION_MS = 2 * 60 * 60 * 1000;
export const GLOW_SALON_NAME = "Glow Suites";
export const GLOW_LOCATION_NAME = "Glow Suites · Main Floor";

export type GlowSeedIds = {
  locationId: string;
  suiteIds: string[];
  tenantIds: string[];
  invoiceIds: string[];
  workOrderIds: string[];
  waitlistIds: string[];
  messageIds: string[];
  documentIds: string[];
  agreementIds: string[];
};

type Tx = Prisma.TransactionClient;

function daysFromNow(days: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function daysAgo(days: number): Date {
  return daysFromNow(-days);
}

const SUITES = [
  { name: "Suite 101", kind: "Hair studio", rent: 850, occupied: true, renter: "Maya Chen" },
  { name: "Suite 102", kind: "Nail bar", rent: 700, occupied: true, renter: "Sofia Reyes" },
  { name: "Suite 103", kind: "Lash & brow", rent: 650, occupied: true, renter: "Jasmine Lee" },
  { name: "Suite 104", kind: "Esthetics", rent: 800, occupied: false, renter: null },
  { name: "Suite 105", kind: "Barber", rent: 750, occupied: true, renter: "Marcus Bell", lateDays: 5 },
  { name: "Suite 106", kind: "Massage", rent: 900, occupied: false, renter: null },
] as const;

/**
 * Seed Glow Suites sample data into an existing owner + empty location.
 * Returns ids for optional wipe-on-convert.
 */
export async function seedGlowSuitesSample(
  tx: Tx,
  input: {
    ownerId: string;
    locationId: string;
    currency?: "USD" | "CAD";
    invoiceTaxRate?: number;
    invoiceTaxLabel?: string | null;
  },
): Promise<GlowSeedIds> {
  const taxCfg = {
    invoiceTaxRate: input.invoiceTaxRate ?? 0,
    invoiceTaxLabel: input.invoiceTaxLabel ?? null,
  };
  const currencyNote = input.currency === "CAD" ? "CAD · " : "";

  const suiteIds: string[] = [];
  for (const row of SUITES) {
    const suite = await tx.suite.create({
      data: {
        locationId: input.locationId,
        name: row.name,
        publicListingEnabled: !row.occupied,
        publicListingStatus: row.occupied ? "WAITLIST" : "AVAILABLE",
        publicListingPrice: row.rent,
        publicListingNote: row.kind,
      },
    });
    suiteIds.push(suite.id);
  }

  const renters = [
    {
      name: "Maya Chen",
      email: "maya.chen@glow-demo.nxrent.example",
      phone: "5552010101",
      suiteIndex: 0,
      rent: 850,
      autoPay: true,
      status: TenantStatus.ACTIVE,
      leaseEndsAt: daysFromNow(30),
      specialty: "COSMETOLOGIST",
    },
    {
      name: "Sofia Reyes",
      email: "sofia.reyes@glow-demo.nxrent.example",
      phone: "5552010102",
      suiteIndex: 1,
      rent: 700,
      autoPay: true,
      status: TenantStatus.ACTIVE,
      leaseEndsAt: daysFromNow(120),
      specialty: "NAIL_TECHNICIAN",
    },
    {
      name: "Jasmine Lee",
      email: "jasmine.lee@glow-demo.nxrent.example",
      phone: "5552010103",
      suiteIndex: 2,
      rent: 650,
      autoPay: false,
      status: TenantStatus.ACTIVE,
      leaseEndsAt: daysFromNow(90),
      specialty: "ESTHETICIAN",
    },
    {
      name: "Marcus Bell",
      email: "marcus.bell@glow-demo.nxrent.example",
      phone: "5552010105",
      suiteIndex: 4,
      rent: 750,
      autoPay: false,
      status: TenantStatus.PAST_DUE,
      leaseEndsAt: daysFromNow(60),
      specialty: "BARBER",
    },
  ] as const;

  const tenantIds: string[] = [];
  const tenantsByName = new Map<string, { id: string; rent: number }>();
  for (const r of renters) {
    const tenant = await tx.tenant.create({
      data: {
        locationId: input.locationId,
        suiteId: suiteIds[r.suiteIndex],
        name: r.name,
        email: r.email,
        phone: r.phone,
        monthlyRent: r.rent,
        status: r.status,
        autoPayEnabled: r.autoPay,
        paymentMethod: PaymentMethod.CARD,
        paymentLast4: "4242",
        specialty: r.specialty,
        leaseStartsAt: daysAgo(180),
        leaseEndsAt: r.leaseEndsAt,
        moveInDate: daysAgo(180),
        leaseTemplateKey: "STANDARD_SUITE",
        leaseAgreementRendered:
          `DEMO LEASE — ${r.name} rents ${SUITES[r.suiteIndex].name} at Glow Suites for $${r.rent}/mo. Ready to e-sign.`,
        leadSource: "SANDBOX_SAMPLE",
      },
    });
    tenantIds.push(tenant.id);
    tenantsByName.set(r.name, { id: tenant.id, rent: r.rent });
  }

  const maya = tenantsByName.get("Maya Chen")!;
  const sofia = tenantsByName.get("Sofia Reyes")!;
  const jasmine = tenantsByName.get("Jasmine Lee")!;
  const marcus = tenantsByName.get("Marcus Bell")!;

  const invoiceIds: string[] = [];

  async function createInvoice(opts: {
    tenantId: string;
    rent: number;
    status: InvoiceStatus;
    dueDate: Date;
    paidAt?: Date | null;
    note: string;
  }) {
    const taxFields = invoiceTaxCreateFields(applyInvoiceTax(opts.rent, taxCfg));
    const invoice = await tx.invoice.create({
      data: {
        tenantId: opts.tenantId,
        amount: taxFields.amount,
        rentSubtotal: taxFields.rentSubtotal,
        taxRate: taxFields.taxRate,
        taxAmount: taxFields.taxAmount,
        taxLabel: taxFields.taxLabel,
        status: opts.status,
        dueDate: opts.dueDate,
        paidAt: opts.paidAt ?? null,
        note: `${currencyNote}${opts.note}`,
      },
    });
    invoiceIds.push(invoice.id);
    if (opts.status === InvoiceStatus.PAID) {
      await tx.payment.create({
        data: {
          tenantId: opts.tenantId,
          invoiceId: invoice.id,
          amount: taxFields.amount,
          method: PaymentMethod.CARD,
          recordStatus: PaymentRecordStatus.CONFIRMED,
          note: "Sandbox sample · Card",
          settledAt: opts.paidAt ?? new Date(),
        },
      });
    }
    return invoice;
  }

  // One overdue (Marcus), two paid (Maya + Sofia), one upcoming (Jasmine)
  await createInvoice({
    tenantId: marcus.id,
    rent: marcus.rent,
    status: InvoiceStatus.OVERDUE,
    dueDate: daysAgo(5),
    note: "Overdue rent · sample late fee candidate",
  });
  await createInvoice({
    tenantId: maya.id,
    rent: maya.rent,
    status: InvoiceStatus.PAID,
    dueDate: daysAgo(12),
    paidAt: daysAgo(10),
    note: "Paid via Autopay (Demo)",
  });
  await createInvoice({
    tenantId: sofia.id,
    rent: sofia.rent,
    status: InvoiceStatus.PAID,
    dueDate: daysAgo(8),
    paidAt: daysAgo(7),
    note: "Paid via Autopay (Demo)",
  });
  await createInvoice({
    tenantId: jasmine.id,
    rent: jasmine.rent,
    status: InvoiceStatus.PENDING,
    dueDate: daysFromNow(5),
    note: "Upcoming rent",
  });

  // COI expiring next week for Sofia
  const coiDoc = await tx.tenantDocument.create({
    data: {
      tenantId: sofia.id,
      label: "Certificate of Insurance",
      fileName: "sofia-reyes-coi.pdf",
      mimeType: "application/pdf",
      sizeBytes: 12000,
      visibleInPortal: true,
      expiresAt: daysFromNow(6),
      docCategory: "INSURANCE",
    },
  });

  // License for Maya (current)
  const licenseDoc = await tx.tenantDocument.create({
    data: {
      tenantId: maya.id,
      label: "Cosmetology license",
      fileName: "maya-chen-license.pdf",
      mimeType: "application/pdf",
      sizeBytes: 8000,
      visibleInPortal: true,
      expiresAt: daysFromNow(200),
      docCategory: "LICENSE",
    },
  });

  // Work orders: open leaky faucet 102, one completed
  const openWo = await tx.workOrder.create({
    data: {
      ownerId: input.ownerId,
      tenantId: sofia.id,
      title: "Leaky faucet",
      description: "Hot water drip under the nail bar sink in Suite 102.",
      status: WorkOrderStatus.OPEN,
      priority: WorkOrderPriority.MEDIUM,
      dueDate: daysFromNow(2),
    },
  });
  const doneWo = await tx.workOrder.create({
    data: {
      ownerId: input.ownerId,
      tenantId: maya.id,
      title: "Replace salon chair caster",
      description: "Front-left caster stuck on Maya's chair.",
      status: WorkOrderStatus.COMPLETED,
      priority: WorkOrderPriority.LOW,
      resolution: "Replaced caster. Closed.",
      dueDate: daysAgo(3),
    },
  });

  // Waitlist for Suite 106 (massage) — 2 people
  const wl1 = await tx.waitlistEntry.create({
    data: {
      ownerId: input.ownerId,
      name: "Priya Nair",
      email: "priya.nair@glow-demo.nxrent.example",
      phone: "5553010106",
      suitePreference: "Suite 106 · Massage",
      notes: "Wants private massage suite starting next month.",
      status: WaitlistStatus.WAITING,
      leadSource: "SANDBOX_SAMPLE",
      desiredStart: daysFromNow(30),
    },
  });
  const wl2 = await tx.waitlistEntry.create({
    data: {
      ownerId: input.ownerId,
      name: "Chris Alvarez",
      email: "chris.alvarez@glow-demo.nxrent.example",
      phone: "5553010107",
      suitePreference: "Suite 106 · Massage",
      notes: "Flexible on start date.",
      status: WaitlistStatus.WAITING,
      leadSource: "SANDBOX_SAMPLE",
      desiredStart: daysFromNow(45),
    },
  });

  // Messages: rent question + maintenance
  const msgRent = await tx.message.create({
    data: {
      ownerId: input.ownerId,
      tenantId: marcus.id,
      senderRole: "TENANT",
      body: "Hey — can I split this month's rent? I'm five days late and want to catch up.",
      channel: "IN_APP",
    },
  });
  const msgRentReply = await tx.message.create({
    data: {
      ownerId: input.ownerId,
      tenantId: marcus.id,
      senderRole: "OWNER",
      body: "We can set a short payment plan. Open Billing → Marcus and send a reminder when you're ready.",
      channel: "IN_APP",
    },
  });
  const msgMaint = await tx.message.create({
    data: {
      ownerId: input.ownerId,
      tenantId: sofia.id,
      senderRole: "TENANT",
      body: "The faucet under my nail bar is dripping again — I opened a work order.",
      channel: "IN_APP",
      workOrderId: openWo.id,
    },
  });
  const msgMaintReply = await tx.message.create({
    data: {
      ownerId: input.ownerId,
      tenantId: sofia.id,
      senderRole: "OWNER",
      body: "Got it — we'll approve and assign that work order from the Work orders hub.",
      channel: "IN_APP",
      workOrderId: openWo.id,
    },
  });

  await tx.messageThreadState.create({
    data: { ownerId: input.ownerId, tenantId: marcus.id },
  });
  await tx.messageThreadState.create({
    data: { ownerId: input.ownerId, tenantId: sofia.id },
  });

  // Lease ready to e-sign (Maya)
  const agreement = await tx.agreementDocument.create({
    data: {
      ownerId: input.ownerId,
      tenantId: maya.id,
      locationId: input.locationId,
      suiteId: suiteIds[0],
      title: "Suite 101 lease — Maya Chen",
      agreementType: "LEASE",
      status: "AWAITING",
      sentAt: daysAgo(1),
      expiresAt: daysFromNow(14),
      issuedSnapshot: {
        salonName: GLOW_SALON_NAME,
        suiteName: "Suite 101",
        monthlyRent: 850,
        sandbox: true,
      },
    },
  });
  await tx.agreementDocumentVersion.create({
    data: {
      documentId: agreement.id,
      version: 1,
      bodyHtml: `<p>This is a sample Glow Suites lease for <strong>Maya Chen</strong> (Suite 101) at $850/mo. Ready to e-sign in Agreements.</p>`,
    },
  });
  await tx.agreementRecipient.create({
    data: {
      documentId: agreement.id,
      tenantId: maya.id,
      role: "RENTER",
      status: "PENDING",
      name: "Maya Chen",
      email: "maya.chen@glow-demo.nxrent.example",
      signOrder: 1,
    },
  });

  return {
    locationId: input.locationId,
    suiteIds,
    tenantIds,
    invoiceIds,
    workOrderIds: [openWo.id, doneWo.id],
    waitlistIds: [wl1.id, wl2.id],
    messageIds: [msgRent.id, msgRentReply.id, msgMaint.id, msgMaintReply.id],
    documentIds: [coiDoc.id, licenseDoc.id],
    agreementIds: [agreement.id],
  };
}

/** Delete sample entities tagged in sandboxSampleMeta (best-effort). */
export async function wipeGlowSampleData(
  tx: Tx,
  meta: Partial<GlowSeedIds> | null | undefined,
): Promise<void> {
  if (!meta) return;
  const agreementIds = meta.agreementIds ?? [];
  if (agreementIds.length) {
    await tx.agreementDocument.deleteMany({ where: { id: { in: agreementIds } } });
  }
  const messageIds = meta.messageIds ?? [];
  if (messageIds.length) {
    await tx.message.deleteMany({ where: { id: { in: messageIds } } });
  }
  const workOrderIds = meta.workOrderIds ?? [];
  if (workOrderIds.length) {
    await tx.workOrder.deleteMany({ where: { id: { in: workOrderIds } } });
  }
  const waitlistIds = meta.waitlistIds ?? [];
  if (waitlistIds.length) {
    await tx.waitlistEntry.deleteMany({ where: { id: { in: waitlistIds } } });
  }
  const documentIds = meta.documentIds ?? [];
  if (documentIds.length) {
    await tx.tenantDocument.deleteMany({ where: { id: { in: documentIds } } });
  }
  const tenantIds = meta.tenantIds ?? [];
  if (tenantIds.length) {
    await tx.payment.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await tx.invoice.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await tx.messageThreadState.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await tx.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  }
  const suiteIds = meta.suiteIds ?? [];
  if (suiteIds.length) {
    await tx.suite.deleteMany({ where: { id: { in: suiteIds } } });
  }
}
