import Link from "next/link";
import { ArrowUpRight, BadgeCheck, Compass, Plane } from "lucide-react";
import { canUseBenefitsClub, normalizePlan } from "@/lib/plans";
import { WORKSPACE_PANEL_CLASS } from "@/lib/workspace-ui";

function planLabel(plan: string) {
  const code = normalizePlan(plan);
  if (code === "SOLO") return "Starter";
  if (code === "SCALE") return "Scale";
  return "Growth";
}

const JUMPS = [
  { href: "#benefits-tours", label: "Tours", icon: Compass },
  { href: "#benefits-travel", label: "Travel", icon: Plane },
] as const;

type BenefitsClubStatusCardProps = {
  plan: string;
  context?: "owner" | "renter";
  /** Owner workspace: link to full benefits hub. Renter context: portal benefits. */
  detailsHref?: string;
  detailsLabel?: string;
};

export function BenefitsClubStatusCard({
  plan,
  context = "owner",
  detailsHref,
  detailsLabel = "Open Benefits Center",
}: BenefitsClubStatusCardProps) {
  const hasAccess = canUseBenefitsClub(plan);

  if (!hasAccess) {
    return (
      <div className={`${WORKSPACE_PANEL_CLASS} px-4 py-3.5`}>
        <p className="text-sm font-semibold text-slate-800">Not included on {planLabel(plan)}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Upgrade to Growth or Scale so renters and your team get tours and travel in the portal.
        </p>
        {detailsHref ? (
          <Link
            href={detailsHref}
            className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-800 no-underline hover:text-blue-900"
          >
            View plans
            <ArrowUpRight size={13} aria-hidden />
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 pb-2">
      <nav className="flex flex-wrap items-center gap-1" aria-label="Benefits sections">
        {JUMPS.map((item) => {
          const Icon = item.icon;
          return (
            <a
              key={item.href}
              href={item.href}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-slate-600 no-underline transition hover:bg-slate-100 hover:text-slate-900"
            >
              <Icon size={14} aria-hidden />
              {item.label}
            </a>
          );
        })}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
          <BadgeCheck size={15} className="shrink-0 text-emerald-600" aria-hidden />
          {context === "renter"
            ? `Included with your salon · ${planLabel(plan)}`
            : `Included on ${planLabel(plan)}`}
        </p>
        {detailsHref ? (
          <Link
            href={detailsHref}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 no-underline hover:text-blue-800"
          >
            {detailsLabel}
            <ArrowUpRight size={13} aria-hidden />
          </Link>
        ) : null}
      </div>
    </div>
  );
}
