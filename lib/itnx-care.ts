/**
 * ITNX Care — tech-support add-on for NXRENT owners.
 * Catalog / copy source of truth until Stripe checkout ships.
 * Package brief: docs/nxrent-itnx-add-on-package.pdf
 */

export const ITNX_CARE = {
  name: "ITNX Care",
  tagline: "Tech support for NXRENT workspaces",
  headline: "Remote and on-site help for the tech that runs your workspace.",
  summary:
    "Keep Wi-Fi, computers, POS/printers, and cameras working — with remote support anywhere in the US and on-site visits when you need someone on the floor.",
  /** Standard monthly rate per workspace location. */
  priceMonthlyUsd: 99,
  /** Founding rate; locked for the first 12 months when enrolled as founding. */
  foundingPriceMonthlyUsd: 89,
  foundingLockMonths: 12,
  billingUnit: "location" as const,
  billingLabel: "per workspace location / month",
  remoteCoverage: "Anywhere in the US",
  remoteIncludes: [
    "Wi-Fi & network troubleshooting",
    "Computers & workstations",
    "POS terminals & receipt printers",
    "Security cameras & NVRs",
  ] as const,
  onsite: {
    michiganVisitUsd: 149,
    michiganLabel: "Michigan — $149 per visit",
    outsideMichigan:
      "Outside Michigan — travel + lodging quoted upfront; available anywhere in the US",
  },
  highlights: [
    "Billed per workspace location",
    "Remote support included nationwide",
    "On-site visits available across the US",
    "Founding rate locked for 12 months",
  ] as const,
  supportHref: "/support",
  supportCta: "Request ITNX Care",
  pricingHref: "/pricing?addon=care#addons",
} as const;

export type ItnxCareCatalog = typeof ITNX_CARE;
