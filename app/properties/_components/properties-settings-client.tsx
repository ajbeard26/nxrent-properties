"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import {
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
} from "@/lib/workspace-ui";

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

export function PropertiesSettingsClient() {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [recommended, setRecommended] = useState<RecommendedPortal | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [secretOnce, setSecretOnce] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    portalDisplayName: "",
    portalUrl: "",
    tenantSignInUrl: "",
    noticeSenderName: "",
    noticeFromAddress: "",
    replyToAddress: "",
  });

  const load = useCallback(async () => {
    setError("");
    const res = await fetch("/api/properties/settings", { cache: "no-store" });
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to load settings");
      return;
    }
    setSettings(json.settings);
    setRecommended(json.recommended || null);
    setApiKeys(json.apiKeys || []);
    const rec = json.recommended as RecommendedPortal | undefined;
    setForm({
      portalDisplayName: json.settings?.portalDisplayName || "",
      portalUrl: json.settings?.portalUrl || rec?.portalUrl || "",
      tenantSignInUrl: json.settings?.tenantSignInUrl || rec?.tenantSignInUrl || "",
      noticeSenderName: json.settings?.noticeSenderName || "",
      noticeFromAddress: json.settings?.noticeFromAddress || "",
      replyToAddress: json.settings?.replyToAddress || "",
    });
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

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
      setMessage("Settings saved. Property administration works before the portal is connected.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save");
    } finally {
      setSaving(false);
    }
  }

  async function createKey() {
    const res = await fetch("/api/properties/settings/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", name: "AMLMH portal" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to create API key");
      return;
    }
    setSecretOnce(json.secret || "");
    setMessage(json.warning || "Secret shown once.");
    await load();
  }

  async function rotateKey(keyId: string) {
    if (!window.confirm("Rotate this key? The previous secret stops working immediately.")) return;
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

  async function revokeKey(keyId: string) {
    if (!window.confirm("Revoke this API key?")) return;
    const res = await fetch("/api/properties/settings/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke", keyId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || "Unable to revoke key");
      return;
    }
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

  const verificationClass =
    settings?.noticeFromVerification === "VERIFIED"
      ? WORKSPACE_BADGE_SUCCESS_CLASS
      : settings?.noticeFromVerification === "PENDING"
        ? WORKSPACE_BADGE_WARNING_CLASS
        : WORKSPACE_BADGE_NEUTRAL_CLASS;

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
            <WorkspaceHubHeader
              kicker="Properties"
              title="Portal & API settings"
              subtitle="Configure the tenant portal URLs, notice sender, and integration credentials."
            />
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
          {secretOnce ? (
            <p className="mb-3 break-all rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              New API secret (copy now): <code>{secretOnce}</code>
            </p>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <h2 className="text-sm font-semibold text-slate-900">Portal</h2>
              <p className="mt-1 text-sm text-slate-500">
                Tenant login for Properties is on the{" "}
                <span className="font-medium text-slate-800">p</span> subdomain (
                <code className="text-xs">p.nxrent.com</code>) — separate from the owner app.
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
                      setMessage("Filled NXRENT Properties portal URLs — click Save.");
                    }}
                  >
                    Use p.nxrent.com
                  </button>
                </div>
              ) : null}
              <div className="mt-3 grid gap-3">
                {(
                  [
                    ["portalDisplayName", "Display name"],
                    ["portalUrl", "Portal URL (p subdomain)"],
                    ["tenantSignInUrl", "Tenant sign-in URL"],
                    ["noticeSenderName", "Notice sender name"],
                    ["noticeFromAddress", "Verified From address"],
                    ["replyToAddress", "Reply-to address"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      {label}
                    </span>
                    <input
                      className={WORKSPACE_INPUT_CLASS}
                      value={form[key]}
                      onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                      placeholder={
                        key === "portalDisplayName"
                          ? "A&M Landmark Holdings"
                          : key === "portalUrl"
                            ? "https://p.nxrent.com"
                            : key === "tenantSignInUrl"
                              ? "https://p.nxrent.com/login"
                              : key === "noticeFromAddress"
                                ? "notices@yourdomain.com"
                                : undefined
                      }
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
                  {saving ? "Saving…" : "Save settings"}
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
                  API connection check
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

            <section className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">API credentials</h2>
                <button
                  type="button"
                  className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                  onClick={() => void createKey()}
                >
                  Create key
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-500">
                Secrets are shown once. Store them only on the AMLMH server. A portal credential alone never
                grants private tenant access.
              </p>
              <ul className="mt-4 space-y-2">
                {apiKeys.map((key) => (
                  <li
                    key={key.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-slate-200 px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-medium text-slate-900">
                        {key.name} · <code>{key.keyPrefix}…</code>
                      </div>
                      <div className="text-xs text-slate-500">
                        {key.revokedAt
                          ? `Revoked ${new Date(key.revokedAt).toLocaleString()}`
                          : `Created ${new Date(key.createdAt).toLocaleString()}`}
                      </div>
                    </div>
                    {!key.revokedAt ? (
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
                          onClick={() => void revokeKey(key.id)}
                        >
                          Revoke
                        </button>
                      </div>
                    ) : (
                      <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>Revoked</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
