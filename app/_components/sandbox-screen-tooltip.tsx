"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const TIPS: Record<string, string> = {
  "/dashboard": "Start here — occupancy, rent collected, overdue, and expiring leases at a glance.",
  "/suites": "Suite map: occupied vs vacant. Open a vacant suite to see waitlist demand.",
  "/renters": "Renter roster with license/COI badges. Marcus is late — try a reminder.",
  "/collections": "Billing hub: overdue, paid, upcoming, and autopay. Collect a test payment here.",
  "/agreements": "One lease is waiting for e-sign — open it like a real renewal.",
  "/work-orders": "Approve the leaky faucet work order on Suite 102.",
  "/messages": "Rent question and maintenance threads are ready to reply.",
  "/waitlist": "Two prospects waiting for the massage suite.",
  "/reports": "Per-suite revenue preview (Growth+).",
};

function tipForPath(pathname: string): { screen: string; text: string } | null {
  const path = pathname.replace(/\/$/, "") || "/";
  for (const [prefix, text] of Object.entries(TIPS)) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return { screen: prefix, text };
    }
  }
  return null;
}

export function SandboxScreenTooltip({
  active,
  seen,
}: {
  active: boolean;
  seen: string[] | null | undefined;
}) {
  const pathname = usePathname() || "";
  const [dismissed, setDismissed] = useState(false);
  const tip = tipForPath(pathname);
  const already = tip && Array.isArray(seen) ? seen.includes(tip.screen) : false;

  useEffect(() => {
    setDismissed(false);
  }, [pathname]);

  useEffect(() => {
    if (!active || !tip || already) return;
    void fetch("/api/sandbox/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tooltipScreen: tip.screen }),
    }).catch(() => {});
    if (tip.screen === "/collections") {
      // renewal alert counts when they open collections or dashboard renewals
    }
    if (tip.screen === "/dashboard" || tip.screen === "/renters") {
      void fetch("/api/sandbox/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tryKey: "renewalAlert" }),
      }).catch(() => {});
    }
  }, [active, tip, already]);

  if (!active || !tip || already || dismissed) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] max-w-xs rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Try this</p>
      <p className="mt-1 text-[13px] leading-snug text-slate-800">{tip.text}</p>
      <button
        type="button"
        className="mt-2 text-[12px] font-semibold text-blue-700"
        onClick={() => setDismissed(true)}
      >
        Got it
      </button>
    </div>
  );
}
