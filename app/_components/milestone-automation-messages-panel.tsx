"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Gift, Loader2, PartyPopper, Sparkles } from "lucide-react";
import { MILESTONE_AUTOMATION_DEFAULTS } from "@/lib/milestone-automation-messages";
import {
  WORKSPACE_BADGE_INFO_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
} from "@/lib/workspace-ui";

export type MilestoneAutomationDraft = {
  birthday: string;
  renterAnniversary: string;
};

type Props = {
  draft: MilestoneAutomationDraft;
  saved: MilestoneAutomationDraft;
  onChange: (next: MilestoneAutomationDraft) => void;
  onSaved: () => void | Promise<void>;
  id?: string;
};

export function MilestoneAutomationMessagesPanel({
  draft,
  saved,
  onChange,
  onSaved,
  id = "renter-messages",
}: Props) {
  const [saveErr, setSaveErr] = useState("");
  const [saving, setSaving] = useState(false);

  const dirty = useMemo(
    () => draft.birthday !== saved.birthday || draft.renterAnniversary !== saved.renterAnniversary,
    [draft, saved],
  );

  async function save() {
    setSaveErr("");
    setSaving(true);
    try {
      const res = await fetch("/api/owner/milestone-automation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          milestoneAutomation: {
            birthday: draft.birthday,
            renterAnniversary: draft.renterAnniversary,
          },
        }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) {
        setSaveErr(j.error || "Could not save messages");
        return;
      }
      await onSaved();
    } catch {
      setSaveErr("Could not save messages");
    } finally {
      setSaving(false);
    }
  }

  async function clearCustom() {
    setSaveErr("");
    setSaving(true);
    try {
      const res = await fetch("/api/owner/milestone-automation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          milestoneAutomation: { birthday: "", renterAnniversary: "" },
        }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) {
        setSaveErr(j.error || "Could not reset messages");
        return;
      }
      await onSaved();
    } catch {
      setSaveErr("Could not reset messages");
    } finally {
      setSaving(false);
    }
  }

  const fields = [
    {
      key: "birthday" as const,
      label: "Renter birthday",
      hint: "Sent on the renter's birthday.",
      icon: PartyPopper,
    },
    {
      key: "renterAnniversary" as const,
      label: "Work anniversary",
      hint: "Sent on their salon work anniversary.",
      icon: Gift,
    },
  ] as const;

  return (
    <section
      id={id}
      className={`${WORKSPACE_PANEL_CLASS} onboarding-messages-panel scroll-mt-24 overflow-hidden`}
      aria-labelledby={`${id}-title`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-blue-50 text-blue-600">
            <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">Automation</p>
            <h2 id={`${id}-title`} className="mt-0.5 text-sm font-semibold tracking-tight text-slate-900">
              Messages to renters
            </h2>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-slate-500">
              Customize birthday and work-anniversary notes. Clear custom copy to restore defaults.
            </p>
          </div>
        </div>
        <span className={WORKSPACE_BADGE_INFO_CLASS}>Editable</span>
      </div>

      <div className="grid grid-cols-1 gap-3 px-5 py-4 lg:grid-cols-2">
        {fields.map(({ key, label, hint, icon: Icon }) => (
          <div
            key={key}
            className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-slate-200/90 bg-slate-50/40 p-3.5"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white text-slate-500 shadow-sm ring-1 ring-slate-200/80">
                <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-slate-800">{label}</p>
                <p className="text-[12px] text-slate-500">{hint}</p>
              </div>
            </div>
            <textarea
              value={draft[key]}
              onChange={(e) => onChange({ ...draft, [key]: e.target.value })}
              rows={5}
              maxLength={4000}
              className={`${WORKSPACE_INPUT_CLASS} min-h-[120px] resize-y py-2.5 leading-relaxed`}
              aria-label={`${label} message`}
            />
          </div>
        ))}
      </div>

      {saveErr ? (
        <div
          className="mx-5 mb-0 flex items-center gap-2 rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
          role="alert"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {saveErr}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3.5">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          Save messages
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...MILESTONE_AUTOMATION_DEFAULTS })}
          disabled={saving}
          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
        >
          Revert to defaults
        </button>
        <button
          type="button"
          onClick={() => void clearCustom()}
          disabled={saving}
          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
        >
          Clear custom copy
        </button>
      </div>
    </section>
  );
}
