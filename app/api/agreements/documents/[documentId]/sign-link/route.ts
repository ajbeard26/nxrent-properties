import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgreementsOwner } from "@/lib/agreements/access";
import {
  AGREEMENT_SIGN_TOKEN_TTL_MS,
  issueAgreementSignToken,
  revokeRecipientSignTokens,
} from "@/lib/agreements/tokens";
import { isRateLimited } from "@/lib/rate-limit";
import { clientIpFromRequest } from "@/lib/client-ip";
import { appHref } from "@/lib/site-urls";

type Ctx = { params: Promise<{ documentId: string }> };

/**
 * POST /api/agreements/documents/[documentId]/sign-link
 * Mint a signing token for the owner's countersign recipient (when eligible).
 */
export async function POST(req: Request, ctx: Ctx) {
  const access = await requireAgreementsOwner(req, "tenants.write");
  if ("error" in access) return access.error;

  const ip = clientIpFromRequest(req);
  if (await isRateLimited(`owner-agreement-sign:${access.owner.id}:${ip}`, 30, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }

  const { documentId } = await ctx.params;
  const doc = await prisma.agreementDocument.findFirst({
    where: { id: documentId, ownerId: access.owner.id },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      recipients: {
        select: { id: true, role: true, status: true, signOrder: true },
      },
    },
  });
  if (!doc) return NextResponse.json({ error: "Agreement not found." }, { status: 404 });
  if (!["AWAITING", "PARTIAL"].includes(doc.status)) {
    return NextResponse.json({ error: "This agreement is not open for signatures." }, { status: 409 });
  }
  if (doc.expiresAt && doc.expiresAt.getTime() < Date.now()) {
    return NextResponse.json({ error: "This agreement has expired." }, { status: 409 });
  }

  const ownerRecipient = doc.recipients.find((r) => r.role === "OWNER" || r.role === "COUNTERSIGNER");
  if (!ownerRecipient) {
    return NextResponse.json({ error: "No owner signature is required on this agreement." }, { status: 400 });
  }
  if (["SIGNED", "DECLINED"].includes(ownerRecipient.status)) {
    return NextResponse.json({ error: "You have already finished signing." }, { status: 409 });
  }

  const myOrder = ownerRecipient.signOrder ?? 1;
  const waiting = doc.recipients.some(
    (r) =>
      r.id !== ownerRecipient.id &&
      (r.signOrder ?? 1) < myOrder &&
      r.status !== "SIGNED" &&
      r.status !== "DECLINED",
  );
  if (waiting) {
    return NextResponse.json(
      { error: "Waiting for an earlier signer before you can countersign." },
      { status: 409 },
    );
  }

  const now = new Date();
  const tokenExpiresAt = new Date(
    Math.min(
      doc.expiresAt?.getTime() ?? now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
      now.getTime() + AGREEMENT_SIGN_TOKEN_TTL_MS,
    ),
  );
  await revokeRecipientSignTokens(ownerRecipient.id);
  const rawToken = await issueAgreementSignToken(ownerRecipient.id, tokenExpiresAt);
  const path = `/sign/${encodeURIComponent(rawToken)}`;

  return NextResponse.json({
    success: true,
    path,
    url: appHref(path),
    token: rawToken,
  });
}
