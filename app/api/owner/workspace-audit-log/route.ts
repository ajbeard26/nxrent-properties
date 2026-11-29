import type { Prisma } from "@/generated/prisma/client";
import { NextResponse } from "next/server";
import { getSessionUserLite } from "@/lib/session";
import { requireOwnerCtx } from "@/lib/owner-permissions";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 40;

/** Paginated owner workspace audit (money moves, etc.). */
export async function GET(req: Request) {
  const user = await getSessionUserLite();
  if (!user) {
    return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  }

  const ws = await gateOwnerOrTeamWorkspace(req, user);
  if (ws) return ws;

  const access = await requireOwnerCtx(user, "invoices.read");
  if ("error" in access) return access.error;

  const ctx = access.ctx;

  const url = new URL(req.url);
  const rawPage = Number(url.searchParams.get("page") || "1");
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  const skip = (page - 1) * PAGE_SIZE;

  const actionPrefix = url.searchParams.get("action")?.trim() ?? "";
  const fromRaw = url.searchParams.get("from")?.trim() ?? "";
  const toRaw = url.searchParams.get("to")?.trim() ?? "";
  const from = fromRaw ? new Date(fromRaw) : null;
  const to = toRaw ? new Date(toRaw) : null;

  const where: Prisma.OwnerWorkspaceAuditLogWhereInput = { ownerId: ctx.ownerId };
  if (actionPrefix) {
    where.action = { startsWith: actionPrefix };
  }
  const createdAt: Prisma.DateTimeFilter = {};
  if (from && !Number.isNaN(from.getTime())) {
    createdAt.gte = from;
  }
  if (to && !Number.isNaN(to.getTime())) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    createdAt.lte = end;
  }
  if (Object.keys(createdAt).length) {
    where.createdAt = createdAt;
  }

  const rows = await prisma.ownerWorkspaceAuditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip,
    take: PAGE_SIZE + 1,
    select: {
      id: true,
      action: true,
      targetType: true,
      targetId: true,
      meta: true,
      createdAt: true,
      actor: { select: { email: true, name: true } },
    },
  });

  const hasMore = rows.length > PAGE_SIZE;
  const slice = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const totalCount = await prisma.ownerWorkspaceAuditLog.count({ where });
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return NextResponse.json({
    items: slice.map((r) => ({
      id: r.id,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      meta: r.meta,
      createdAt: r.createdAt.toISOString(),
      actorLabel: r.actor?.name?.trim() || r.actor?.email || "System",
    })),
    page,
    pageSize: PAGE_SIZE,
    totalCount,
    totalPages,
    nextPage: hasMore ? page + 1 : null,
  });
}
