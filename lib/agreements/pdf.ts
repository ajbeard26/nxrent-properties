import PDFDocument from "pdfkit";
import { formatLeaseSignedAt } from "@/lib/lease-esign";
import { stampAgreementFieldsForPdf } from "@/lib/agreements/sign-fields";

function signatureDataToBuffer(dataUrl: string): Buffer | null {
  try {
    const parts = dataUrl.split(",");
    if (parts.length !== 2 || !parts[1]) return null;
    return Buffer.from(parts[1], "base64");
  } catch {
    return null;
  }
}

function htmlToPdfPlainText(html: string): string {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/td>/gi, "\t")
    .replace(/<hr\s*\/?>/gi, "\n────────────────────────\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

type AgreementPdfSigner = {
  name: string;
  email: string;
  role: string;
  signedName: string | null;
  signatureMethod: string | null;
  signatureData: string | null;
  signedAt: Date | null;
};

function roleLabel(role: string) {
  switch (role) {
    case "OWNER":
      return "Owner";
    case "RENTER":
      return "Renter";
    case "COUNTERSIGNER":
      return "Countersigner";
    case "WITNESS":
      return "Witness";
    default:
      return "Signer";
  }
}

function drawSignatureBlock(
  doc: InstanceType<typeof PDFDocument>,
  signer: AgreementPdfSigner,
  textWidth: number,
) {
  const legalName = signer.signedName?.trim() || signer.name;
  doc.fontSize(9).fillColor("#555555").text(roleLabel(signer.role).toUpperCase(), { width: textWidth, characterSpacing: 0.8 });
  doc.moveDown(0.35);

  if (signer.signatureData) {
    const buf = signatureDataToBuffer(signer.signatureData);
    if (buf) {
      try {
        const y = doc.y;
        doc.image(buf, 54, y, { fit: [260, 72] });
        doc.y = y + 76;
      } catch {
        doc.fontSize(16).fillColor("#111827").font("Helvetica-Oblique").text(legalName, { width: textWidth });
        doc.font("Helvetica");
      }
    } else {
      doc.fontSize(16).fillColor("#111827").font("Helvetica-Oblique").text(legalName, { width: textWidth });
      doc.font("Helvetica");
    }
  } else {
    doc.fontSize(16).fillColor("#111827").font("Helvetica-Oblique").text(legalName, { width: textWidth });
    doc.font("Helvetica");
  }

  doc.moveDown(0.35);
  const lineY = doc.y;
  doc.moveTo(54, lineY).lineTo(300, lineY).lineWidth(0.75).strokeColor("#111827").stroke();
  doc.moveDown(0.45);
  doc.fontSize(9).fillColor("#334155").text(`Signed by: ${legalName}`, { width: textWidth });
  if (signer.signedAt) {
    doc.fontSize(9).fillColor("#64748b").text(`Date & time: ${formatLeaseSignedAt(signer.signedAt)}`, {
      width: textWidth,
    });
  }
  doc.fontSize(8).fillColor("#94a3b8").text(`${signer.email} · ${signer.signatureMethod || "electronic"}`, {
    width: textWidth,
  });
  doc.moveDown(1);
}

export function renderAgreementFinalPdf(opts: {
  title: string;
  salonName: string;
  bodyHtml: string;
  signers: AgreementPdfSigner[];
  contentHash: string | null;
  completedAt: Date;
}): Promise<Buffer> {
  const { html: stampedHtml, rolesWithInlineSignature } = stampAgreementFieldsForPdf(
    opts.bodyHtml,
    opts.signers,
  );
  const body = htmlToPdfPlainText(stampedHtml);
  const appendixSigners = opts.signers.filter((s) => {
    const role = s.role === "COUNTERSIGNER" ? "OWNER" : s.role;
    return !rolesWithInlineSignature.has(role);
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 54, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const textWidth = doc.page.width - 108;

    doc.fillColor("#0f172a").fontSize(16).text(opts.title, { width: textWidth });
    doc.moveDown(0.35);
    doc.fontSize(10).fillColor("#64748b").text(opts.salonName, { width: textWidth });
    doc.moveDown(0.2);
    doc
      .fontSize(8)
      .fillColor("#94a3b8")
      .text(`Completed ${formatLeaseSignedAt(opts.completedAt)}${opts.contentHash ? ` · ${opts.contentHash}` : ""}`, {
        width: textWidth,
      });
    doc.moveDown(1);

    doc.fontSize(10).fillColor("#111827").text(body || "(Empty agreement body)", {
      width: textWidth,
      align: "left",
    });
    doc.moveDown(1.5);

    if (appendixSigners.length > 0) {
      doc
        .moveTo(54, doc.y)
        .lineTo(doc.page.width - 54, doc.y)
        .lineWidth(0.5)
        .strokeColor("#cbd5e1")
        .stroke();
      doc.moveDown(0.8);

      doc.fontSize(11).fillColor("#0f172a").text("Signatures", { width: textWidth });
      doc.moveDown(0.6);

      for (const signer of appendixSigners) {
        if (doc.y > doc.page.height - 160) doc.addPage();
        drawSignatureBlock(doc, signer, textWidth);
      }
    } else if (opts.signers.some((s) => s.signatureData)) {
      // Ink appendix for parties already stamped inline as text.
      doc
        .moveTo(54, doc.y)
        .lineTo(doc.page.width - 54, doc.y)
        .lineWidth(0.5)
        .strokeColor("#cbd5e1")
        .stroke();
      doc.moveDown(0.8);
      doc.fontSize(11).fillColor("#0f172a").text("Signature images", { width: textWidth });
      doc.moveDown(0.6);
      for (const signer of opts.signers) {
        if (!signer.signatureData) continue;
        if (doc.y > doc.page.height - 160) doc.addPage();
        drawSignatureBlock(doc, signer, textWidth);
      }
    }

    doc.end();
  });
}

export function renderAgreementCertificatePdf(opts: {
  title: string;
  salonName: string;
  documentId: string;
  contentHash: string | null;
  sentAt: Date | null;
  completedAt: Date;
  signers: AgreementPdfSigner[];
  auditLines: Array<{ at: Date; eventType: string; actorLabel: string | null }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 54, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const textWidth = doc.page.width - 108;

    doc.fillColor("#0f172a").fontSize(16).text("Certificate of completion", { width: textWidth });
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor("#334155").text(opts.title, { width: textWidth });
    doc.fontSize(9).fillColor("#64748b").text(opts.salonName, { width: textWidth });
    doc.moveDown(0.8);

    doc.fontSize(9).fillColor("#0f172a");
    doc.text(`Document ID: ${opts.documentId}`, { width: textWidth });
    if (opts.contentHash) doc.text(`Content hash: ${opts.contentHash}`, { width: textWidth });
    if (opts.sentAt) doc.text(`Sent: ${formatLeaseSignedAt(opts.sentAt)}`, { width: textWidth });
    doc.text(`Completed: ${formatLeaseSignedAt(opts.completedAt)}`, { width: textWidth });
    doc.moveDown(1);

    doc.fontSize(11).text("Signers", { width: textWidth });
    doc.moveDown(0.4);
    for (const s of opts.signers) {
      doc
        .fontSize(9)
        .fillColor("#334155")
        .text(
          `${roleLabel(s.role)} — ${s.signedName || s.name} <${s.email}>${
            s.signedAt ? ` · ${formatLeaseSignedAt(s.signedAt)}` : ""
          }`,
          { width: textWidth },
        );
    }

    doc.moveDown(1);
    doc.fontSize(11).fillColor("#0f172a").text("Audit trail", { width: textWidth });
    doc.moveDown(0.4);
    for (const line of opts.auditLines.slice(0, 80)) {
      if (doc.y > doc.page.height - 72) doc.addPage();
      doc
        .fontSize(8)
        .fillColor("#475569")
        .text(
          `${formatLeaseSignedAt(line.at)} · ${line.eventType}${line.actorLabel ? ` · ${line.actorLabel}` : ""}`,
          { width: textWidth },
        );
    }

    doc.moveDown(1.2);
    doc
      .fontSize(8)
      .fillColor("#94a3b8")
      .text(
        "This certificate was generated by NXRENT Documents & Agreements. Electronic signatures were collected with ESIGN/UETA consent, hashed signing links, and an immutable audit log.",
        { width: textWidth },
      );

    doc.end();
  });
}
