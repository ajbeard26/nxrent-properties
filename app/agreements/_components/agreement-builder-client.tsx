"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Download,
  Eye,
  FileDown,
  Loader2,
  Mail,
  Save,
  Send,
} from "lucide-react";
import { AgreementEditor } from "./agreement-editor";
import {
  hasInlineSignatureForRole,
  parseAgreementSignFields,
} from "@/lib/agreements/sign-fields-html";
import {
  WORKSPACE_HUB_BTN_PRIMARY_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_CLASS,
  WORKSPACE_PANEL_CLASS,
} from "@/lib/workspace-ui";

type Recipient = {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  signOrder?: number;
  signedAt: string | null;
};

type AuditEvent = {
  id: string;
  eventType: string;
  actorLabel: string | null;
  createdAt: string;
};

type DocPayload = {
  document: {
    id: string;
    title: string;
    status: string;
    statusLabel: string;
    editable: boolean;
    renterName: string | null;
    renterEmail: string | null;
    sentAt: string | null;
    completedAt: string | null;
    expiresAt: string | null;
    hasFinalPdf: boolean;
    hasCertificatePdf: boolean;
    actions: {
      editDraft: boolean;
      sendForSignature: boolean;
      cancelPending: boolean;
      downloadPdf: boolean;
    };
    recipients: Recipient[];
    auditEvents: AuditEvent[];
    latestVersion: { bodyHtml: string; version: number } | null;
  };
  mergeContext: Record<string, string>;
  previewHtml: string;
};

export function AgreementBuilderClient({ documentId }: { documentId: string }) {
  const [title, setTitle] = useState("");
  const [html, setHtml] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [statusLabel, setStatusLabel] = useState("");
  const [editable, setEditable] = useState(true);
  const [renterName, setRenterName] = useState<string | null>(null);
  const [renterEmail, setRenterEmail] = useState<string | null>(null);
  const [actions, setActions] = useState<DocPayload["document"]["actions"] | null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [includeOwner, setIncludeOwner] = useState(true);
  const [signingOrder, setSigningOrder] = useState<"parallel" | "renter_first" | "owner_first">(
    "parallel",
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saveTimer = useRef<number | null>(null);
  const dirty = useRef(false);

  const applyPayload = useCallback((json: DocPayload) => {
    setTitle(json.document.title);
    setHtml(json.document.latestVersion?.bodyHtml || "<p></p>");
    setPreviewHtml(json.previewHtml || "");
    setStatusLabel(json.document.statusLabel);
    setEditable(json.document.editable);
    setRenterName(json.document.renterName);
    setRenterEmail(json.document.renterEmail);
    setActions(json.document.actions);
    setRecipients(json.document.recipients || []);
    setAuditEvents(json.document.auditEvents || []);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(documentId)}`, {
        cache: "no-store",
        credentials: "include",
      });
      const json = (await res.json()) as DocPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not load agreement.");
      applyPayload(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load agreement.");
    } finally {
      setLoading(false);
    }
  }, [applyPayload, documentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const persist = useCallback(
    async (next: { title?: string; bodyHtml?: string }) => {
      if (!editable) return;
      setSaving(true);
      setError("");
      try {
        const res = await fetch(`/api/agreements/documents/${encodeURIComponent(documentId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(next),
        });
        const json = (await res.json()) as DocPayload & { error?: string; success?: boolean };
        if (!res.ok) throw new Error(json.error || "Save failed.");
        dirty.current = false;
        setSavedAt(Date.now());
        const getRes = await fetch(`/api/agreements/documents/${encodeURIComponent(documentId)}`, {
          cache: "no-store",
          credentials: "include",
        });
        if (getRes.ok) {
          const g = (await getRes.json()) as DocPayload;
          applyPayload(g);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Save failed.");
      } finally {
        setSaving(false);
      }
    },
    [applyPayload, documentId, editable],
  );

  function scheduleSave(nextHtml: string) {
    setHtml(nextHtml);
    dirty.current = true;
    if (!editable) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void persist({ bodyHtml: nextHtml });
    }, 900);
  }

  const inlineFields = useMemo(() => parseAgreementSignFields(html), [html]);
  const missingOwnerSig =
    includeOwner && inlineFields.length > 0 && !hasInlineSignatureForRole(html, "OWNER");

  async function onSend() {
    if (!renterEmail) {
      setError("Link a renter with an email before sending.");
      return;
    }
    if (missingOwnerSig) {
      const ok = window.confirm(
        "Owner countersignature is enabled but this draft has no Owner signature field. Continue anyway? (A default owner signature will still be required.)",
      );
      if (!ok) return;
    }
    if (!window.confirm("Send this agreement for electronic signature? Content will be frozen.")) {
      return;
    }
    setSending(true);
    setError("");
    setNotice("");
    try {
      if (dirty.current) await persist({ title, bodyHtml: html });
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(documentId)}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          includeOwnerCountersign: includeOwner,
          signingOrder: includeOwner ? signingOrder : "parallel",
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        invites?: Array<{ email: string; delivered: boolean; smsDelivered?: boolean }>;
      };
      if (!res.ok) throw new Error(json.error || "Send failed.");
      const delivered = (json.invites || []).filter((i) => i.delivered).length;
      const sms = (json.invites || []).filter((i) => i.smsDelivered).length;
      const total = (json.invites || []).length;
      setNotice(
        total
          ? `Sent for signature. Email ${delivered}/${total}${sms ? ` · SMS ${sms}` : ""}.`
          : "Sent for signature.",
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Send failed.");
    } finally {
      setSending(false);
    }
  }

  async function onCancel() {
    if (!window.confirm("Cancel this pending agreement? Signing links will stop working.")) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(documentId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Cancel failed.");
      setNotice("Agreement canceled.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cancel failed.");
    } finally {
      setSending(false);
    }
  }

  async function onRemind() {
    setSending(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/agreements/documents/${encodeURIComponent(documentId)}/remind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { error?: string; delivered?: number; attempted?: number };
      if (!res.ok) throw new Error(json.error || "Remind failed.");
      setNotice(`Reminder sent (${json.delivered ?? 0}/${json.attempted ?? 0} delivered).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Remind failed.");
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className={`${WORKSPACE_PANEL_CLASS} flex items-center gap-2 p-6 text-sm text-slate-500`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Loading agreement…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}
      {notice ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] text-slate-500">
            {statusLabel}
            {renterName ? ` · ${renterName}` : ""}
            {saving ? " · Saving…" : savedAt ? " · Saved" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
            onClick={() => setShowPreview((v) => !v)}
          >
            <Eye className="h-3.5 w-3.5" />
            {showPreview ? "Hide preview" : "Live preview"}
          </button>
          {editable ? (
            <button
              type="button"
              className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
              disabled={saving}
              onClick={() => void persist({ title, bodyHtml: html })}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save
            </button>
          ) : null}
          {actions?.sendForSignature ? (
            <button
              type="button"
              className={WORKSPACE_HUB_BTN_PRIMARY_CLASS}
              disabled={sending || saving}
              onClick={() => void onSend()}
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Send for signature
            </button>
          ) : null}
          {actions?.cancelPending ? (
            <>
              <button
                type="button"
                className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
                disabled={sending}
                onClick={() => void onRemind()}
              >
                <Mail className="h-3.5 w-3.5" />
                Remind
              </button>
              <button
                type="button"
                className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
                disabled={sending}
                onClick={() => void onCancel()}
              >
                <Ban className="h-3.5 w-3.5" />
                Cancel
              </button>
            </>
          ) : null}
          {actions?.downloadPdf ? (
            <>
              <a
                className={WORKSPACE_HUB_BTN_PRIMARY_CLASS}
                href={`/api/agreements/documents/${encodeURIComponent(documentId)}/pdf?kind=final`}
              >
                <Download className="h-3.5 w-3.5" />
                Signed PDF
              </a>
              <a
                className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}
                href={`/api/agreements/documents/${encodeURIComponent(documentId)}/pdf?kind=certificate`}
              >
                Certificate
              </a>
            </>
          ) : null}
          <Link href="/agreements" className={WORKSPACE_HUB_BTN_SECONDARY_CLASS}>
            Back to list
          </Link>
        </div>
      </div>

      <label className="block">
        <span className="mb-1 block text-[12px] font-semibold text-slate-600">Title</span>
        <input
          value={title}
          disabled={!editable}
          onChange={(e) => {
            setTitle(e.target.value);
            dirty.current = true;
          }}
          onBlur={() => {
            if (dirty.current && editable) void persist({ title });
          }}
          className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[14px] font-semibold disabled:bg-slate-50"
        />
      </label>

      {actions?.sendForSignature ? (
        <div className={`${WORKSPACE_PANEL_CLASS} space-y-3 p-4`}>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
            Signing roles
          </p>
          <label className="flex items-start gap-2 text-[13px] text-slate-600">
            <input
              type="checkbox"
              className="mt-1"
              checked={includeOwner}
              onChange={(e) => setIncludeOwner(e.target.checked)}
            />
            <span>
              Include owner countersignature. Renter email:{" "}
              <strong>{renterEmail || "not linked"}</strong>
            </span>
          </label>
          {includeOwner ? (
            <label className="block text-[13px] text-slate-600">
              <span className="mb-1 block text-[12px] font-semibold text-slate-500">Signing order</span>
              <select
                className="h-10 w-full max-w-md rounded-xl border border-slate-200 bg-white px-3 text-[13px]"
                value={signingOrder}
                onChange={(e) =>
                  setSigningOrder(e.target.value as "parallel" | "renter_first" | "owner_first")
                }
              >
                <option value="parallel">Parallel — anyone can sign</option>
                <option value="renter_first">Renter first, then owner</option>
                <option value="owner_first">Owner first, then renter</option>
              </select>
            </label>
          ) : null}
          {missingOwnerSig ? (
            <p className="text-[12px] text-blue-600">
              Tip: insert an Owner signature field in the document (toolbar), or leave fields empty to use
              defaults at the end.
            </p>
          ) : null}
          {inlineFields.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5 text-[11px]">
              {inlineFields.map((f) => (
                <li
                  key={f.fieldId}
                  className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-900"
                >
                  {f.label}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-slate-500">
              No in-document fields yet — use “Insert sign field…” in the editor, or send with default
              signature blocks.
            </p>
          )}
        </div>
      ) : null}

      <div className={`grid gap-4 ${showPreview ? "lg:grid-cols-2" : ""}`}>
        <AgreementEditor valueHtml={html} onChange={scheduleSave} editable={editable} />
        {showPreview ? (
          <div className={`${WORKSPACE_PANEL_CLASS} p-4`}>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
              Preview with current renter/salon data
            </p>
            <div
              className="prose prose-slate max-w-none text-[14px] leading-7"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        ) : null}
      </div>

      {recipients.length > 0 ? (
        <div className={`${WORKSPACE_PANEL_CLASS} p-4`}>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
            Recipients
          </p>
          <ul className="space-y-2 text-[13px] text-slate-700">
            {recipients.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-2 last:border-0">
                <span>
                  <strong>{r.name}</strong> · {r.role.toLowerCase()}
                  {r.signOrder != null ? ` · order ${r.signOrder}` : ""} · {r.email}
                </span>
                <span className="text-slate-500">
                  {r.status}
                  {r.signedAt ? ` · ${new Date(r.signedAt).toLocaleString()}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {auditEvents.length > 0 ? (
        <div className={`${WORKSPACE_PANEL_CLASS} p-4`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
              Audit trail
            </p>
            <a
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              href={`/api/agreements/audit-export?format=csv&days=365&documentId=${encodeURIComponent(documentId)}`}
            >
              <FileDown className="h-3.5 w-3.5" />
              Export CSV
            </a>
          </div>
          <ul className="max-h-56 space-y-1.5 overflow-auto text-[12px] text-slate-600">
            {auditEvents.map((e) => (
              <li key={e.id}>
                {new Date(e.createdAt).toLocaleString()} · {e.eventType}
                {e.actorLabel ? ` · ${e.actorLabel}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!editable && !actions?.downloadPdf ? (
        <p className="text-[13px] text-slate-500">
          This agreement is no longer a draft. Create a new document from a template to change terms.
        </p>
      ) : null}
    </div>
  );
}
