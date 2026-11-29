import { getSessionUserLite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { InputValidationError, readJsonObject } from "@/lib/api-input";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import type { OwnerDigestRow } from "@/lib/notifications-owner-digest";
import { buildPropertiesOwnerDigest } from "@/lib/notifications-properties-digest";
import { isDigestNotificationId } from "@/lib/notifications-digest-id";

export async function GET(req: Request) {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Math.max(Number(searchParams.get("limit") || "12"), 1), 50);

  // Properties product: open property tickets, not salon booth-rent digests.
  let digest: OwnerDigestRow[] = [];
  if (user.role === "OWNER" || user.role === "TENANT") {
    const ctx = await getOwnerAccessContext(user);
    if (ctx) {
      digest = await buildPropertiesOwnerDigest(ctx.ownerId);
    }
  }

  const digestTake = Math.min(digest.length, limit);
  const persistedTake = Math.max(0, limit - digestTake);

  const [persistedUnread, persistedNotifications] = await Promise.all([
    prisma.notification.count({
      where: { userId: user.id, readAt: null },
    }),
    persistedTake > 0
      ? prisma.notification.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
          take: persistedTake,
          select: {
            id: true,
            title: true,
            body: true,
            href: true,
            readAt: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const digestSlice = digest.slice(0, digestTake);

  return NextResponse.json({
    unreadCount: persistedUnread,
    persistedUnreadCount: persistedUnread,
    digest: digestSlice,
    notifications: persistedNotifications,
  });
}

const MAX_MARK_READ_IDS = 200;

export async function PATCH(req: Request) {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  // Persisted mark/delete is per-user. Only apply workspace standing gates when the
  // account is linked to an owner workspace (owners + dual-role staff). Pure portal
  // renters must still be able to clear their own security alerts.
  const ownerCtx = user.role === "OWNER" || user.role === "TENANT" ? await getOwnerAccessContext(user) : null;
  if (ownerCtx) {
    const ownerWs = await gateOwnerOrTeamWorkspace(req, user);
    if (ownerWs) return ownerWs;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (e) {
    if (e instanceof InputValidationError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";

  if (action === "mark_all_read") {
    await prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  }

  if (action === "mark_read") {
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds
      .map((x: unknown) => String(x).trim())
      .filter((id) => id.length > 0 && id.length <= 128);
    if (!ids.length) return NextResponse.json({ error: "ids required" }, { status: 400 });
    if (ids.length > MAX_MARK_READ_IDS) {
      return NextResponse.json({ error: `At most ${MAX_MARK_READ_IDS} ids per request` }, { status: 400 });
    }

    const persistedIds = ids.filter((id: string) => !isDigestNotificationId(id));
    if (persistedIds.length) {
      await prisma.notification.updateMany({
        where: { userId: user.id, id: { in: persistedIds }, readAt: null },
        data: { readAt: new Date() },
      });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "delete_read") {
    await prisma.notification.deleteMany({
      where: { userId: user.id, readAt: { not: null } },
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
