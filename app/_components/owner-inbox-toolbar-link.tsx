"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

function InboxGlyph() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <path d="M4 4h16v12H4V4z" stroke="currentColor" strokeWidth="1.8" />
      <path d="M4 16l4 4h8l4-4" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M4 6l8 6 8-6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" opacity="0.85" />
    </svg>
  );
}

/**
 * Owner utility bar inbox shortcut. Plan-gated styling when API reports Growth+ required.
 */
export function OwnerInboxToolbarLink({ pathname }: { pathname: string }) {
  const [planGated, setPlanGated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/messages", { cache: "no-store" });
        const data = (await res.json()) as { error?: string };
        if (cancelled) return;
        if (
          res.status === 403 &&
          typeof data.error === "string" &&
          data.error.includes("Inbox messaging starts on the Growth plan")
        ) {
          setPlanGated(true);
          return;
        }
        setPlanGated(false);
      } catch {
        if (!cancelled) setPlanGated(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const active = pathname.replace(/\/$/, "").startsWith("/messages");

  return (
    <Link
      href="/messages"
      className={`owner-inbox-toolbar-link admin-icon-button${active ? " is-active" : ""}${planGated ? " is-plan-locked" : ""}`.trim()}
      aria-label={planGated ? "Inbox — upgrade required for messaging" : "Messages"}
      title={
        planGated
          ? "Inbox is on Growth and Scale. Open to see upgrade options."
          : "Messages"
      }
    >
      <span className="admin-icon admin-icon--glyph" aria-hidden>
        <InboxGlyph />
      </span>
    </Link>
  );
}
