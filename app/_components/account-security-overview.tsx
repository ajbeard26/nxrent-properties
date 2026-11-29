"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, Shield } from "lucide-react";
import {
  SettingsNotice,
  SettingsSection,
  SettingsStatusBadge,
} from "@/app/settings/_components/settings-primitives";
import { WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS } from "@/lib/workspace-ui";
import type { AccountSecuritySnapshot } from "@/lib/account-security-snapshot";

function signInMethodsLabel(methods: AccountSecuritySnapshot["signInMethods"]): string {
  const parts: string[] = [];
  if (methods.password) parts.push("Password");
  if (methods.google) parts.push("Google");
  return parts.length > 0 ? parts.join(" + ") : "None";
}

export function AccountSecurityOverview({
  notificationsHref = "/notifications",
}: {
  /** Owner workspace inbox vs renter portal inbox. */
  notificationsHref?: string;
} = {}) {
  const [snapshot, setSnapshot] = useState<AccountSecuritySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exportBusy, setExportBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/account/security", { cache: "no-store", credentials: "include" });
      const data = (await res.json().catch(() => ({}))) as AccountSecuritySnapshot & { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not load security overview.");
        setSnapshot(null);
        return;
      }
      setSnapshot(data);
    } catch {
      setError("Could not load security overview.");
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function downloadAudit() {
    setExportBusy(true);
    try {
      const res = await fetch("/api/account/security/export", { credentials: "include" });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `nxrent-security-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportBusy(false);
    }
  }

  if (loading && !snapshot) {
    return (
      <SettingsSection title="Account Security" description="Loading account activity…">
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" aria-hidden />
      </SettingsSection>
    );
  }

  if (!snapshot) {
    return (
      <SettingsSection title="Account Security" description="Account activity and recent alerts.">
        <SettingsNotice tone="error">{error || "Security overview unavailable."}</SettingsNotice>
      </SettingsSection>
    );
  }

  return (
    <>
      <SettingsSection
        title="Account info"
        description="Who this NXRENT Workspace account belongs to."
        actions={
          <button
            type="button"
            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
            disabled={exportBusy}
            onClick={() => void downloadAudit()}
          >
            {exportBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden />
            )}
            {exportBusy ? "Exporting…" : "Export audit CSV"}
          </button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Name</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{snapshot.name?.trim() || "—"}</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Sign-in email</p>
            <p className="mt-1 break-all text-sm font-semibold text-slate-900">{snapshot.email}</p>
            <div className="mt-2">
              <SettingsStatusBadge
                ok={snapshot.emailVerified}
                label={snapshot.emailVerified ? "Verified" : "Not verified"}
              />
            </div>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5 sm:col-span-2">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Sign-in method</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {signInMethodsLabel(snapshot.signInMethods)}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {snapshot.signInMethods.google && !snapshot.signInMethods.password
                ? "This account uses Google. Add a password below if you also want email sign-in and 2-step."
                : "Password changes use the form below. Email changes follow the verified update flow when available."}
            </p>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Sign-in protection"
        description="Password, SSO, and optional 2-step verification."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Password</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {snapshot.signInMethods.password ? "Enabled" : "Not set"}
            </p>
            <p className="mt-1 text-xs text-slate-500">Manage with the password form on this page.</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Google</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {snapshot.signInMethods.google ? "Connected" : "Not connected"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {snapshot.signInMethods.google
                ? "Google controls that provider’s password and recovery."
                : "Optional Google sign-in can be linked from login."}
            </p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  2-step verification
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {snapshot.twoStepSupported
                    ? snapshot.twoStepEnabled
                      ? "On"
                      : "Off"
                    : "Requires a password"}
                </p>
              </div>
              <SettingsStatusBadge
                ok={snapshot.twoStepEnabled}
                label={snapshot.twoStepEnabled ? "Protected" : "Recommended"}
              />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Manage authenticator setup in the 2-step section below
              {snapshot.twoStepSupported ? "." : " after you add a password."}
            </p>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Devices and sessions"
        description="Active workspace use vs remembered browsers. Signing out everywhere ends every session, including this one."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              Current session activity
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {snapshot.lastActive.atLabel || "—"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {snapshot.lastActive.device || "Device details not recorded"}
            </p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              Last successful sign-in
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {snapshot.lastSignIn.atLabel || "—"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {[snapshot.lastSignIn.location, snapshot.lastSignIn.ipMasked].filter(Boolean).join(" · ") ||
                "Unavailable"}
            </p>
          </div>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-slate-600">
          <strong className="font-semibold text-slate-800">Remembered browsers</strong> skip 2-step for 30 days
          on trusted devices ({snapshot.rememberedDeviceCount} active). Manage them in the remembered browsers
          section below. Use <strong className="font-semibold text-slate-800">Sign out everywhere</strong> to end
          all sessions and clear remembered browsers after confirming with your password.
        </p>
      </SettingsSection>

      <SettingsSection
        title="Recent security activity"
        description="New sign-ins, password changes, 2-step changes, and reported sign-ins."
        actions={
          <Link
            href={notificationsHref}
            className="text-xs font-semibold text-blue-600 hover:text-blue-900"
          >
            All notifications
          </Link>
        }
      >
        {snapshot.recentAlerts.length === 0 ? (
          <SettingsNotice>
            No security alerts yet. We notify you here when something important happens.
          </SettingsNotice>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {snapshot.recentAlerts.map((alert) => (
              <li key={alert.id} className="flex items-start gap-3 px-4 py-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${alert.readAt ? "bg-slate-200" : "bg-blue-600"}`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm leading-snug ${alert.readAt ? "font-medium text-slate-700" : "font-semibold text-slate-900"}`}
                  >
                    {alert.title}
                  </p>
                  {alert.body ? (
                    <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{alert.body}</p>
                  ) : null}
                  <p className="mt-1 text-[11px] text-slate-400">{alert.createdAtLabel}</p>
                </div>
                {!alert.readAt ? <SettingsStatusBadge ok={false} label="Unread" /> : null}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>

      <SettingsSection title="Sign-in alerts" description="Critical notices stay on for this account.">
        <div className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3.5">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" strokeWidth={1.9} aria-hidden />
          <div>
            <p className="text-sm font-semibold text-slate-900">New or unrecognized browser alerts</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              We email you after a successful sign-in from a new or unrecognized browser. Remembered browsers
              do not trigger a new-device alert. Retries for the same event are deduplicated. Critical security
              notices cannot be turned off.
            </p>
          </div>
        </div>
      </SettingsSection>
    </>
  );
}
