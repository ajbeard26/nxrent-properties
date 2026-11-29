import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { publishPropertyNotice } from "@/lib/properties-notices";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const notices = await prisma.propertyNotice.findMany({
    where: { ownerId: ctx.ownerId, archivedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      status: true,
      publishedAt: true,
      createdAt: true,
      lease: {
        select: {
          id: true,
          unit: { select: { name: true } },
          property: { select: { name: true } },
        },
      },
      emails: {
        select: { status: true },
      },
    },
  });

  return noStoreJson({
    notices: notices.map((n) => ({
      id: n.id,
      title: n.title,
      status: n.status,
      publishedAt: n.publishedAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      leaseId: n.lease.id,
      propertyName: n.lease.property.name,
      unitName: n.lease.unit.name,
      emailStats: {
        queued: n.emails.filter((e) => e.status === "QUEUED" || e.status === "PAUSED").length,
        sent: n.emails.filter((e) => e.status === "SENT" || e.status === "DELIVERED").length,
        failed: n.emails.filter((e) => e.status === "FAILED" || e.status === "BOUNCED").length,
      },
    })),
  });
}

export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-notice-create", ctx.actorUserId, {
    perIp: 30,
    perUser: 20,
    windowMs: 60_000,
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    return noStoreJson({ error: "Invalid request body" }, { status: 400 });
  }

  try {
    const leaseId = asTrimmedString(body.leaseId, "leaseId", { min: 1, max: 80 });
    const title = asTrimmedString(body.title, "title", { min: 1, max: 200 });
    const noticeBody = asTrimmedString(body.body, "body", { min: 1, max: 20000 });
    const publish = body.publish === true;

    const lease = await prisma.propertyLease.findFirst({
      where: { id: leaseId, ownerId: ctx.ownerId, archivedAt: null },
      select: { id: true },
    });
    if (!lease) return noStoreJson({ error: "Lease not found" }, { status: 404 });

    const notice = await prisma.propertyNotice.create({
      data: {
        ownerId: ctx.ownerId,
        leaseId: lease.id,
        title,
        body: noticeBody,
        createdByUserId: ctx.actorUserId,
      },
      select: { id: true, title: true, status: true },
    });

    let queued = 0;
    if (publish) {
      const published = await publishPropertyNotice({
        ownerId: ctx.ownerId,
        noticeId: notice.id,
        actorUserId: ctx.actorUserId,
      });
      if ("error" in published) {
        return noStoreJson({ error: published.error, notice }, { status: published.status });
      }
      queued = published.queued;
    }

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: publish ? "properties.notice.published" : "properties.notice.drafted",
      targetType: "propertyNotice",
      targetId: notice.id,
      meta: { leaseId: lease.id, queued },
    });

    return noStoreJson({ notice: { ...notice, status: publish ? "PUBLISHED" : notice.status }, queued }, { status: 201 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
