"use client";

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { NXRENT_BRAND_NAME, NXRENT_LOGO_MARK_PATH } from "@/lib/brand";
import { safeInternalNextPath } from "@/lib/safe-internal-path";
import { WORKSPACE_INPUT_CLASS } from "@/lib/workspace-ui";

const ERROR_COPY: Record<string, string> = {
  module_disabled:
    "Properties is not turned on for this workspace. Ask NXRENT to enable it before signing in here.",
  admin: "Platform admins use the main NXRENT app, not Properties.",
  not_owner: "Sign in with a property manager account that has Properties access.",
};

function OwnerLoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const nextPath = safeInternalNextPath(search.get("next")) || "/properties";
  const urlError = search.get("error")?.trim() || "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(ERROR_COPY[urlError] || "");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Unable to sign in");
      }

      if (json.needsTwoStep) {
        throw new Error(
          "This account requires two-step verification. Sign in on the main NXRENT app first, then return here.",
        );
      }
      if (json.needsEmailVerification || json.redirectTo === "/verify-email") {
        await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
        throw new Error("Verify your email on the main NXRENT app before using Properties.");
      }

      const access = await fetch("/api/p/owner/access", { cache: "no-store", credentials: "include" });
      const accessJson = await access.json().catch(() => ({}));
      if (!access.ok || !accessJson.ok) {
        await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
        const code = typeof accessJson.code === "string" ? accessJson.code : "";
        if (code === "PROPERTIES_MODULE_DISABLED") {
          throw new Error(ERROR_COPY.module_disabled);
        }
        if (code === "ADMIN_USE_MAIN_APP") {
          throw new Error(ERROR_COPY.admin);
        }
        throw new Error(accessJson.error || ERROR_COPY.not_owner);
      }

      const redirectTo =
        nextPath.startsWith("/properties") || nextPath.startsWith("/agreements")
          ? nextPath
          : "/properties";
      router.replace(redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full space-y-8">
      <header className="space-y-4 text-center">
        <div className="inline-flex items-center gap-2.5">
          <img
            src={NXRENT_LOGO_MARK_PATH}
            alt=""
            aria-hidden
            width={36}
            height={36}
            className="h-9 w-9"
          />
          <span className="text-xl font-semibold tracking-tight text-slate-900">{NXRENT_BRAND_NAME}</span>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Properties</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[1.75rem]">
            Sign in
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-500">
            Manage buildings, units, leases, and tickets.
          </p>
        </div>
      </header>

      <form
        onSubmit={(e) => void onSubmit(e)}
        className="space-y-4 rounded-[12px] border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        {error ? (
          <p
            role="alert"
            className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
          >
            {error}
          </p>
        ) : null}

        <label className="block space-y-1.5">
          <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
            Email
          </span>
          <input
            type="email"
            required
            className={`${WORKSPACE_INPUT_CLASS} h-11`}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoFocus
          />
        </label>

        <label className="block space-y-1.5">
          <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
            Password
          </span>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              className={`${WORKSPACE_INPUT_CLASS} h-11 pr-11`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
            <button
              type="button"
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-600"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </label>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-50"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

export default function PropertiesOwnerLoginPage() {
  return (
    <Suspense
      fallback={
        <p className="text-center text-sm text-slate-500" aria-live="polite">
          Loading…
        </p>
      }
    >
      <OwnerLoginForm />
    </Suspense>
  );
}
