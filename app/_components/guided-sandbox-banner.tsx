"use client";

import { trialStartHref } from "@/lib/site-urls";

export function GuidedSandboxBanner({
  hoursLeft,
  daysLeft,
  tryProgress,
}: {
  hoursLeft?: number | null;
  /** @deprecated kept for older callers that still pass daysLeft */
  daysLeft?: number | null;
  tryProgress?: Record<string, unknown> | null;
}) {
  const left = hoursLeft ?? daysLeft ?? null;
  const tries = [
    { key: "collectPayment", label: "Collect a payment" },
    { key: "sendReminder", label: "Send a rent reminder" },
    { key: "approveWorkOrder", label: "Approve a work order" },
    { key: "renewalAlert", label: "Check renewal / COI alert" },
  ];
  const doneCount = tries.filter((t) => Boolean(tryProgress?.[t.key])).length;
  const timeLabel =
    left == null
      ? ""
      : left <= 1
        ? " — under 1 hour left"
        : ` — ${left} hours left`;

  return (
    <div className="demo-inline-banner" role="status">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <strong>Live demo{timeLabel}</strong>
        <span>
          Sample data for a quick look · Try-this {doneCount}/4 · Ready for your salon? Start a free 7-day trial on
          nxrent.com
        </span>
      </div>
      <a
        href={trialStartHref()}
        className="shrink-0 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white"
      >
        Start 7-Day Free Trial
      </a>
    </div>
  );
}
