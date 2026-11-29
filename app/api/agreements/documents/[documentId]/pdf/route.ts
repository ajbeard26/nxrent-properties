import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import { readAgreementPdfByRelativePath } from "@/lib/agreements/storage";
import { recordAgreementAudit, requestUserAgent } from "@/lib/agreements/audit";
import { clientIpFromRequest } from "@/lib/client-ip";

type Ctx = { params: Promise<{ documentId: string }> };

/** GET /api/agreements/documents/[documentId]/pdf?kind=final|certificate */
export async function GET(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.read");
  if ("error" in access) return access.error;
  const { documentId } = await ctx.params;

  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") === "certificate" ? "certificate" : "final";

  const doc = await prisma.agreementDocument.findFirst({
    where: { id: documentId, ownerId: access.owner.id },
    select: {
      id: true,
      title: true,
      status: true,
      finalizedPdfPath: true,
      certificatePdfPath: true,
    },
  });
  if (!doc) return new NextResponse("Not found", { status: 404 });
  if (doc.status !== "COMPLETED") {
    return new NextResponse("PDF is available after all parties have signed.", { status: 409 });
  }

  const relative = kind === "certificate" ? doc.certificatePdfPath : doc.finalizedPdfPath;
  if (!relative) return new NextResponse("PDF not found on disk.", { status: 404 });

  const buffer = await readAgreementPdfByRelativePath(relative);
  if (!buffer) return new NextResponse("PDF not found on disk.", { status: 404 });

  await recordAgreementAudit({
    documentId: doc.id,
    eventType: "DOWNLOADED",
    actorLabel: access.owner.name || access.owner.salonName || "Owner",
    actorUserId: access.user?.id ?? null,
    metadata: { kind },
    ip: clientIpFromRequest(req),
    userAgent: requestUserAgent(req),
  });

  const slug = doc.title
    .replace(/[^\w\s.-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60) || "agreement";
  const filename = kind === "certificate" ? `${slug}-certificate.pdf` : `${slug}-signed.pdf`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
