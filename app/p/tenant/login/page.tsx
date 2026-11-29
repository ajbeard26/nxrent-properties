"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";

function TenantLoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const invite = search.get("invite")?.trim() || "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ownerId, setOwnerId] = useState(search.get("w")?.trim() || "");
  const [workspaces, setWorkspaces] = useState<Array<{ ownerId: string; label: string }>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/p/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ownerId: ownerId || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && Array.isArray(json.workspaces)) {
        setWorkspaces(json.workspaces);
        setError(json.error || "Choose a portal.");
        return;
      }
      if (!res.ok) throw new Error(json.error || "Unable to sign in");
      router.replace("/p");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
          NXRENT · p.nxrent.com
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Tenant sign in</h1>
        <p className="mt-1 text-sm text-slate-500">
          Lease balance, notices, and maintenance tickets for your unit.
        </p>
      </div>

      {invite ? (
        <div className="rounded-[12px] border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          You have an invite.{" "}
          <Link href={`/p/accept?invite=${encodeURIComponent(invite)}`} className="font-semibold underline">
            Set your password
          </Link>{" "}
          to continue.
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-3 rounded-[12px] border border-slate-200 bg-white p-5 shadow-sm">
        {error ? (
          <p className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}

        {workspaces.length > 0 ? (
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
              Portal
            </span>
            <select
              className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              required
            >
              <option value="">Select…</option>
              {workspaces.map((w) => (
                <option key={w.ownerId} value={w.ownerId}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
            Email
          </span>
          <input
            type="email"
            required
            className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
            Password
          </span>
          <input
            type="password"
            required
            minLength={8}
            className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>

    </div>
  );
}

export default function PropertyTenantLoginPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
      <TenantLoginForm />
    </Suspense>
  );
}
