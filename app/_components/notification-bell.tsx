"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { isDigestNotificationId } from "@/lib/notifications-digest-id";
import { safeInternalNextPath } from "@/lib/safe-internal-path";
import "./notification-bell.css";

type NotificationRow = {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

type NotificationResponse = {
  unreadCount: number;
  persistedUnreadCount: number;
  digest: NotificationRow[];
  notifications: NotificationRow[];
};

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M13.73 21a2 2 0 0 1-3.46 0"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NotificationBell({
  className = "",
  inboxHref,
  inboxLabel = "Open inbox",
  allNotificationsHref,
  bellHref,
  product = "salon",
}: {
  className?: string;
  /** When set, shows an inbox shortcut next to mark-all-read. */
  inboxHref?: string;
  inboxLabel?: string;
  /** Link to full notification center (paginated list). */
  allNotificationsHref?: string;
  /** When set, clicking the bell navigates instead of opening the dropdown. */
  bellHref?: string;
  /** Properties product uses ticket digest copy instead of salon workspace digests. */
  product?: "salon" | "properties";
}) {
  const isProperties = product === "properties";
  const [open, setOpen] = useState(false);
  const [useMobileSheet, setUseMobileSheet] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 900 : false,
  );
  const [data, setData] = useState<NotificationResponse>({
    unreadCount: 0,
    persistedUnreadCount: 0,
    digest: [],
    notifications: [],
  });
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const unread = data.unreadCount;
  const hasDigest = data.digest.length > 0;
  const hasPersisted = data.notifications.length > 0;
  const hasItems = hasDigest || hasPersisted;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications?limit=12", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as NotificationResponse;
      setData({
        unreadCount: next.unreadCount ?? 0,
        persistedUnreadCount: next.persistedUnreadCount ?? 0,
        digest: Array.isArray(next.digest) ? next.digest : [],
        notifications: Array.isArray(next.notifications) ? next.notifications : [],
      });
    } finally {
      setLoading(false);
    }
  }, []);

  async function markRead(ids: string[]) {
    const persisted = ids.filter((id) => !isDigestNotificationId(id));
    if (!persisted.length) return;
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_read", ids: persisted }),
    });
    await refresh();
  }

  async function markAllRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_all_read" }),
    });
    await refresh();
  }

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 30000);
    return () => window.clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(ev: PointerEvent) {
      const root = rootRef.current;
      if (!root) return;
      if (ev.target instanceof Node && root.contains(ev.target)) return;
      setOpen(false);
    }
    function onEscape(ev: KeyboardEvent) {
      if (ev.key === "Escape") setOpen(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  useEffect(() => {
    const syncViewportMode = () => setUseMobileSheet(window.innerWidth <= 900);
    syncViewportMode();
    window.addEventListener("resize", syncViewportMode);
    return () => window.removeEventListener("resize", syncViewportMode);
  }, []);

  function renderRow(n: NotificationRow, digest: boolean) {
    const isUnread = digest || !n.readAt;
    const row = (
      <div className={`notif-item ${isUnread ? "is-unread" : ""} ${digest ? "is-digest" : ""}`.trim()}>
        <div className="notif-item-main">
          <div className="notif-item-title">{n.title}</div>
          {n.body ? <div className="notif-item-body">{n.body}</div> : null}
          <div className="notif-item-meta">
            {digest
              ? isProperties
                ? "Open ticket"
                : "Live workspace list"
              : new Date(n.createdAt).toLocaleString()}
          </div>
        </div>
        {isUnread ? <span className="notif-dot" aria-hidden /> : null}
      </div>
    );

    const onActivate = () => {
      if (!digest) void markRead([n.id]);
    };

    const safeHref = safeInternalNextPath(n.href?.trim() || null);
    if (safeHref) {
      return (
        <Link key={n.id} href={safeHref} className="notif-item-link" onClick={onActivate}>
          {row}
        </Link>
      );
    }

    return (
      <button key={n.id} type="button" className="notif-item-link" onClick={onActivate}>
        {row}
      </button>
    );
  }

  return (
    <div ref={rootRef} className={`notif-root ${className}`.trim()}>
      {bellHref ? (
        <Link
          href={bellHref}
          className="notif-button"
          aria-label="Notifications"
          title="Notifications"
          onClick={() => setOpen(false)}
        >
          <BellIcon />
          {unread > 0 ? (
            <span className="notif-badge">{unread > 99 ? "99+" : unread}</span>
          ) : hasDigest ? (
            <span className="notif-badge notif-badge-digest">●</span>
          ) : null}
        </Link>
      ) : (
        <button
          type="button"
          className="notif-button"
          aria-label="Notifications"
          title="Notifications"
          onClick={() => setOpen((v) => !v)}
        >
          <BellIcon />
          {unread > 0 ? (
            <span className="notif-badge">{unread > 99 ? "99+" : unread}</span>
          ) : hasDigest ? (
            <span className="notif-badge notif-badge-digest">●</span>
          ) : null}
        </button>
      )}

      {open && !bellHref ? (
        <div
          className={`notif-panel ${useMobileSheet ? "notif-panel--mobile-sheet" : ""}`.trim()}
          role="dialog"
          aria-label="Notifications"
          style={
            useMobileSheet
              ? {
                  position: "fixed",
                  left: 0,
                  right: 0,
                  top: "calc(env(safe-area-inset-top, 0px) + var(--nx-mobile-topbar-offset, 64px))",
                  width: "auto",
                  maxHeight:
                    "calc(100dvh - (env(safe-area-inset-top, 0px) + var(--nx-mobile-topbar-offset, 64px)))",
                  borderRadius: "0 0 12px 12px",
                  zIndex: 180,
                }
              : undefined
          }
        >
          <div className="notif-head">
            <div className="notif-title">Notifications</div>
            <div className="notif-head-actions">
              {inboxHref ? (
                <Link
                  href={inboxHref}
                  className="notif-link notif-link--anchor"
                  onClick={() => setOpen(false)}
                >
                  {inboxLabel}
                </Link>
              ) : null}
              {allNotificationsHref ? (
                <Link
                  href={allNotificationsHref}
                  className="notif-link notif-link--anchor"
                  onClick={() => setOpen(false)}
                >
                  All notifications
                </Link>
              ) : null}
              <button
                type="button"
                className="notif-link"
                onClick={() => void markAllRead()}
                disabled={data.persistedUnreadCount === 0}
              >
                Mark all read
              </button>
              <button type="button" className="notif-link" onClick={() => setOpen(false)} aria-label="Close notifications">
                Close
              </button>
            </div>
          </div>

          <div
            className="notif-body"
            style={
              useMobileSheet
                ? {
                    maxHeight:
                      "calc(100dvh - (env(safe-area-inset-top, 0px) + var(--nx-mobile-topbar-offset, 64px) + 72px))",
                  }
                : undefined
            }
          >
            {loading && !hasItems ? (
              <div className="notif-empty">Loading…</div>
            ) : !hasItems ? (
              <div className="notif-empty">You’re all caught up.</div>
            ) : (
              <>
                {hasDigest ? (
                  <>
                    <div className="notif-section-label">Needs attention</div>
                    <div className="notif-list">{data.digest.map((n) => renderRow(n, true))}</div>
                  </>
                ) : null}
                {hasPersisted ? (
                  <>
                    {hasDigest ? <div className="notif-section-label">Updates</div> : null}
                    <div className="notif-list">{data.notifications.map((n) => renderRow(n, false))}</div>
                  </>
                ) : null}
                {hasDigest ? (
                  <p className="notif-foot">
                    {isProperties
                      ? "Open property tickets stay here until they’re resolved or closed."
                      : "Open invoices and open maintenance or support items stay here until they’re paid or closed."}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
