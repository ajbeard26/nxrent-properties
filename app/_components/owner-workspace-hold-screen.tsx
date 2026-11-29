"use client";

import Link from "next/link";
import { AuthAppBrand } from "@/app/_components/auth-app-brand";
import {
  ownerAccessGateCopy,
  ownerStandingNoteForDisplay,
  type OwnerAccessGateKind,
} from "@/lib/owner-workspace-hold-copy";

function Spinner() {
  return (
    <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
      />
    </svg>
  );
}

export function OwnerWorkspaceHoldScreen({
  kind,
  loading,
  note,
  amountUsd,
  error,
  notice,
  payBusy,
  checkBusy,
  logoutBusy,
  onPay,
  onCheck,
  onLogout,
  supportHref,
}: {
  kind: OwnerAccessGateKind | null;
  loading: boolean;
  note: string | null;
  amountUsd?: number | null;
  error?: string;
  notice?: string;
  payBusy?: boolean;
  checkBusy?: boolean;
  logoutBusy?: boolean;
  onPay?: () => void;
  onCheck: () => void;
  onLogout: () => void;
  supportHref: string;
}) {
  const copy = ownerAccessGateCopy(kind ?? "staff-suspend");
  const canPay = kind === "payment-hold" || kind === "billing-suspend";
  const tone = kind === "staff-suspend" ? "rose" : "amber";
  const displayNote = ownerStandingNoteForDisplay(note);
  const amountLabel =
    typeof amountUsd === "number" && Number.isFinite(amountUsd) && amountUsd > 0
      ? amountUsd.toLocaleString("en-US", { style: "currency", currency: "USD" })
      : null;

  const badgeCls =
    tone === "rose"
      ? "border-rose-200 bg-rose-50 text-rose-800"
      : "border-blue-200 bg-blue-50 text-blue-600";
  const accentCls = tone === "rose" ? "bg-rose-50/80" : "bg-blue-50/80";

  return (
    <main className="min-h-screen bg-[var(--nx-canvas,#f8fafc)] px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-8 flex items-center justify-between gap-4">
          <AuthAppBrand />
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${badgeCls}`}
          >
            {loading ? "Checking" : copy.badge}
          </span>
        </div>

        {notice ? (
          <div
            className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            role="status"
          >
            {notice}
          </div>
        ) : null}
        {error ? (
          <div
            className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            {error}
          </div>
        ) : null}

        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_12px_40px_-24px_rgba(15,23,42,0.35)]">
          <div className={`border-b border-slate-100 px-6 py-5 ${accentCls}`}>
            {loading ? (
              <div className="animate-pulse space-y-2">
                <div className="h-6 w-2/3 rounded bg-white/70" />
                <div className="h-4 w-full rounded bg-white/50" />
              </div>
            ) : (
              <>
                <h1 className="text-[1.45rem] font-semibold tracking-tight text-slate-900">{copy.title}</h1>
                <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{copy.lede}</p>
                {amountLabel ? (
                  <p className="mt-3 text-sm font-semibold text-slate-900">
                    {amountLabel}
                    <span className="ml-1.5 font-medium text-slate-500">due now</span>
                  </p>
                ) : null}
                {displayNote ? (
                  <p className="mt-3 text-[13px] leading-relaxed text-slate-600">{displayNote}</p>
                ) : null}
              </>
            )}
          </div>

          <ol className="divide-y divide-slate-100 px-6">
            {copy.payHint ? (
              <li className="py-4">
                <p className="text-[13px] font-semibold text-slate-800">1. Pay on Stripe</p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{copy.payHint}</p>
              </li>
            ) : (
              <li className="py-4">
                <p className="text-[13px] font-semibold text-slate-800">1. Talk to NXRENT</p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-500">
                  Staff set this pause. A ticket is the fastest way to get it lifted.
                </p>
              </li>
            )}
            <li className="py-4">
              <p className="text-[13px] font-semibold text-slate-800">2. Workspace comes back</p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{copy.restoreStep}</p>
            </li>
          </ol>

          <div className="flex flex-col gap-2 border-t border-slate-100 px-6 py-4 sm:flex-row sm:flex-wrap sm:items-center">
            {canPay ? (
              <button
                type="button"
                onClick={() => onPay?.()}
                disabled={payBusy || loading || !onPay}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50"
              >
                {payBusy ? (
                  <>
                    <Spinner /> Opening Stripe…
                  </>
                ) : (
                  copy.primaryLabel
                )}
              </button>
            ) : (
              <Link
                href={supportHref}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                {copy.primaryLabel}
              </Link>
            )}
            <button
              type="button"
              onClick={() => onCheck()}
              disabled={checkBusy || loading}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
            >
              {checkBusy ? (
                <>
                  <Spinner /> Checking…
                </>
              ) : (
                "Check again"
              )}
            </button>
            {canPay ? (
              <Link
                href={supportHref}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Support
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => onLogout()}
              disabled={logoutBusy}
              className="inline-flex h-10 items-center justify-center rounded-xl px-4 text-sm font-semibold text-slate-500 transition hover:text-slate-800 sm:ml-auto"
            >
              {logoutBusy ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </section>

        {kind === "payment-hold" ? (
          <p className="mt-5 text-center text-[13px] text-slate-500">
            You can still open{" "}
            <Link href="/dashboard" className="font-semibold text-slate-700 underline-offset-2 hover:underline">
              Overview
            </Link>
            {" · "}
            <Link
              href="/settings?tab=billing"
              className="font-semibold text-slate-700 underline-offset-2 hover:underline"
            >
              Billing
            </Link>
            . Creating and editing is paused until the plan is current.
          </p>
        ) : null}

        {kind === "payment-hold" ? (
          <p className="mt-8 text-center text-[12px] leading-relaxed text-slate-400">
            Closing the salon is separately in{" "}
            <Link href="/settings?tab=account#close-workspace" className="underline-offset-2 hover:underline">
              Settings → Account
            </Link>
            . A 7-day reopen window applies; founding 50% off ends for that email.
          </p>
        ) : (
          <p className="mt-8 text-center text-[12px] leading-relaxed text-slate-400">
            This page checks every few seconds. No need to refresh.
          </p>
        )}
      </div>
    </main>
  );
}
