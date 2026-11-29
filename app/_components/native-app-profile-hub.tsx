"use client";

import Link from "next/link";
import { tenantInitials } from "@/app/tenants/_components/tenant-ui-shared";
import type { PortalData } from "@/app/portal/_components/tenant-portal";
import { normalizePlan } from "@/lib/plans";

type NativeAppOwnerHubData = {
  ownerName: string;
  ownerEmail: string;
  selectedPlan: string;
  locationCount: number;
  activeTenants: number;
  occupied: number;
  totalSuites: number;
  openInvoices: number;
  overdueInvoices: number;
  monthlyRevenue: number;
};

function ownerInitials(name: string): string {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "?";
  if (p.length === 1) return p[0].slice(0, 2).toUpperCase();
  return (p[0][0] + p[p.length - 1][0]).toUpperCase();
}

export function NativeAppOwnerHub({ data }: { data: NativeAppOwnerHubData }) {
  const planTier = normalizePlan(data.selectedPlan);
  const planLabel =
    planTier === "SCALE" ? "Scale" : planTier === "SOLO" ? "Starter" : planTier ? "Growth" : data.selectedPlan;
  const occPct =
    data.totalSuites > 0 ? Math.round((data.occupied / data.totalSuites) * 100) : 0;

  const actions = [
    { href: "/tenants", label: "Renters" },
    { href: "/invoices", label: "Invoices" },
    { href: "/messages", label: "Messages" },
    { href: "/settings", label: "Settings" },
  ];

  return (
    <section className="native-app-hub native-app-hub--owner" aria-label="Your workspace">
      <div className="native-app-hub__hero">
        <div className="native-app-hub__avatar" aria-hidden>
          {ownerInitials(data.ownerName || data.ownerEmail || "Owner")}
        </div>
        <div className="native-app-hub__hero-text">
          <p className="native-app-hub__kicker">Workspace owner</p>
          <h1 className="native-app-hub__title">{data.ownerName?.trim() || "Your workspace"}</h1>
          <p className="native-app-hub__email">{data.ownerEmail}</p>
          <span className="native-app-hub__plan-pill">{planLabel} plan</span>
        </div>
      </div>
      <div className="native-app-hub__stats" role="list">
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Renters</span>
          <span className="native-app-hub__stat-value">{data.activeTenants}</span>
        </div>
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Open bills</span>
          <span className="native-app-hub__stat-value">{data.openInvoices}</span>
        </div>
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Occupancy</span>
          <span className="native-app-hub__stat-value">{occPct}%</span>
        </div>
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Collected</span>
          <span className="native-app-hub__stat-value">${Number(data.monthlyRevenue).toFixed(0)}</span>
        </div>
      </div>
      {data.overdueInvoices > 0 ? (
        <div className="native-app-hub__alert">
          <span className="native-app-hub__alert-dot" aria-hidden />
          {data.overdueInvoices} overdue invoice{data.overdueInvoices === 1 ? "" : "s"} — tap Invoices to collect.
        </div>
      ) : null}
      <nav className="native-app-hub__actions" aria-label="Quick navigation">
        {actions.map((a) => (
          <Link key={a.href} href={a.href} className="native-app-hub__action">
            {a.label}
          </Link>
        ))}
      </nav>
    </section>
  );
}

export function NativeAppTenantHub({
  data,
  openBalance,
}: {
  data: PortalData;
  openBalance: number;
}) {
  const actions = [
    { href: "/portal/payments", label: "Pay rent" },
    { href: "/portal/account", label: "Profile" },
    { href: "/portal/maintenance", label: "Maintenance" },
    { href: "/portal/documents", label: "Documents" },
  ];

  return (
    <section className="native-app-hub native-app-hub--tenant" aria-label="Your portal home">
      <div className="native-app-hub__hero">
        <div className="native-app-hub__avatar native-app-hub__avatar--tenant" aria-hidden>
          {tenantInitials(data.tenantName)}
        </div>
        <div className="native-app-hub__hero-text">
          <p className="native-app-hub__kicker">Renter portal</p>
          <h1 className="native-app-hub__title">{data.tenantName}</h1>
          <p className="native-app-hub__meta">
            {data.suiteName} · {data.locationName}
          </p>
          {data.tenantEmail ? <p className="native-app-hub__email">{data.tenantEmail}</p> : null}
        </div>
      </div>
      <div className="native-app-hub__stats" role="list">
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Balance due</span>
          <span className={`native-app-hub__stat-value${openBalance > 0 ? " native-app-hub__stat-value--warn" : ""}`}>
            ${openBalance.toFixed(2)}
          </span>
        </div>
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Autopay</span>
          <span className="native-app-hub__stat-value">{data.autoPayEnabled ? "On" : "Off"}</span>
        </div>
        <div className="native-app-hub__stat" role="listitem">
          <span className="native-app-hub__stat-label">Credit</span>
          <span className="native-app-hub__stat-value">${Number(data.accountCreditBalance).toFixed(0)}</span>
        </div>
      </div>
      <nav className="native-app-hub__actions" aria-label="Quick navigation">
        {actions.map((a) => (
          <Link key={a.href} href={a.href} className="native-app-hub__action">
            {a.label}
          </Link>
        ))}
      </nav>
    </section>
  );
}
