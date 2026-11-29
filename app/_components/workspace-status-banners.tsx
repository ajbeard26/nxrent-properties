"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

export function TenantPortalLockBanner() {
  const [state, setState] = useState<{
    locked: boolean;
    standing?: string;
    message?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/tenant/portal-lock", { cache: "no-store" });
        const j = (await res.json()) as {
          locked?: boolean;
          standing?: string;
          message?: string;
        };
        if (!cancelled && res.ok) {
          setState({
            locked: Boolean(j.locked),
            standing: typeof j.standing === "string" ? j.standing : undefined,
            message: typeof j.message === "string" ? j.message : undefined,
          });
        }
      } catch {
        if (!cancelled) setState(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state?.locked) return null;

  const standing = state.standing || "SUSPENDED";
  if (standing === "SUSPENDED") return null;

  const isBilling = standing === "PAYMENT_REQUIRED";

  if (isBilling) {
    return (
      <div className="workspace-status-banner workspace-status-banner--billing" role="alert">
        <div className="workspace-status-banner__inner">
          <span className="workspace-status-banner__icon" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <path d="M2 10h20" />
            </svg>
          </span>
          <div className="workspace-status-banner__text">
            <strong>Online pay paused</strong>
            <span>
              {state.message ||
                "The salon's NXRENT plan is on a payment hold. Contact them if you need another way to pay rent."}
            </span>
          </div>
          <div className="workspace-status-banner__actions">
            <Link href="/portal/messages" className="workspace-status-banner__btn">
              Message workspace
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

type OwnerBillingNotice = {
  dueAt: string;
  daysUntil: number;
  amountUsd: number;
  isOverdue: boolean;
};

function formatOwnerBillingDue(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function OwnerPaymentHoldBanner({ standing }: { standing: string | null }) {
  const [notice, setNotice] = useState<OwnerBillingNotice | null>(null);

  useEffect(() => {
    if (standing !== "PAYMENT_REQUIRED") return;

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/billing", { cache: "no-store" });
        const j = (await res.json()) as {
          planDueNotice?: Partial<OwnerBillingNotice> | null;
        };
        const due = j.planDueNotice;
        if (
          !cancelled &&
          res.ok &&
          due &&
          typeof due.dueAt === "string" &&
          typeof due.daysUntil === "number" &&
          typeof due.amountUsd === "number" &&
          typeof due.isOverdue === "boolean"
        ) {
          setNotice({
            dueAt: due.dueAt,
            daysUntil: due.daysUntil,
            amountUsd: due.amountUsd,
            isOverdue: due.isOverdue,
          });
        }
      } catch {
        if (!cancelled) setNotice(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [standing]);

  if (standing !== "PAYMENT_REQUIRED") return null;

  const detail = notice
    ? `${notice.amountUsd.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
      })} due ${notice.isOverdue || notice.daysUntil < 0 ? "since" : "on"} ${formatOwnerBillingDue(notice.dueAt)}.`
    : "The NXRENT plan is unpaid.";

  return (
    <div className="workspace-status-banner workspace-status-banner--billing workspace-status-banner--owner-standing" role="status">
      <div className="workspace-status-banner__inner">
        <span className="workspace-status-banner__icon" aria-hidden>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20" />
          </svg>
        </span>
        <div className="workspace-status-banner__text">
          <strong>Payment hold</strong>
          <span>{detail} You can still read Overview.</span>
        </div>
        <div className="workspace-status-banner__actions">
          <Link href="/account-status" className="workspace-status-banner__btn workspace-status-banner__btn--primary">
            Pay NXRENT plan
          </Link>
          <Link href="/settings?tab=billing" className="workspace-status-banner__btn">
            Billing
          </Link>
        </div>
      </div>
    </div>
  );
}

type LeaseRenewalBannerState = {
  needsDecision: boolean;
  leaseEndsAt: string | null;
};

export function TenantLeaseRenewalBanner() {
  const router = useRouter();
  const [state, setState] = useState<LeaseRenewalBannerState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/portal/lease-renewal", { cache: "no-store" });
        const j = (await res.json()) as LeaseRenewalBannerState & { error?: string };
        if (!cancelled && res.ok && typeof j.needsDecision === "boolean") {
          setState({ needsDecision: j.needsDecision, leaseEndsAt: j.leaseEndsAt ?? null });
        }
      } catch {
        if (!cancelled) setState(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = useCallback(
    async (intent: "RENEW" | "DECLINE") => {
      setError("");
      setBusy(true);
      try {
        const res = await fetch("/api/portal/lease-renewal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intent }),
        });
        const j = (await res.json().catch(() => ({}))) as { error?: string; success?: boolean };
        if (!res.ok) {
          setError(typeof j.error === "string" ? j.error : "Could not save your choice.");
          return;
        }
        setState((s) => (s ? { ...s, needsDecision: false } : null));
        router.refresh();
      } finally {
        setBusy(false);
      }
    },
    [router],
  );

  if (!state?.needsDecision) return null;

  const endLabel = state.leaseEndsAt
    ? new Date(state.leaseEndsAt).toLocaleDateString()
    : "soon";

  return (
    <div className="workspace-status-banner workspace-status-banner--billing" role="region" aria-label="Lease renewal">
      <div className="workspace-status-banner__inner">
        <span className="workspace-status-banner__icon" aria-hidden>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
        </span>
        <div className="workspace-status-banner__text">
          <strong>Lease ending {endLabel}</strong>
          <span>
            Please let your workspace know if you plan to renew or move out. You can change this only once from the portal;
            contact your workspace if you need to update it later.
            {error ? <span className="mt-1.5 block text-red-200">{error}</span> : null}
          </span>
        </div>
        <div className="workspace-status-banner__actions">
          <button
            type="button"
            className="workspace-status-banner__btn workspace-status-banner__btn--primary"
            disabled={busy}
            onClick={() => void submit("RENEW")}
          >
            {busy ? "Saving…" : "Renew"}
          </button>
          <button
            type="button"
            className="workspace-status-banner__btn"
            disabled={busy}
            onClick={() => void submit("DECLINE")}
          >
            Decline / move out
          </button>
          <Link href="/portal" className="workspace-status-banner__btn">
            Overview
          </Link>
        </div>
      </div>
    </div>
  );
}

type OwnerLeaseItem = {
  tenantId: string;
  tenantName: string;
  intent: string;
  suiteName: string;
};

export function OwnerLeaseRenewalDecisionsBanner() {
  const [items, setItems] = useState<OwnerLeaseItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/owner/lease-renewal-alerts", { cache: "no-store" });
        const j = (await res.json()) as {
          items?: Array<{ tenantId?: string; tenantName?: string; intent?: string; suiteName?: string }>;
        };
        if (!cancelled && res.ok && Array.isArray(j.items)) {
          setItems(
            j.items
              .map((r) => ({
                tenantId: typeof r.tenantId === "string" ? r.tenantId : "",
                tenantName: typeof r.tenantName === "string" ? r.tenantName : "",
                intent: typeof r.intent === "string" ? r.intent : "",
                suiteName: typeof r.suiteName === "string" ? r.suiteName : "",
              }))
              .filter((r) => r.tenantId && r.tenantName && r.intent && r.intent !== "NONE"),
          );
        }
      } catch {
        if (!cancelled) setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!items.length) return null;

  const summary = items
    .slice(0, 4)
    .map((r) => {
      const verb = r.intent === "RENEW" ? "plans to renew" : "will not renew";
      return `${r.tenantName} (${r.suiteName}): ${verb}`;
    })
    .join(" · ");

  return (
    <div className="workspace-status-banner workspace-status-banner--billing" role="status">
      <div className="workspace-status-banner__inner">
        <span className="workspace-status-banner__icon" aria-hidden>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <path d="M22 4 12 14.01l-3-3" />
          </svg>
        </span>
        <div className="workspace-status-banner__text">
          <strong>Recent lease decisions from renters</strong>
          <span>{summary}{items.length > 4 ? " · …" : ""}</span>
        </div>
        <div className="workspace-status-banner__actions">
          <Link href="/tenants/renewals" className="workspace-status-banner__btn workspace-status-banner__btn--primary">
            Renewals
          </Link>
          <Link href="/agreements" className="workspace-status-banner__btn">
            Agreements
          </Link>
          <Link href="/tenants/alerts" className="workspace-status-banner__btn">
            Alerts
          </Link>
        </div>
        <div className="workspace-status-banner__actions workspace-status-banner__actions--stack">
          {items.slice(0, 4).map((r) => (
            <Link
              key={r.tenantId}
              href={`/tenants?profile=${encodeURIComponent(r.tenantId)}`}
              className="workspace-status-banner__btn"
            >
              Open {r.tenantName}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
