"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import {
  OwnerField,
  SettingsNotice,
  SettingsSection,
  SettingsStatusBadge,
} from "@/app/settings/_components/settings-primitives";
import {
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_INPUT_CLASS,
} from "@/lib/workspace-ui";

type TwoStepStatus = {
  enabled: boolean;
  pendingSetup: boolean;
  canEnable: boolean;
  googleOnly: boolean;
  email: string;
};

const codeInputClass = `${WORKSPACE_INPUT_CLASS} max-w-[12rem] tracking-[0.12em]`;

export function TwoStepVerificationSettings() {
  const [status, setStatus] = useState<TwoStepStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [msgTone, setMsgTone] = useState<"success" | "error">("success");
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disablePw, setDisablePw] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [setupMethod, setSetupMethod] = useState<"app" | "email">("app");

  const load = useCallback(async () => {
    setLoading(true);
    setMsg("");
    try {
      const r = await fetch("/api/account/two-step", { credentials: "include" });
      const j = (await r.json().catch(() => ({}))) as TwoStepStatus & { error?: string };
      if (!r.ok) {
        setMsg(j.error || "Could not load security settings.");
        setMsgTone("error");
        setStatus(null);
        return;
      }
      setStatus({
        enabled: Boolean(j.enabled),
        pendingSetup: Boolean(j.pendingSetup),
        canEnable: Boolean(j.canEnable),
        googleOnly: Boolean(j.googleOnly),
        email: String(j.email || ""),
      });
    } catch {
      setMsg("Could not load security settings.");
      setMsgTone("error");
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function startSetup() {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/account/two-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "start" }),
      });
      const j = (await r.json().catch(() => ({}))) as { otpauthUrl?: string; error?: string };
      if (!r.ok) {
        setMsg(j.error || "Could not start setup.");
        setMsgTone("error");
        return;
      }
      if (typeof j.otpauthUrl === "string") {
        setOtpauthUrl(j.otpauthUrl);
        setConfirmCode("");
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup() {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/account/two-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "confirm", code: confirmCode.trim() }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(j.error || "Could not verify.");
        setMsgTone("error");
        return;
      }
      setOtpauthUrl(null);
      setConfirmCode("");
      setMsg("2-step verification is on. You will be asked for a code when you sign in with email and password.");
      setMsgTone("success");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function cancelPending() {
    setBusy(true);
    setMsg("");
    try {
      await fetch("/api/account/two-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action: "cancel_pending" }),
      });
      setOtpauthUrl(null);
      setConfirmCode("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/account/two-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "disable",
          password: disablePw,
          code: disableCode.trim(),
        }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(j.error || "Could not turn off.");
        setMsgTone("error");
        return;
      }
      setDisablePw("");
      setDisableCode("");
      setMsg("2-step verification is off for this account.");
      setMsgTone("success");
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loading && !status) {
    return (
      <SettingsSection title="2-step verification" description="Loading security settings…">
        <div className="h-10 animate-pulse rounded-xl bg-slate-100" aria-hidden />
      </SettingsSection>
    );
  }

  if (!status) {
    return (
      <SettingsSection title="2-step verification" description="Extra protection for email and password sign-in.">
        <SettingsNotice tone="error">{msg || "Security settings unavailable."}</SettingsNotice>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection
      title="2-step verification"
      description="Adds a one-time code when you sign in with email and password (not Google sign-in)."
      badge={
        status.enabled ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
            <ShieldCheck className="h-3 w-3" aria-hidden />
            On
          </span>
        ) : (
          <SettingsStatusBadge ok={false} label="Off" />
        )
      }
    >
      {status.googleOnly && !status.canEnable ? (
        <SettingsNotice>
          Add a sign-in password above first, then you can enable 2-step verification for password sign-in.
        </SettingsNotice>
      ) : null}

      {msg ? <SettingsNotice tone={msgTone === "error" ? "error" : "success"}>{msg}</SettingsNotice> : null}

      {status.enabled ? (
        <div className="max-w-md space-y-4">
          <SettingsNotice>
            To turn this off, enter your current password and a code from your authenticator app.
          </SettingsNotice>
          <OwnerField label="Current password">
            <input
              type="password"
              autoComplete="current-password"
              value={disablePw}
              onChange={(e) => setDisablePw(e.target.value)}
              className={WORKSPACE_INPUT_CLASS}
            />
          </OwnerField>
          <OwnerField label="Authenticator code">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className={codeInputClass}
              placeholder="6-digit code"
            />
          </OwnerField>
          <button
            type="button"
            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
            disabled={busy}
            onClick={() => void disable()}
          >
            {busy ? "Working…" : "Turn off 2-step verification"}
          </button>
        </div>
      ) : status.pendingSetup || otpauthUrl ? (
        <div className="max-w-xl space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS} ${
                setupMethod === "app" ? "!border-blue-300 !text-blue-800" : ""
              }`}
              disabled={busy}
              onClick={() => setSetupMethod("app")}
            >
              Authenticator app
            </button>
            <button
              type="button"
              className={`${WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS} ${
                setupMethod === "email" ? "!border-blue-300 !text-blue-800" : ""
              }`}
              disabled={busy}
              onClick={() => setSetupMethod("email")}
            >
              Use email
            </button>
          </div>

          {status.pendingSetup && !otpauthUrl ? (
            <SettingsNotice>
              Setup was started on another tab or after a refresh. Tap <strong>Regenerate setup link</strong> to show a
              new authenticator link, or cancel.
            </SettingsNotice>
          ) : setupMethod === "app" ? (
            <SettingsNotice>
              In Google Authenticator, Authy, or 1Password, add an account and scan the QR code below (or paste the
              setup link manually).
            </SettingsNotice>
          ) : (
            <SettingsNotice>
              Send the setup link to <strong>{status.email}</strong> and open it from your inbox on any device.
            </SettingsNotice>
          )}

          {setupMethod === "app" && otpauthUrl ? (
            <div className="inline-flex rounded-xl bg-slate-50 p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- external QR API; not optimizable via next/image */}
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(otpauthUrl)}`}
                alt="Scan this QR code in your authenticator app"
                width={180}
                height={180}
                className="rounded-lg"
              />
            </div>
          ) : null}

          {setupMethod === "email" && otpauthUrl ? (
            <a
              className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
              href={`mailto:${encodeURIComponent(status.email)}?subject=${encodeURIComponent("NXRENT 2-step setup link")}&body=${encodeURIComponent(`Use this link in your authenticator app:\n\n${otpauthUrl}\n\nThen enter the 6-digit code back in NXRENT.`)}`}
            >
              Email setup link
            </a>
          ) : null}

          {otpauthUrl ? (
            <div className="break-all rounded-xl bg-slate-50 px-3.5 py-3 font-mono text-xs leading-relaxed text-slate-600">
              {otpauthUrl}
            </div>
          ) : null}

          <OwnerField label="6-digit code">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className={codeInputClass}
              placeholder="000000"
            />
          </OwnerField>

          <div className="flex flex-wrap gap-2">
            {!otpauthUrl && status.pendingSetup ? (
              <button
                type="button"
                className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                disabled={busy}
                onClick={() => void startSetup()}
              >
                {busy ? "Working…" : "Regenerate setup link"}
              </button>
            ) : null}
            <button
              type="button"
              className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
              disabled={busy || confirmCode.length !== 6}
              onClick={() => void confirmSetup()}
            >
              {busy ? "Verifying…" : "Confirm & enable"}
            </button>
            <button
              type="button"
              className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
              disabled={busy}
              onClick={() => void cancelPending()}
            >
              Cancel setup
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
            disabled={busy || !status.canEnable}
            onClick={() => void startSetup()}
          >
            {busy ? "Starting…" : "Start setup"}
          </button>
          {!status.canEnable ? (
            <SettingsNotice>Password sign-in is required to use this feature.</SettingsNotice>
          ) : null}
        </div>
      )}
    </SettingsSection>
  );
}
