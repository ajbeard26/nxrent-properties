type DemoTenantStatus = "Paid" | "Late" | "Pending";
export type DemoMarket = "US" | "CA";

type DemoOwnerDataset = {
  market: DemoMarket;
  name: string;
  company: string;
  email: string;
  location: string;
  city: string;
  state: string;
  country: DemoMarket;
  currency: "USD" | "CAD";
  timeZone: string;
  invoiceTaxRate: number;
  invoiceTaxLabel: string | null;
  leaseTemplateKey: string;
  occupiedSuites: number;
  totalSuites: number;
  totalRevenue: number;
  lateAlerts: number;
  moneyPrefix: string;
  tenants: Array<{
    id: string;
    name: string;
    suite: string;
    status: DemoTenantStatus;
    monthlyRent: number;
    paymentMethod: string;
    leaseEndsAt: string;
    phone: string;
  }>;
  payments: Array<{
    id: string;
    tenantName: string;
    amount: number;
    /** Pre-tax rent when tax applies; omit for legacy all-in amount. */
    rentSubtotal?: number;
    method: string;
    status: string;
    paidAt: string;
  }>;
  activity: string[];
  leasePreview: string;
};

type DemoTenantDataset = {
  market: DemoMarket;
  name: string;
  email: string;
  phone: string;
  suite: string;
  location: string;
  monthlyRent: number;
  balanceDue: number;
  openInvoices: number;
  overdueInvoices: number;
  paidToDate: number;
  accountCredit: number;
  savedMethod: string;
  billingSchedule: string;
  payments: Array<{
    id: string;
    label: string;
    amount: number;
    method: string;
    status: string;
    note: string;
  }>;
  leasePreview: string;
};

const demoOwnerUs: DemoOwnerDataset = {
  market: "US",
  name: "Avery Brooks",
  company: "Northline Suites",
  email: "avery@northlinesuites.demo",
  location: "Downtown Atlanta",
  city: "Atlanta",
  state: "GA",
  country: "US",
  currency: "USD",
  timeZone: "America/New_York",
  invoiceTaxRate: 0,
  invoiceTaxLabel: null,
  leaseTemplateKey: "STANDARD_MONTH_TO_MONTH",
  occupiedSuites: 9,
  totalSuites: 12,
  totalRevenue: 12450,
  lateAlerts: 1,
  moneyPrefix: "$",
  tenants: [
    {
      id: "tenant-john",
      name: "John Smith",
      suite: "Suite 201",
      status: "Paid",
      monthlyRent: 1450,
      paymentMethod: "ACH (Demo)",
      leaseEndsAt: "2026-12-31",
      phone: "(404) 555-0181",
    },
    {
      id: "tenant-sarah",
      name: "Sarah Lee",
      suite: "Suite 204",
      status: "Late",
      monthlyRent: 1525,
      paymentMethod: "Card (Demo)",
      leaseEndsAt: "2026-09-30",
      phone: "(404) 555-0198",
    },
    {
      id: "tenant-mike",
      name: "Mike Johnson",
      suite: "Suite 208",
      status: "Pending",
      monthlyRent: 1395,
      paymentMethod: "Card (Demo)",
      leaseEndsAt: "2026-11-15",
      phone: "(404) 555-0157",
    },
  ],
  payments: [
    {
      id: "pay-1",
      tenantName: "John Smith",
      amount: 1450,
      method: "ACH (Demo)",
      status: "Settled",
      paidAt: "Apr 3, 2026",
    },
    {
      id: "pay-2",
      tenantName: "Sarah Lee",
      amount: 1525,
      method: "Card (Demo)",
      status: "Late",
      paidAt: "Due Apr 5, 2026",
    },
    {
      id: "pay-3",
      tenantName: "Mike Johnson",
      amount: 1395,
      method: "Card (Demo)",
      status: "Pending",
      paidAt: "Processing demo payment",
    },
  ],
  activity: [
    "Late payment alert triggered for Sarah Lee",
    "ACH payment settled for John Smith",
    "Lease reminder sent for Mike Johnson",
    "Demo payment gateway disabled for this workspace",
  ],
  leasePreview: `NXRENT DEMO LEASE

Tenant: {{tenantName}} -> Sarah Lee
Suite: {{suiteName}} -> Suite 204
Monthly Rent: {{monthlyRent}} -> $1,525.00
Lease Start: {{leaseStart}} -> January 1, 2026
Lease End: {{leaseEnd}} -> September 30, 2026
Security Deposit: {{securityDeposit}} -> $750.00
Payment Method: {{paymentMethod}} -> Card (Demo)

This lease preview shows how your merge tags render in a live workspace. In demo mode, document edits and signatures are disabled.`,
};

const demoTenantUs: DemoTenantDataset = {
  market: "US",
  name: "Sarah Lee",
  email: "sarah.lee@tenant.demo",
  phone: "(404) 555-0198",
  suite: "Suite 204",
  location: "Downtown Atlanta",
  monthlyRent: 1525,
  balanceDue: 1525,
  openInvoices: 1,
  overdueInvoices: 1,
  paidToDate: 1450,
  accountCredit: 125,
  savedMethod: "Card (Demo) | 4242",
  billingSchedule: "1st of every month",
  payments: [
    {
      id: "tenant-pay-1",
      label: "March rent",
      amount: 1450,
      method: "ACH (Demo)",
      status: "Paid",
      note: "Paid via ACH (Demo)",
    },
    {
      id: "tenant-pay-2",
      label: "April rent",
      amount: 1525,
      method: "Card (Demo)",
      status: "Late",
      note: "Card (Demo) requires owner follow-up in this walkthrough.",
    },
  ],
  leasePreview: `LEASE SUMMARY

Tenant Name: Sarah Lee
Rendered From: {{tenantName}}
Monthly Rent: $1,525.00
Rendered From: {{monthlyRent}}
Suite: Suite 204
Term Ends: September 30, 2026

This is a realistic sample agreement preview for demo visitors. Real signatures, payment collection, and profile changes are disabled in Demo Mode.`,
};

/** Ontario-style Canada demo: CAD rent, HST on invoices, card-only (no ACH). */
export const demoOwnerCa: DemoOwnerDataset = {
  market: "CA",
  name: "Jordan Nguyen",
  company: "Harbourline Suites",
  email: "jordan@harbourlinesuites.demo",
  location: "Queen West Studio",
  city: "Toronto",
  state: "ON",
  country: "CA",
  currency: "CAD",
  timeZone: "America/Toronto",
  invoiceTaxRate: 13,
  invoiceTaxLabel: "HST",
  leaseTemplateKey: "ONTARIO_BOOTH",
  occupiedSuites: 9,
  totalSuites: 12,
  totalRevenue: 16840,
  lateAlerts: 1,
  moneyPrefix: "CA$",
  tenants: [
    {
      id: "tenant-john",
      name: "Alex Morgan",
      suite: "Suite 201",
      status: "Paid",
      monthlyRent: 1650,
      paymentMethod: "Card (Demo)",
      leaseEndsAt: "2026-12-31",
      phone: "(416) 555-0142",
    },
    {
      id: "tenant-sarah",
      name: "Priya Sharma",
      suite: "Suite 204",
      status: "Late",
      monthlyRent: 1725,
      paymentMethod: "Card (Demo)",
      leaseEndsAt: "2026-09-30",
      phone: "(416) 555-0188",
    },
    {
      id: "tenant-mike",
      name: "Chris Walsh",
      suite: "Suite 208",
      status: "Pending",
      monthlyRent: 1595,
      paymentMethod: "Card (Demo)",
      leaseEndsAt: "2026-11-15",
      phone: "(647) 555-0164",
    },
  ],
  payments: [
    {
      id: "pay-1",
      tenantName: "Alex Morgan",
      // 1650 + 13% HST
      rentSubtotal: 1650,
      amount: 1864.5,
      method: "Card (Demo)",
      status: "Settled",
      paidAt: "Apr 3, 2026",
    },
    {
      id: "pay-2",
      tenantName: "Priya Sharma",
      rentSubtotal: 1725,
      amount: 1949.25,
      method: "Card (Demo)",
      status: "Late",
      paidAt: "Due Apr 5, 2026",
    },
    {
      id: "pay-3",
      tenantName: "Chris Walsh",
      rentSubtotal: 1595,
      amount: 1802.35,
      method: "Card (Demo)",
      status: "Pending",
      paidAt: "Processing demo payment",
    },
  ],
  activity: [
    "Late payment alert triggered for Priya Sharma",
    "CAD card payment settled for Alex Morgan (incl. HST)",
    "Lease reminder sent for Chris Walsh",
    "ACH disabled — Canadian demo uses card collection only",
  ],
  leasePreview: `NXRENT CANADA DEMO LEASE (ONTARIO)

Tenant: {{tenantName}} -> Priya Sharma
Suite: {{suiteName}} -> Suite 204
Monthly Rent: {{monthlyRent}} -> CA$1,725.00
HST (13%): applied on invoices
Lease Start: {{leaseStart}} -> January 1, 2026
Lease End: {{leaseEnd}} -> September 30, 2026
Security Deposit: {{securityDeposit}} -> CA$850.00
Payment Method: {{paymentMethod}} -> Card (Demo)

Canadian demo workspace: renter currency CAD, province ON, HST enabled. Bank debit (ACH) is US-only. Document edits and signatures stay locked in Demo Mode.`,
};

export const demoTenantCa: DemoTenantDataset = {
  market: "CA",
  name: "Priya Sharma",
  email: "priya.sharma@tenant.demo",
  phone: "(416) 555-0188",
  suite: "Suite 204",
  location: "Queen West Studio · Toronto, ON",
  monthlyRent: 1725,
  balanceDue: 1949.25,
  openInvoices: 1,
  overdueInvoices: 1,
  paidToDate: 1864.5,
  accountCredit: 125,
  savedMethod: "Card (Demo) | 4242",
  billingSchedule: "1st of every month",
  payments: [
    {
      id: "tenant-pay-1",
      label: "March rent + HST",
      amount: 1864.5,
      method: "Card (Demo)",
      status: "Paid",
      note: "Paid via Card (Demo) in CAD",
    },
    {
      id: "tenant-pay-2",
      label: "April rent + HST",
      amount: 1949.25,
      method: "Card (Demo)",
      status: "Late",
      note: "Card (Demo) requires owner follow-up in this walkthrough.",
    },
  ],
  leasePreview: `LEASE SUMMARY — CANADA DEMO

Tenant Name: Priya Sharma
Rendered From: {{tenantName}}
Monthly Rent: CA$1,725.00 (+ HST on invoice)
Rendered From: {{monthlyRent}}
Suite: Suite 204 · Toronto, ON
Term Ends: September 30, 2026

This is a realistic Canadian sample agreement preview. Real signatures, payment collection, and profile changes are disabled in Demo Mode.`,
};

export function normalizeDemoMarket(raw: string | null | undefined): DemoMarket {
  const v = String(raw || "")
    .trim()
    .toUpperCase();
  if (v === "CA" || v === "CANADA" || v === "CAD") return "CA";
  return "US";
}

export function getDemoOwner(market: DemoMarket = "US"): DemoOwnerDataset {
  return market === "CA" ? demoOwnerCa : demoOwnerUs;
}

export function getDemoTenant(market: DemoMarket = "US"): DemoTenantDataset {
  return market === "CA" ? demoTenantCa : demoTenantUs;
}

export function formatDemoMoney(amount: number, market: DemoMarket = "US"): string {
  const code = market === "CA" ? "CAD" : "USD";
  try {
    return amount.toLocaleString(market === "CA" ? "en-CA" : "en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    });
  } catch {
    return `${market === "CA" ? "CA$" : "$"}${amount.toLocaleString()}`;
  }
}
