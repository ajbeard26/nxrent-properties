import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import {
  agreementAuditRowsToCsv,
  loadAgreementAuditExport,
} from "@/lib/agreements/audit-export";
import { recordAgreementAudit, requestUserAgent } from "@/lib/agreements/audit";
import { clientIpFromRequest } from "@/lib/client-ip";

/** GET /api/agreements/audit-export?format=csv|json&days=90&documentId=optional */
export async function GET(req: Request) {
  const access = await requireAgreementsOwner(req, "tenants.read");
  if ("error" in access) return access.error;

  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  const days = Number(url.searchParams.get("days") || 90);
  const documentId = url.searchParams.get("documentId")?.trim() || null;

  if (documentId) {
    const owned = await prisma.agreementDocument.findFirst({
      where: { id: documentId, ownerId: access.owner.id },
      select: { id: true },
    });
    if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const rows = await loadAgreementAuditExport({
    ownerId: access.owner.id,
    documentId,
    days,
  });

  if (documentId) {
    await recordAgreementAudit({
      documentId,
      eventType: "DOWNLOADED",
      actorLabel: access.owner.name || access.owner.salonName || "Owner",
      actorUserId: access.user?.id ?? null,
      metadata: { kind: "audit_export", format, days, rowCount: rows.length },
      ip: clientIpFromRequest(req),
      userAgent: requestUserAgent(req),
    });
  }

  if (format === "json") {
    return NextResponse.json({
      days: Number.isFinite(days) ? days : 90,
      documentId,
      rowCount: rows.length,
      rows,
    });
  }

  const csv = agreementAuditRowsToCsv(rows);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = documentId
    ? `agreement-audit-${documentId.slice(0, 8)}-${stamp}.csv`
    : `agreements-audit-${stamp}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
