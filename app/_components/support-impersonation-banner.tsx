"use client";

import { Eye, LogOut, ShieldCheck } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type Props = {
  targetName: string;
  targetType: "OWNER" | "RENTER";
  actorEmail: string;
  reason: string;
  expiresAt: string;
};

function remainingLabel(expiresAt: string, now: number): string {
  const minutes = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60_000));
  if (minutes <= 0) return "Expired";
  return `${minutes} min remaining`;
}

export function SupportImpersonationBanner({
  targetName,
  targetType,
  actorEmail,
  reason,
  expiresAt,
}: Props) {
  const pathname = usePathname();
  const [now, setNow] = useState(() => Date.now());
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState("");
  const remaining = useMemo(() => remainingLabel(expiresAt, now), [expiresAt, now]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!pathname) return;
    const path = `${pathname}${window.location.search}`;
    void fetch("/api/admin/impersonation/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
      keepalive: true,
    });
  }, [pathname]);

  async function endSession() {
    if (ending) return;
    setEnding(true);
    setError("");
    try {
      const response = await fetch("/api/admin/impersonation/stop", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Unable to end support mode.");
      window.location.assign("/admin/clients");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to end support mode.");
      setEnding(false);
    }
  }

  return (
    <div className="support-audit-banner" role="status" aria-live="polite">
      <div className="support-audit-banner__identity">
        <span className="support-audit-banner__icon" aria-hidden>
          <ShieldCheck size={18} />
        </span>
        <div className="support-audit-banner__copy">
          <div className="support-audit-banner__title-row">
            <strong>Support Audit Mode</strong>
            <span className="support-audit-banner__badge">
              <Eye size={13} aria-hidden /> Read only
            </span>
            <span className="support-audit-banner__time">{remaining}</span>
          </div>
          <p>
            Viewing {targetType === "OWNER" ? "owner" : "renter"} experience for <b>{targetName}</b>
            <span aria-hidden> · </span>
            <span title={reason}>Reason: {reason}</span>
          </p>
          <small>Staff identity preserved as {actorEmail}. Page views are recorded.</small>
          {error ? <small className="support-audit-banner__error">{error}</small> : null}
        </div>
      </div>
      <button
        type="button"
        className="support-audit-banner__exit"
        onClick={() => void endSession()}
        disabled={ending}
      >
        <LogOut size={16} aria-hidden />
        {ending ? "Ending..." : "Return to Admin"}
      </button>
    </div>
  );
}

