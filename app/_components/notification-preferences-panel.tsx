"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_CATEGORY_ORDER,
  type NotificationCategory,
} from "@/lib/notification-preference-events";

type PrefRow = {
  eventType: string;
  email: boolean;
  push: boolean;
  inApp: boolean;
  sms: boolean;
};

type EventTypeMeta = {
  key: string;
  label: string;
  group: string;
  category?: NotificationCategory;
  emailOnly?: boolean;
  sms?: boolean;
};

const CHANNELS = [
  { id: "email" as const, label: "Email" },
  { id: "sms" as const, label: "SMS" },
  { id: "push" as const, label: "Push" },
  { id: "inApp" as const, label: "App" },
];

function PrefChannelSwitch({
  checked,
  busy,
  ariaLabel,
  onToggle,
}: {
  checked: boolean;
  busy: boolean;
  ariaLabel: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={busy}
      onClick={onToggle}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-wait disabled:opacity-60 ${
        checked ? "bg-slate-900" : "bg-slate-200"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function NotificationPreferencesPanel({
  apiPath = "/api/notifications/preferences",
  className = "",
  showCategoryHeaders = true,
}: {
  apiPath?: string;
  className?: string;
  showCategoryHeaders?: boolean;
}) {
  const [preferences, setPreferences] = useState<PrefRow[]>([]);
  const [eventTypes, setEventTypes] = useState<EventTypeMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  const fetchPrefs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiPath, { cache: "no-store", credentials: "include" });
      const data = (await res.json()) as { preferences?: PrefRow[]; eventTypes?: EventTypeMeta[] };
      if (res.ok) {
        setPreferences(data.preferences ?? []);
        setEventTypes(data.eventTypes ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [apiPath]);

  useEffect(() => {
    void fetchPrefs();
  }, [fetchPrefs]);

  const togglePref = useCallback(
    async (eventType: string, channel: "email" | "push" | "inApp" | "sms", value: boolean) => {
      setPreferences((prev) =>
        prev.map((p) => (p.eventType === eventType ? { ...p, [channel]: value } : p)),
      );
      const key = `${eventType}:${channel}`;
      setSaving(key);
      try {
        const res = await fetch(apiPath, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ updates: [{ eventType, [channel]: value }] }),
        });
        if (!res.ok) {
          setPreferences((prev) =>
            prev.map((p) => (p.eventType === eventType ? { ...p, [channel]: !value } : p)),
          );
        }
      } finally {
        setSaving(null);
      }
    },
    [apiPath],
  );

  const sections = useMemo(() => {
    if (!showCategoryHeaders) {
      const groups = Array.from(new Set(eventTypes.map((e) => e.group)));
      return groups.map((group) => ({
        key: group,
        label: group,
        events: eventTypes.filter((e) => e.group === group),
      }));
    }
    return NOTIFICATION_CATEGORY_ORDER.flatMap((category) => {
      const events = eventTypes.filter((e) => (e.category ?? "transactional") === category);
      if (!events.length) return [];
      return [{ key: category, label: NOTIFICATION_CATEGORY_LABELS[category], events }];
    });
  }, [eventTypes, showCategoryHeaders]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading preferences…
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="divide-y divide-slate-100">
        <div className="flex items-center gap-3 px-5 py-3">
          <span className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">
            Event
          </span>
          {CHANNELS.map((ch) => (
            <span
              key={ch.id}
              className="w-11 shrink-0 text-center text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400"
            >
              {ch.label}
            </span>
          ))}
        </div>

        {sections.map((section) => (
          <div key={section.key}>
            <div className="bg-slate-50/70 px-5 py-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">{section.label}</span>
            </div>
            {section.events.map((et) => {
              const pref = preferences.find((p) => p.eventType === et.key) ?? {
                eventType: et.key,
                email: true,
                push: true,
                inApp: true,
                sms: true,
              };
              return (
                <div key={et.key} className="flex items-center gap-2 px-5 py-3 transition hover:bg-slate-50/50 sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="text-sm text-slate-700">{et.label}</span>
                    {showCategoryHeaders ? (
                      <span className="mt-0.5 block text-[11px] text-slate-400">{et.group}</span>
                    ) : null}
                  </div>
                  {CHANNELS.map((ch) => {
                    const smsOff = ch.id === "sms" && !et.sms;
                    const pushAppOff = et.emailOnly && (ch.id === "push" || ch.id === "inApp");
                    const disabled = smsOff || pushAppOff;
                    const savingKey = `${et.key}:${ch.id}`;
                    const checked = disabled ? false : pref[ch.id];
                    return (
                      <div key={ch.id} className="flex w-11 shrink-0 items-center justify-center">
                        {disabled ? (
                          <span className="text-xs text-slate-300" aria-hidden>
                            —
                          </span>
                        ) : (
                          <PrefChannelSwitch
                            checked={checked}
                            busy={saving === savingKey}
                            ariaLabel={`${checked ? "Turn off" : "Turn on"} ${ch.label} notifications for ${et.label}`}
                            onToggle={() => void togglePref(et.key, ch.id, !checked)}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ))}

        <div className="px-5 py-3">
          <p className="text-xs leading-relaxed text-slate-400">
            <strong className="font-medium text-slate-600">Email</strong> uses your account address.{" "}
            <strong className="font-medium text-slate-600">SMS</strong> rent reminders need a verified mobile number and
            SMS turned on in the renter profile. Reply STOP to opt out. Reply HELP for help. Message
            frequency varies. Message and data rates may apply. See the{" "}
            <a href="/legal/sms-opt-in" className="font-medium text-slate-600 underline underline-offset-2">
              SMS opt-in
            </a>{" "}
            page.{" "}
            <strong className="font-medium text-slate-600">Push</strong> is the native app.{" "}
            <strong className="font-medium text-slate-600">App</strong> is this notification center.
          </p>
        </div>
      </div>
    </div>
  );
}
