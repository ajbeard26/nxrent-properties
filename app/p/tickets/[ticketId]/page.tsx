"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  propertyTicketCategoryLabel,
  propertyTicketStatusLabel,
} from "@/lib/properties-tickets";

type TicketDetail = {
  id: string;
  subject: string;
  body: string;
  status: string;
  statusLabel?: string;
  category: string;
  categoryLabel?: string;
  unitName: string | null;
  propertyName: string | null;
  createdAt: string;
  replies: Array<{ id: string; authorKind: string; body: string; createdAt: string }>;
  attachments: Array<{ id: string; fileName: string; url: string }>;
};

export default function PropertyPortalTicketDetailPage() {
  const router = useRouter();
  const params = useParams();
  const ticketId = String(params.ticketId || "");
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!ticketId) return;
    try {
      const res = await fetch(`/api/p/tickets/${ticketId}`, { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/p/tenant/login");
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load ticket");
      setTicket(json.ticket);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load ticket");
    } finally {
      setLoading(false);
    }
  }, [router, ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <p className="text-sm text-slate-500">Loading ticket…</p>;
  if (error) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-700">{error}</p>
        <Link href="/p" className="text-sm font-semibold text-blue-600">
          Back
        </Link>
      </div>
    );
  }
  if (!ticket) return null;

  return (
    <div className="space-y-5">
      <Link href="/p" className="text-sm font-semibold text-blue-600">
        ← Back
      </Link>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-slate-900">{ticket.subject}</h1>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {ticket.statusLabel || propertyTicketStatusLabel(ticket.status)}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {ticket.categoryLabel || propertyTicketCategoryLabel(ticket.category)}
          {ticket.propertyName ? ` · ${ticket.propertyName}` : ""}
          {ticket.unitName ? ` · ${ticket.unitName}` : ""}
          {` · ${new Date(ticket.createdAt).toLocaleString()}`}
        </p>
      </div>

      <div className="rounded-[12px] border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 whitespace-pre-wrap shadow-sm">
        {ticket.body}
      </div>

      {ticket.attachments?.length ? (
        <div className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Photos</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ticket.attachments.map((a) => (
              <a
                key={a.id}
                href={a.url}
                target="_blank"
                rel="noreferrer"
                className="overflow-hidden rounded-[10px] border border-slate-200 bg-slate-50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.url} alt={a.fileName} className="h-32 w-full object-cover" />
              </a>
            ))}
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Thread</p>
        {(ticket.replies || []).length === 0 ? (
          <p className="text-sm text-slate-500">No replies yet.</p>
        ) : (
          <ul className="space-y-2">
            {ticket.replies.map((r) => (
              <li
                key={r.id}
                className={`rounded-[10px] border px-3 py-2 text-sm ${
                  r.authorKind === "OWNER"
                    ? "border-blue-100 bg-blue-50/70"
                    : "border-slate-200 bg-white"
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                  {r.authorKind === "OWNER" ? "Property manager" : "You"} ·{" "}
                  {new Date(r.createdAt).toLocaleString()}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-slate-700">{r.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
