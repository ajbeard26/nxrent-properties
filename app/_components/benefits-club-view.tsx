"use client";

import Link from "next/link";
import { ArrowUpRight, Hotel } from "lucide-react";
import { PlanFeatureGate } from "@/app/_components/plan-feature-gate";
import { BenefitsClubStatusCard } from "@/app/_components/benefits-club-status-card";
import { TripTravelPanel } from "@/app/_components/trip-travel-panel";
import { ViatorToursPanel } from "@/app/_components/viator-tours-panel";
import type { BenefitPerk } from "@/lib/benefits-club-catalog";
import type { BenefitPartnerCard } from "@/lib/benefits-partner-card";
import { logBenefitClick } from "@/lib/benefits-click-client";
import { canUseBenefitsClub } from "@/lib/plans";
import {
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
} from "@/lib/workspace-ui";

function PerkSkeleton() {
  return (
    <div className="w-full min-w-0 space-y-4">
      <div className="h-11 animate-pulse rounded-xl border border-slate-200/80 bg-white" />
      <div className="h-[420px] animate-pulse rounded-2xl border border-slate-200/80 bg-white" />
      <div className="h-56 animate-pulse rounded-2xl border border-slate-200/80 bg-white" />
    </div>
  );
}

type BenefitsClubViewProps = {
  variant: "owner" | "renter";
  perks: BenefitPerk[];
  plan: string;
  loading?: boolean;
  workspaceName?: string | null;
  city?: string | null;
  partner?: BenefitPartnerCard | null;
};

export function BenefitsClubView({
  variant,
  perks: _perks,
  plan,
  loading = false,
  workspaceName,
  city,
  partner,
}: BenefitsClubViewProps) {
  const hasAccess = canUseBenefitsClub(plan);
  const viatorApiPath =
    variant === "owner" ? "/api/benefits/viator/search" : "/api/portal/benefits/viator/search";
  const tripConfigApiPath =
    variant === "owner" ? "/api/benefits/trip/config" : "/api/portal/benefits/trip/config";

  const ownerGateBullets = [
    "Viator tours and Trip.com travel with member pricing",
    "Hotels, flights, trains, and cars",
    "Available to you and your renters on Growth & Scale",
  ];

  const renterGateBullets = [
    "Browse Viator tours near popular US destinations",
    "Trip.com hotels, flights, trains, and cars",
    "Available when your workspace is on Growth or Scale",
  ];

  if (loading) {
    return <PerkSkeleton />;
  }

  if (!hasAccess) {
    if (variant === "owner") {
      return (
        <div className="mx-auto w-full max-w-2xl pt-2">
          <PlanFeatureGate
            badge="GROWTH+"
            title="NXRent Benefits Center"
            description="Upgrade to Growth or Scale to unlock tours and travel for your team and renters."
            bullets={ownerGateBullets}
            ctaHref="/pricing"
            ctaLabel="Upgrade to Growth →"
          />
        </div>
      );
    }

    return (
      <div className="mx-auto w-full max-w-lg pt-2">
        <div className={`${WORKSPACE_PANEL_PAD_CLASS} max-w-lg`}>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Not on your workspace plan
          </p>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">Benefits Center isn&apos;t active yet</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {workspaceName ? `${workspaceName} is on Starter` : "Your salon is on Starter"}. Ask the owner
            about upgrading to Growth or Scale for member benefits.
          </p>
          <ul className="mt-4 space-y-2 text-sm text-slate-600">
            {renterGateBullets.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
          <Link href="/portal" className={`mt-5 ${WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS} no-underline`}>
            Back to overview
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-4 pb-2">
      {variant === "owner" ? <BenefitsClubStatusCard plan={plan} context={variant} /> : null}

      <div id="benefits-tours" className="scroll-mt-20">
        <ViatorToursPanel apiPath={viatorApiPath} embedded defaultCity={city} clickVariant={variant} />
      </div>

      {partner?.href ? (
        <div id="benefits-partner" className="scroll-mt-20">
          <a
            href={partner.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => logBenefitClick(variant, { target: "trip-hotels", city: partner.city })}
            className="group grid max-w-sm overflow-hidden rounded-[12px] border border-slate-200/80 bg-white no-underline shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-200"
          >
            <span className="flex aspect-[16/10] items-center justify-center bg-blue-50 text-blue-600">
              <Hotel size={28} strokeWidth={1.75} aria-hidden />
            </span>
            <span className="flex flex-col px-3.5 pb-3.5 pt-3">
              <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">{partner.provider}</span>
              <span className="mt-1 text-[13px] font-semibold leading-snug text-slate-900 group-hover:text-blue-700">
                {partner.headline}
              </span>
              <span className="mt-1 text-[12px] leading-relaxed text-slate-500">{partner.description}</span>
              <span className="mt-3 inline-flex items-center gap-0.5 text-[12px] font-semibold text-blue-600">
                Search
                <ArrowUpRight size={13} aria-hidden />
              </span>
            </span>
          </a>
        </div>
      ) : null}

      <div id="benefits-travel" className="scroll-mt-20">
        <TripTravelPanel
          configApiPath={tripConfigApiPath}
          embedded
          defaultCity={city}
          clickVariant={variant}
        />
      </div>

      {variant === "owner" ? (
        <p className="text-center text-xs text-slate-500 sm:text-left sm:text-sm">
          Partnership ideas?{" "}
          <Link href="/support" className="font-semibold text-slate-700 no-underline hover:text-slate-900">
            Contact support
          </Link>
        </p>
      ) : null}
    </div>
  );
}
