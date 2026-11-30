"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FileSignature } from "lucide-react";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import {
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
} from "@/lib/workspace-ui";

type SettingsTab = "portal" | "admin";

type FeatureFlags = {
  agreements: {
    enabled: boolean;
    canToggle: boolean;
    envOverride: "on" | "off" | null;
  };
};

type Settings = {
  portalDisplayName: string | null;
  portalUrl: string | null;
  tenantSignInUrl: string | null;
  noticeSenderName: string | null;
  noticeFromAddress: string | null;
  noticeFromVerification: string;
  noticeFromVerifiedAt: string | null;
  replyToAddress: string | null;
  portalConnectionStatus: string;
  portalConnectedAt: string | null;
};

type RecommendedPortal = {
  portalUrl: string;
  tenantSignInUrl: string;
  host: string;
  label: string;
};

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "portal", label: "Portal" },
  { id: "admin", label: "Admin" },
];

function parseTab(raw: string | null): SettingsTab {
  if (raw === "admin" || raw === "product") return "admin";
  return "portal";
}

export function PropertiesSettingsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = useMemo(() => parseTab(searchParams.get("tab")), [searchParams]);

  const [settings, setSettings] = useState<Settings | null>(null);
  const [recommended, setRecommended] = useState<RecommendedPortal | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    portalDisplayName: "",
    noticeSenderName: "",
    noticeFromAddress: "",
    replyToAddress: "",
  });
  const [features, setFeatures] = useState<FeatureFlags | null>(null);
  const [featureBusy, setFeatureBusy] = useState(false);

  const setTab = useCallback(
    (tab: SettingsTab) => {
      const next = new URLSearchParams(searchParams.toString());
      if (tab === "portal") next.delete("tab");
      else next.set("tab", tab);
      const qs = next.toString();
      router.replace(qs ? `/properties/settings?${qs}` : "/properties/settings");
    },
    [router, searchParams],
  );

  const load = useCallback(async () => {
    setError("");
    const [res, featuresRes] = await Promise.all([
      fetch("/api/properties/settings", { cache: "no-store" }),
      fetch("/api/properties/admin/features", { cache: "no-store" }),
    ]);
    if (res.status === 401) {
      router.push("/p/owner/login?next=/properties/settings");
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to load settings");
      return;
    }
    setSettings(json.settings);
    setRecommended(json.recommended || null);
    setForm({
      portalDisplayName: json.settings?.portalDisplayName || "",
      noticeSenderName: json.settings?.noticeSenderName || "",
      noticeFromAddress: json.settings?.noticeFromAddress || "",
      replyToAddress: json.settings?.replyToAddress || "",
    });

    if (featuresRes.ok) {
      const fj = await featuresRes.json().catch(() => ({}));
      if (fj.features?.agreements) {
        setFeatures({
          agreements: {
            enabled: fj.features.agreements.enabled === true,
            canToggle: fj.features.agreements.canToggle !== false,
            envOverride: fj.features.agreements.envOverride ?? null,
          },
        });
      }
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleAgreements(enabled: boolean) {
    setFeatureBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/properties/admin/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agreementsEnabled: enabled }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update feature");
      setFeatures({
        agreements: {
          enabled: json.features?.agreements?.enabled === true,
          canToggle: json.features?.agreements?.canToggle !== false,
          envOverride: json.features?.agreements?.envOverride ?? null,
        },
      });
      setMessage(enabled ? "Agreements enabled." : "Agreements turned off.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update feature");
    } finally {
      setFeatureBusy(false);
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const fixedPortalUrl = recommended?.portalUrl || "https://p.nxrent.com";
      const fixedSignInUrl = recommended?.tenantSignInUrl || "https://p.nxrent.com/tenant/login";
      const res = await fetch("/api/properties/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          portalUrl: fixedPortalUrl,
          tenantSignInUrl: fixedSignInUrl,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save");
      setSettings(json.settings);
      setMessage("Portal settings saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save");
    } finally {
      setSaving(false);
    }
  }

  async function testEmail() {
    const res = await fetch("/api/properties/settings/test-email", { method: "POST" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Test email failed");
      return;
    }
    setMessage(
      `Test email ${json.sandbox ? "(sandbox) " : ""}sent to ${json.deliveredTo}. From marked verified.`,
    );
    await load();
  }

  async function connectionCheck() {
    const res = await fetch("/api/properties/settings/connection-check", { method: "POST" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Connection check failed");
      return;
    }
    setMessage(`Portal connection status: ${json.portalConnectionStatus}`);
    await load();
  }

  const verificationClass =
    settings?.noticeFromVerification === "VERIFIED"
      ? WORKSPACE_BADGE_SUCCESS_CLASS
      : settings?.noticeFromVerification === "PENDING"
        ? WORKSPACE_BADGE_WARNING_CLASS
        : WORKSPACE_BADGE_NEUTRAL_CLASS;

  const portalUrl = recommended?.portalUrl || settings?.portalUrl || "https://p.nxrent.com";
  const tenantSignInUrl =
    recommended?.tenantSignInUrl || settings?.tenantSignInUrl || "https://p.nxrent.com/tenant/login";

  const subtitle =
    activeTab === "admin"
      ? "Turn product features on or off for this Properties host."
      : "Display name, notice sender, and fixed tenant portal URLs.";

  return (
    <AppShell
      role="owner"
      navItems={PROPERTIES_PORTAL_OWNER_NAV}
      activeHref="/properties/settings"
      shellVariant="properties"
    >
      <div className="ambient-stage owner-tenant-workspace">
        <div className={WORKSPACE_HUB_PAGE_CLASS}>
          <WorkspaceHubChromeShell>
            <WorkspaceHubHeader kicker="Settings" title="Properties settings" subtitle={subtitle} />
            <nav className="nx-workspace-hub-sections mt-1" aria-label="Settings sections">
              {TABS.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`nx-workspace-hub-section${selected ? " is-active" : ""}`}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => setTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </WorkspaceHubChromeShell>

          {error ? (
            <p className="mb-3 rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="mb-3 rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {message}
            </p>
          ) : null}

          {activeTab === "portal" ? (
            <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <h2 className="text-sm font-semibold text-slate-900">Tenant portal</h2>
              <p className="mt-1 text-sm text-slate-500">
                Residents always sign in on the fixed Properties host below.
              </p>

              <div className="mt-3 rounded-[10px] border border-slate-200 bg-slate-50/80 px-3 py-3 text-sm">
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                  Fixed portal
                </p>
                <p className="mt-1 font-semibold text-slate-900">
                  {recommended?.label || "NXRENT Properties portal"}
                </p>
                <p className="mt-0.5 break-all text-xs text-slate-600">{tenantSignInUrl}</p>
                <p className="mt-0.5 break-all text-xs text-slate-500">{portalUrl}</p>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["portalDisplayName", "Display name", "A&M Landmark Holdings"],
                    ["noticeSenderName", "Notice sender name", ""],
                    ["noticeFromAddress", "Verified From address", "notices@yourdomain.com"],
                    ["replyToAddress", "Reply-to address", ""],
                  ] as const
                ).map(([key, label, placeholder]) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      {label}
                    </span>
                    <input
                      className={WORKSPACE_INPUT_CLASS}
                      value={form[key]}
                      onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                      placeholder={placeholder || undefined}
                    />
                  </label>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {saving ? "Saving…" : "Save portal"}
                </button>
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                  onClick={() => void testEmail()}
                >
                  Send test email
                </button>
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                  onClick={() => void connectionCheck()}
                >
                  Connection check
                </button>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className={verificationClass}>
                  From: {settings?.noticeFromVerification || "UNVERIFIED"}
                </span>
                <span
                  className={
                    settings?.portalConnectionStatus === "CONNECTED"
                      ? WORKSPACE_BADGE_SUCCESS_CLASS
                      : WORKSPACE_BADGE_NEUTRAL_CLASS
                  }
                >
                  Portal: {settings?.portalConnectionStatus || "DISCONNECTED"}
                </span>
              </div>
            </section>
          ) : null}

          {activeTab === "admin" ? (
            <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Admin</p>
              <h2 className="mt-1 text-sm font-semibold text-slate-900">Product features</h2>
              <p className="mt-1 text-sm text-slate-500">
                Control what this Properties host exposes to owners and tenants.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-slate-200/90 bg-slate-50/70 px-4 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm ring-1 ring-slate-200/80">
                    <FileSignature className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">Agreements</p>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Lease envelopes with e-sign.
                      {features?.agreements.envOverride
                        ? ` Locked by env (${features.agreements.envOverride}).`
                        : features?.agreements.enabled
                          ? " Currently on."
                          : " Currently off."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className={
                    features?.agreements.enabled
                      ? WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS
                      : WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS
                  }
                  disabled={featureBusy || features == null || features.agreements.canToggle === false}
                  onClick={() => void toggleAgreements(!(features?.agreements.enabled ?? false))}
                >
                  {featureBusy
                    ? "Saving…"
                    : features?.agreements.enabled
                      ? "Turn off"
                      : "Turn on"}
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
