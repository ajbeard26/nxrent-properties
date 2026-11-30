"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, FileSignature, KeyRound, Plug } from "lucide-react";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import {
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_EMPTY_STATE_CLASS,
  WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
} from "@/lib/workspace-ui";

type SettingsTab = "portal" | "api" | "admin";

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

type ApiKey = {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type RecommendedPortal = {
  portalUrl: string;
  tenantSignInUrl: string;
  host: string;
  label: string;
};

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "portal", label: "Portal" },
  { id: "api", label: "API" },
  { id: "admin", label: "Admin" },
];

function parseTab(raw: string | null): SettingsTab {
  if (raw === "api" || raw === "admin") return raw;
  if (raw === "product") return "admin";
  return "portal";
}

export function PropertiesSettingsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = useMemo(() => parseTab(searchParams.get("tab")), [searchParams]);

  const [settings, setSettings] = useState<Settings | null>(null);
  const [recommended, setRecommended] = useState<RecommendedPortal | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [secretOnce, setSecretOnce] = useState("");
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyName, setKeyName] = useState("AMLMH");
  const [form, setForm] = useState({
    portalDisplayName: "",
    portalUrl: "",
    tenantSignInUrl: "",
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
    const rec = (json.recommended || null) as RecommendedPortal | null;
    setRecommended(rec);
    setApiKeys(json.apiKeys || []);
    setForm({
      portalDisplayName: json.settings?.portalDisplayName || "",
      portalUrl: json.settings?.portalUrl || rec?.portalUrl || "",
      tenantSignInUrl: json.settings?.tenantSignInUrl || rec?.tenantSignInUrl || "",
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
      const res = await fetch("/api/properties/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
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

  async function createKey() {
    setError("");
    setMessage("");
    setSecretOnce("");
    setCopied(false);
    const name = keyName.trim() || "AMLMH";
    const res = await fetch("/api/properties/settings/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", name }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to create API key");
      return;
    }
    setSecretOnce(json.secret || "");
    setMessage(json.warning || "Copy this secret now — it will not be shown again.");
    setTab("api");
    await load();
  }

  async function rotateKey(keyId: string) {
    if (!window.confirm("Rotate this key? The previous secret stops working immediately.")) return;
    setError("");
    setCopied(false);
    const res = await fetch("/api/properties/settings/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rotate", keyId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to rotate key");
      return;
    }
    setSecretOnce(json.secret || "");
    setMessage(json.warning || "New secret shown once.");
    await load();
  }

  async function deleteKey(keyId: string) {
    if (!window.confirm("Delete this API key permanently? It will stop working immediately.")) return;
    setError("");
    const res = await fetch("/api/properties/settings/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", keyId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to delete key");
      return;
    }
    setMessage("API key deleted.");
    await load();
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

  async function copySecret() {
    if (!secretOnce) return;
    try {
      await navigator.clipboard.writeText(secretOnce);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy — select the secret and copy manually.");
    }
  }

  const verificationClass =
    settings?.noticeFromVerification === "VERIFIED"
      ? WORKSPACE_BADGE_SUCCESS_CLASS
      : settings?.noticeFromVerification === "PENDING"
        ? WORKSPACE_BADGE_WARNING_CLASS
        : WORKSPACE_BADGE_NEUTRAL_CLASS;

  const activeKeys = apiKeys.filter((k) => !k.revokedAt);
  const revokedKeys = apiKeys.filter((k) => k.revokedAt);

  const subtitle =
    activeTab === "api"
      ? "Create and rotate API keys for AMLMH (A&M Landmark Holdings)."
      : activeTab === "admin"
        ? "Product features for this Properties host."
        : "Display name, portal URLs, notice sender, and From address for AMLMH.";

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
                Set AMLMH portal URLs and notice email. Use the API tab for the server key.
              </p>

              {recommended ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-blue-200 bg-blue-50/80 px-3 py-2.5 text-sm text-blue-900">
                  <div>
                    <p className="font-semibold">{recommended.label}</p>
                    <p className="text-xs text-blue-800/80">{recommended.tenantSignInUrl}</p>
                  </div>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                    onClick={() => {
                      setForm((prev) => ({
                        ...prev,
                        portalUrl: recommended.portalUrl,
                        tenantSignInUrl: recommended.tenantSignInUrl,
                      }));
                      setMessage("Filled p.nxrent.com URLs — click Save portal, or edit for amlmh.com.");
                    }}
                  >
                    Use p.nxrent.com
                  </button>
                </div>
              ) : null}

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["portalDisplayName", "Display name", "A&M Landmark Holdings"],
                    ["portalUrl", "Portal URL", "https://amlmh.com"],
                    ["tenantSignInUrl", "Tenant sign-in URL", "https://amlmh.com/tenant/login"],
                    ["noticeSenderName", "Notice sender name", "A&M Landmark Holdings"],
                    ["noticeFromAddress", "Verified From address", "notices@amlmh.com"],
                    ["replyToAddress", "Reply-to address", "leasing@amlmh.com"],
                  ] as const
                ).map(([key, label, placeholder]) => (
                  <label key={key} className="block sm:col-span-1">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      {label}
                    </span>
                    <input
                      className={WORKSPACE_INPUT_CLASS}
                      value={form[key]}
                      onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                      placeholder={placeholder}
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

          {activeTab === "api" ? (
            <div className="space-y-4">
              {secretOnce ? (
                <div className="rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                  <p className="font-semibold">New API secret — copy now</p>
                  <p className="mt-1 text-xs text-amber-800/90">
                    Put this on the AMLMH server only. It will not be shown again.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <code className="min-w-0 flex-1 break-all rounded-[10px] border border-amber-200/80 bg-white px-3 py-2 text-[12px] text-slate-900">
                      {secretOnce}
                    </code>
                    <button
                      type="button"
                      className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                      onClick={() => void copySecret()}
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden />
                      )}
                      {copied ? "Copied" : "Copy secret"}
                    </button>
                  </div>
                </div>
              ) : null}

              <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                  Integration
                </p>
                <h2 className="mt-1 text-sm font-semibold text-slate-900">AMLMH API keys</h2>
                <p className="mt-1 max-w-xl text-sm text-slate-500">
                  Use{" "}
                  <code className="rounded bg-slate-100 px-1 text-[11px]">
                    Authorization: Bearer nxprop_…
                  </code>{" "}
                  from the AMLMH server. A portal key alone never returns private tenant data.
                </p>

                <div className="mt-4 flex flex-col gap-2 rounded-[12px] border border-slate-200/90 bg-slate-50/60 p-3 sm:flex-row sm:items-end">
                  <label className="block min-w-0 flex-1">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      Key name
                    </span>
                    <input
                      className={WORKSPACE_INPUT_CLASS}
                      value={keyName}
                      onChange={(e) => setKeyName(e.target.value)}
                      placeholder="AMLMH"
                      aria-label="API key name"
                    />
                  </label>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                    onClick={() => void createKey()}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden />
                    Create key
                  </button>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                    onClick={() => void connectionCheck()}
                  >
                    <Plug className="h-3.5 w-3.5" aria-hidden />
                    Connection check
                  </button>
                </div>

                {activeKeys.length === 0 ? (
                  <div className={`${WORKSPACE_EMPTY_STATE_CLASS} mt-4 border-0 bg-transparent py-10`}>
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                      <KeyRound className="h-5 w-5" strokeWidth={1.5} aria-hidden />
                    </div>
                    <p className="text-sm font-semibold text-slate-800">No API keys yet</p>
                    <p className="max-w-sm text-[13px] leading-relaxed text-slate-500">
                      Create a key for AMLMH, copy the secret into the AMLMH server env, then run
                      connection check.
                    </p>
                  </div>
                ) : (
                  <ul className="mt-4 space-y-2">
                    {activeKeys.map((key) => (
                      <li
                        key={key.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-slate-200 px-3 py-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900">
                            {key.name} · <code className="text-xs">{key.keyPrefix}…</code>
                          </div>
                          <div className="text-xs text-slate-500">
                            Created {new Date(key.createdAt).toLocaleString()}
                            {key.lastUsedAt
                              ? ` · Last used ${new Date(key.lastUsedAt).toLocaleString()}`
                              : " · Not used yet"}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                            onClick={() => void rotateKey(key.id)}
                          >
                            Rotate
                          </button>
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                            onClick={() => void deleteKey(key.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {revokedKeys.length > 0 ? (
                  <div className="mt-6">
                    <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      Revoked
                    </p>
                    <ul className="mt-2 space-y-1.5">
                      {revokedKeys.map((key) => (
                        <li
                          key={key.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500"
                        >
                          <span>
                            {key.name} · <code>{key.keyPrefix}…</code>
                          </span>
                          <div className="flex items-center gap-2">
                            <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>Revoked</span>
                            <button
                              type="button"
                              className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                              onClick={() => void deleteKey(key.id)}
                            >
                              Delete
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            </div>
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
