"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";

function AcceptForm() {
  const router = useRouter();
  const search = useSearchParams();
  const invite = search.get("invite")?.trim() || search.get("token")?.trim() || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!invite) return setError("Missing invite token.");
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/p/auth/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: invite, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to accept invite");
      router.replace("/p");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to accept invite");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
          NXRENT Properties
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Accept invite</h1>
        <p className="mt-1 text-sm text-slate-500">Choose a password to open your tenant portal.</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-3 rounded-[12px] border border-slate-200 bg-white p-5 shadow-sm">
        {error ? (
          <p className="rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}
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
            autoComplete="new-password"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
            Confirm password
          </span>
          <input
            type="password"
            required
            minLength={8}
            className="h-11 w-full rounded-[10px] border border-slate-200 px-3 text-sm"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !invite}
          className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Create account"}
        </button>
      </form>
    </div>
  );
}

export default function PropertyPortalAcceptPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
      <AcceptForm />
    </Suspense>
  );
}
