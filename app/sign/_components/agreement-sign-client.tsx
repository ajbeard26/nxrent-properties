"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, PenLine, XCircle } from "lucide-react";
import { SignaturePad } from "@/app/_components/signature-pad";

type SessionPayload = {
  recipient: {
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    signedAt: string | null;
    declinedAt: string | null;
    signedName: string | null;
    hasConsent: boolean;
  };
  document: {
    id: string;
    title: string;
    status: string;
    statusLabel: string;
    agreementTypeLabel: string;
    salonName: string;
    expiresAt: string | null;
    completedAt: string | null;
  };
  bodyHtml: string;
  disclosure: { key: string; title: string; body: string };
  canSign: boolean;
  needsConsent: boolean;
  waitingOnPriorSigners?: boolean;
  priorSignerLabels?: string[];
};

export function AgreementSignClient({ token }: { token: string }) {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [consentChecked, setConsentChecked] = useState(false);
  const [signedName, setSignedName] = useState("");
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [doneMessage, setDoneMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/agreements/sign/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as { session?: SessionPayload; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not open this signing link.");
      if (!json.session) throw new Error("Could not open this signing link.");
      setSession(json.session);
      setSignedName((prev) => prev || json.session!.recipient.name || "");
      setConsentChecked(json.session.recipient.hasConsent);
      if (json.session.recipient.status === "SIGNED") {
        setDoneMessage("You have already signed this agreement. Thank you.");
      } else if (json.session.recipient.status === "DECLINED") {
        setDoneMessage("You declined to sign this agreement.");
      } else if (json.session.waitingOnPriorSigners) {
        const who = (json.session.priorSignerLabels || []).join(", ") || "another party";
        setDoneMessage(`Waiting for ${who} to sign first. You will be notified when it is your turn.`);
      } else if (!json.session.canSign) {
        setDoneMessage(`This agreement is ${json.session.document.statusLabel.toLowerCase()}.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open this signing link.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function postAction(path: string, body?: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/agreements/sign/${encodeURIComponent(token)}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const json = (await res.json()) as {
        error?: string;
        session?: SessionPayload;
        status?: string;
      };
      if (!res.ok) throw new Error(json.error || "Request failed.");
      if (json.session) setSession(json.session);
      return json;
    } finally {
      setBusy(false);
    }
  }

  async function onAcceptConsent() {
    if (!consentChecked) {
      setError("Check the box to accept electronic signature consent.");
      return;
    }
    try {
      await postAction("/consent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record consent.");
    }
  }

  async function onSign() {
    if (!session) return;
    if (!consentChecked && session.needsConsent) {
      setError("Accept the electronic signature disclosure before signing.");
      return;
    }
    if (!signatureData) {
      setError("Draw your signature before continuing.");
      return;
    }
    try {
      if (session.needsConsent || !session.recipient.hasConsent) {
        await postAction("/consent");
      }
      const json = await postAction("/sign", {
        signedName,
        signatureData,
        signatureMethod: "draw",
      });
      setDoneMessage(
        json.status === "COMPLETED"
          ? "All parties have signed. The completed agreement is on file with the salon."
          : "Your signature was recorded. Waiting for other parties if needed.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign.");
    }
  }

  async function onDecline() {
    if (!window.confirm("Decline to sign this agreement?")) return;
    try {
      await postAction("/decline", { reason: "Declined by recipient" });
      setDoneMessage("You declined to sign this agreement.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not decline.");
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading agreement…
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <XCircle className="mx-auto mb-3 h-8 w-8 text-rose-500" />
          <h1 className="text-lg font-semibold text-slate-900">Link unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const showForm = session.canSign && !doneMessage;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-slate-50 to-white">
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">NXRENT</p>
            <p className="text-sm font-semibold text-slate-800">{session.document.salonName}</p>
          </div>
          <p className="text-right text-[12px] text-slate-500">{session.document.statusLabel}</p>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            {session.document.agreementTypeLabel}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {session.document.title}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Signing as <strong>{session.recipient.name}</strong> ({session.recipient.email})
            {session.document.expiresAt
              ? ` · Link expires ${new Date(session.document.expiresAt).toLocaleDateString()}`
              : ""}
          </p>
        </div>

        {error ? (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}

        {doneMessage ? (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <p>{doneMessage}</p>
          </div>
        ) : null}

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          <div
            className="agreement-sign-body prose prose-slate max-w-none text-[14px] leading-7"
            dangerouslySetInnerHTML={{ __html: session.bodyHtml }}
          />
          <style>{`
            .agreement-sign-body .nx-agreement-field {
              display: inline-flex; align-items: center; gap: 0.35rem; margin: 0 0.15rem;
              padding: 0.15rem 0.55rem; border-radius: 999px; border: 1px solid #99f6e4;
              background: #f0fdfa; color: #115e59; font-size: 12px; font-weight: 700; line-height: 1.4;
              vertical-align: baseline; white-space: nowrap;
            }
            .agreement-sign-body .nx-agreement-field--mine {
              border-color: #fbbf24; background: #fffbeb; color: #1d4ed8;
            }
            .agreement-sign-body .nx-agreement-field--wait {
              border-color: #e7e5e4; background: #fafaf9; color: #78716c;
            }
            .agreement-sign-body .nx-agreement-field--done {
              flex-direction: column; align-items: flex-start; border-radius: 0.75rem;
              border-color: #a7f3d0; background: #ecfdf5; color: #065f46; white-space: normal; max-width: 16rem;
            }
            .agreement-sign-body .nx-agreement-field__ink {
              max-width: 12rem; max-height: 3.5rem; object-fit: contain;
            }
            .agreement-sign-body .nx-agreement-field__name { font-size: 13px; }
            .agreement-sign-body .nx-agreement-field__when { font-size: 11px; font-weight: 600; color: #047857; }
          `}</style>
        </article>

        {showForm ? (
          <section className="mt-6 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <PenLine className="h-4 w-4" />
                {session.disclosure.title}
              </h2>
              <p className="mt-3 whitespace-pre-wrap text-[13px] leading-6 text-slate-600">
                {session.disclosure.body}
              </p>
              <label className="mt-4 flex items-start gap-2.5 text-[13px] text-slate-700">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={consentChecked}
                  disabled={busy || session.recipient.hasConsent}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                />
                <span>
                  I agree to use electronic records and signatures for this agreement
                  {session.recipient.hasConsent ? " (accepted)" : ""}.
                </span>
              </label>
              {session.needsConsent && !session.recipient.hasConsent ? (
                <button
                  type="button"
                  disabled={busy || !consentChecked}
                  onClick={() => void onAcceptConsent()}
                  className="mt-3 inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Record consent
                </button>
              ) : null}
            </div>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-slate-600">Legal name</span>
              <input
                value={signedName}
                disabled={busy}
                onChange={(e) => setSignedName(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[14px]"
                autoComplete="name"
              />
            </label>

            <SignaturePad onChange={setSignatureData} disabled={busy} height={150} />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSign()}
                className="inline-flex h-11 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sign agreement"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onDecline()}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Decline
              </button>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
