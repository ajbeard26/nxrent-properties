"use client";

import { useCallback, useEffect, useState } from "react";
import { Laptop, Smartphone } from "lucide-react";
import {
  SettingsNotice,
  SettingsSection,
  SettingsStatusBadge,
} from "@/app/settings/_components/settings-primitives";
import { formatDeviceWhen, friendlyDeviceLabel } from "@/lib/friendly-user-agent";

type TrustedDeviceRow = {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  isCurrent?: boolean;
};

type TrustedDevicesPayload = {
  devices?: TrustedDeviceRow[];
  currentDeviceId?: string | null;
  twoStepEnabled?: boolean;
  canTrustCurrent?: boolean;
  error?: string;
};

function DeviceIcon({ subtitle }: { subtitle: string }) {
  const mobile = /iPhone|iPad|Android/i.test(subtitle);
  const Icon = mobile ? Smartphone : Laptop;
  return (
    <span className="nx-trusted-device__icon" aria-hidden>
      <Icon className="h-4 w-4" strokeWidth={1.75} />
    </span>
  );
}

export function TrustedDevicesSettings() {
  const [devices, setDevices] = useState<TrustedDeviceRow[] | null>(null);
  const [twoStepEnabled, setTwoStepEnabled] = useState(false);
  const [canTrustCurrent, setCanTrustCurrent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [msgTone, setMsgTone] = useState<"ok" | "error">("ok");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trusting, setTrusting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setMsg("");
    try {
      const r = await fetch("/api/account/trusted-devices", { credentials: "include" });
      const j = (await r.json().catch(() => ({}))) as TrustedDevicesPayload;
      if (!r.ok) {
        setMsg(j.error || "Could not load remembered devices.");
        setMsgTone("error");
        setDevices(null);
        return;
      }
      setDevices(Array.isArray(j.devices) ? j.devices : []);
      setTwoStepEnabled(Boolean(j.twoStepEnabled));
      setCanTrustCurrent(Boolean(j.canTrustCurrent));
    } catch {
      setMsg("Could not load remembered devices.");
      setMsgTone("error");
      setDevices(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function trustCurrentBrowser() {
    setTrusting(true);
    setMsg("");
    try {
      const r = await fetch("/api/account/trusted-devices", {
        method: "POST",
        credentials: "include",
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; alreadyTrusted?: boolean };
      if (!r.ok) {
        setMsg(j.error || "Could not remember this browser.");
        setMsgTone("error");
        return;
      }
      setMsg(
        j.alreadyTrusted
          ? "This browser is already remembered."
          : "This browser is now remembered for 30 days.",
      );
      setMsgTone("ok");
      await load();
    } finally {
      setTrusting(false);
    }
  }

  async function revoke(id: string) {
    setBusyId(id);
    setMsg("");
    try {
      const r = await fetch("/api/account/trusted-devices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(j.error || "Could not revoke this device.");
        setMsgTone("error");
        return;
      }
      setMsg("That browser will be asked for a 2-step code on the next sign-in.");
      setMsgTone("ok");
      await load();
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !devices) {
    return (
      <SettingsSection title="Remembered devices" description="Loading trusted browsers…">
        <div className="h-10 animate-pulse rounded-xl bg-slate-100" aria-hidden />
      </SettingsSection>
    );
  }

  if (!devices) {
    return (
      <SettingsSection title="Remembered devices" description="Trusted browsers that skip 2-step verification.">
        <SettingsNotice tone="error">{msg || "Remembered devices unavailable."}</SettingsNotice>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection
      title="Remembered browsers"
      description="Trusted browsers skip 2-step for 30 days. These are separate from active sign-in sessions — revoke a browser here or use Sign out everywhere to clear all."
      badge={
        twoStepEnabled ? (
          <SettingsStatusBadge ok label="2-step on" />
        ) : (
          <SettingsStatusBadge ok={false} label="2-step required" />
        )
      }
    >
      {!twoStepEnabled ? (
        <SettingsNotice>
          Turn on <strong>2-step verification</strong> above, then sign in again and check{" "}
          <strong>Remember this device</strong> on the login screen.
        </SettingsNotice>
      ) : (
        <>
          {canTrustCurrent ? (
            <div className="nx-trusted-device-trust-banner">
              <SettingsNotice>
                This browser is not remembered yet. Trust it to skip the authenticator code for about 30 days.
              </SettingsNotice>
              <button
                type="button"
                className="nx-trusted-device-trust-btn"
                disabled={trusting}
                onClick={() => void trustCurrentBrowser()}
              >
                {trusting ? "Saving…" : "Remember this browser"}
              </button>
            </div>
          ) : null}

          {msg ? (
            <SettingsNotice tone={msgTone === "error" ? "error" : "success"}>{msg}</SettingsNotice>
          ) : null}

          {devices.length === 0 ? (
            <div className="nx-trusted-device-empty">
              <p className="text-[13px] leading-relaxed text-slate-500">
                No remembered browsers yet. After your next sign-in with 2-step verification, check{" "}
                <strong>Remember this device</strong> — or use <strong>Remember this browser</strong> above.
              </p>
            </div>
          ) : (
            <ul className="nx-trusted-device-list">
              {devices.map((d) => {
                const { title, subtitle } = friendlyDeviceLabel(d.userAgent);
                const added = formatDeviceWhen(d.createdAt, "Added");
                const lastUsed = formatDeviceWhen(d.lastUsedAt, "Last used");
                const expires = formatDeviceWhen(d.expiresAt, "Expires");
                return (
                  <li key={d.id} className="nx-trusted-device">
                    <DeviceIcon subtitle={subtitle} />
                    <div className="nx-trusted-device__body">
                      <div className="nx-trusted-device__head">
                        <span className="nx-trusted-device__title">{title}</span>
                        {d.isCurrent ? (
                          <span className="nx-trusted-device__badge">This browser</span>
                        ) : null}
                      </div>
                      <p className="nx-trusted-device__meta">
                        {subtitle}
                        {added ? ` · ${added}` : ""}
                        {lastUsed ? ` · ${lastUsed}` : ""}
                        {expires ? ` · ${expires}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="nx-trusted-device__revoke"
                      disabled={busyId === d.id}
                      onClick={() => void revoke(d.id)}
                    >
                      {busyId === d.id ? "Revoking…" : "Revoke"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </SettingsSection>
  );
}
