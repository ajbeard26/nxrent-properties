import { NextResponse } from "next/server";
import { getSessionUserLite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOwnerAccessContext } from "@/lib/owner-permissions";
import { buildOwnerDigest } from "@/lib/notifications-owner-digest";

/** Paginated persisted notifications + owner digest (when workspace access exists). */
export async function GET(req: Request) {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, Math.floor(Number(searchParams.get("page") || "1")) || 1);
  const pageSize = Math.min(100, Math.max(5, Math.floor(Number(searchParams.get("pageSize") || "10")) || 10));
  const unreadOnly = searchParams.get("filter") === "unread";
  const skip = (page - 1) * pageSize;
  const notificationWhere = { userId: user.id, ...(unreadOnly ? { readAt: null } : {}) };

  if (user.role === "ADMIN") {
    const [persistedTotal, persistedUnread, notifications] = await Promise.all([
      prisma.notification.count({ where: notificationWhere }),
      prisma.notification.count({ where: { userId: user.id, readAt: null } }),
      prisma.notification.findMany({
        where: notificationWhere,
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
        select: {
          id: true,
          title: true,
          body: true,
          href: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      digest: [],
      notifications,
      persistedTotal,
      persistedUnread,
      unreadOnly,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(persistedTotal / pageSize)),
    });
  }

  if (user.role !== "OWNER" && user.role !== "TENANT") {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const ctx = await getOwnerAccessContext(user);
  const digest = ctx ? await buildOwnerDigest(ctx.ownerId) : [];

  // Staff TENANT / OWNER with workspace: include digest. Pure renters: persisted only.
  if (!ctx && user.role === "OWNER") {
    return NextResponse.json({ error: "No workspace access" }, { status: 403 });
  }

  const [persistedTotal, persistedUnread, notifications] = await Promise.all([
    prisma.notification.count({ where: notificationWhere }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.notification.findMany({
      where: notificationWhere,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        title: true,
        body: true,
        href: true,
        readAt: true,
        createdAt: true,
      },
    }),
  ]);

  return NextResponse.json({
    digest,
    notifications,
    persistedTotal,
    persistedUnread,
    unreadOnly,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(persistedTotal / pageSize)),
  });
}
