import type { InvoiceStatus, PaymentMethod } from "@/generated/prisma/client";
import PDFDocument from "pdfkit";
import { canUseReceiptPdfBranding } from "@/lib/plans";

export function asciiFileSlugForInvoicePdf(name: string) {
  const s = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s.-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 48);
  return s || "invoice";
}

const NXRENT_SITE = "https://nxrent.com";

/** Accent aligned with portal / reference-style invoices */
const ACCENT = "#2563eb";
const ACCENT_HEADER_BG = "#eff6ff";
const ACCENT_HEADER_TEXT = "#1e40af";
const LINE = "#e2e8f0";
const TEXT = "#0f172a";
const TEXT_MUTED = "#64748b";
const TEXT_SOFT = "#94a3b8";
const CARD_BG = "#f8fafc";

function paymentMethodLabel(m: PaymentMethod): string {
  const labels: Record<PaymentMethod, string> = {
    CASH: "Cash",
    CHECK: "Check",
    CARD: "Card",
    ACH: "ACH",
    ZELLE: "Zelle",
    VENMO: "Venmo",
    CASH_APP: "Cash App",
    MANUAL: "Other / manual",
  };
  return labels[m] ?? m;
}

function statusLabel(s: InvoiceStatus): string {
  if (s === "PENDING") return "Pending";
  if (s === "OVERDUE") return "Overdue";
  if (s === "PAID") return "Paid";
  if (s === "VOID") return "Void";
  return s;
}

type InvoiceReceiptPdfInput = {
  salonName: string;
  /** Starter: business name only on PDF. Growth+ may show logo when `logoBuffer` is set. */
  ownerPlan: string;
  logoBuffer?: Buffer | null;
  invoiceId: string;
  tenantName: string;
  locationName: string;
  suiteName: string | null;
  /** Salon “From” block: lines after business name (address, phone, email, etc.). */
  fromDetailLines?: string[];
  amount: number;
  status: InvoiceStatus;
  createdAt: Date;
  dueDate: Date | null;
  paidAt: Date | null;
  note: string | null;
  billingPeriodKey: string | null;
  payments: Array<{
    amount: number;
    method: PaymentMethod;
    createdAt: Date;
    receiptCode: string | null;
    note: string | null;
  }>;
};

/** Build address + contact lines for the PDF “From” column from location + owner. */
export function buildInvoiceFromDetailLines(opts: {
  address: string | null | undefined;
  city: string | null | undefined;
  state: string | null | undefined;
  zipCode: string | null | undefined;
  locationPhone?: string | null | undefined;
  ownerEmail: string | null | undefined;
  ownerContactName: string | null | undefined;
}): string[] {
  const lines: string[] = [];
  const street = opts.address?.trim();
  if (street) lines.push(street);
  const cityPart = [opts.city?.trim(), opts.state?.trim()].filter(Boolean).join(", ");
  const zip = opts.zipCode?.trim();
  const cityLine = [cityPart, zip].filter(Boolean).join(" ").trim();
  if (cityLine) lines.push(cityLine);
  const locPhone = opts.locationPhone?.trim();
  if (locPhone) lines.push(locPhone);
  const contact = opts.ownerContactName?.trim();
  if (contact) lines.push(contact);
  const em = opts.ownerEmail?.trim();
  if (em) lines.push(em);
  return lines;
}

function money(n: number) {
  return `$${Number(n).toFixed(2)}`;
}

function moneySigned(n: number) {
  const v = Math.abs(Number(n));
  const base = `$${v.toFixed(2)}`;
  return n < 0 ? `-${base}` : base;
}

function isPaidLikeStatus(status: InvoiceStatus) {
  return status === "PAID";
}

function statusBadgeColors(status: InvoiceStatus): { bg: string; fg: string } {
  if (status === "PAID") return { bg: "#ecfdf5", fg: "#047857" };
  if (status === "OVERDUE") return { bg: "#fef2f2", fg: "#b91c1c" };
  if (status === "VOID") return { bg: "#f1f5f9", fg: "#475569" };
  return { bg: "#eff6ff", fg: "#1d4ed8" }; // PENDING
}

function measureBadgeTextWidth(
  doc: InstanceType<typeof PDFDocument>,
  text: string,
  opts: { characterSpacing: number },
): number {
  // pdfkit widthOfString does not reliably account for characterSpacing across versions,
  // so we add spacing width manually.
  const base = doc.widthOfString(text);
  const extra = Math.max(0, text.length - 1) * opts.characterSpacing;
  return base + extra;
}

function parseCreditAppliedFromNote(note: string | null | undefined): number {
  if (!note) return 0;
  const m = note.match(/account\s+credit\s+applied:\s*\$([0-9]+(?:\.[0-9]{1,2})?)/i);
  const n = m ? Number(m[1]) : 0;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function stripCreditAppliedLine(note: string | null | undefined): string | null {
  const raw = note?.trim();
  if (!raw) return null;
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const kept = lines.filter((l) => !/^\s*account\s+credit\s+applied:/i.test(l.trim()));
  const out = kept.join("\n").trim();
  return out || null;
}

function drawColumn(
  doc: InstanceType<typeof PDFDocument>,
  startY: number,
  x: number,
  w: number,
  title: string,
  lines: string[],
): number {
  let y = startY;
  doc.font("Helvetica-Bold").fontSize(7).fillColor(ACCENT).text(title.toUpperCase(), x, y, { width: w, characterSpacing: 0.4 });
  y += 12;
  doc.font("Helvetica").fontSize(10).fillColor(TEXT);
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    doc.text(t, x, y, { width: w, lineGap: 2 });
    y += doc.heightOfString(t, { width: w, lineGap: 2 }) + 4;
  }
  return y;
}

export function renderInvoiceReceiptPdfBuffer(params: InvoiceReceiptPdfInput): Promise<Buffer> {
  const {
    salonName,
    ownerPlan,
    logoBuffer,
    invoiceId,
    tenantName,
    locationName,
    suiteName,
    fromDetailLines = [],
    amount,
    status,
    createdAt,
    dueDate,
    paidAt,
    note,
    billingPeriodKey,
    payments,
  } = params;

  const brand = salonName.trim() || "Business";
  const useLogo = Boolean(canUseReceiptPdfBranding(ownerPlan) && logoBuffer && logoBuffer.length > 0);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const margin = 48;
    const contentW = doc.page.width - margin * 2;
    const colGap = 28;
    const colW = (contentW - colGap) / 2;
    const leftX = margin;
    const rightX = margin + colW + colGap;

    const paidLike = isPaidLikeStatus(status) || Boolean(paidAt);
    const docTitle = paidLike ? "Receipt" : "Invoice";
    const creditApplied = parseCreditAppliedFromNote(note);
    const grossAmount = Math.round((amount + (creditApplied || 0)) * 100) / 100;

    // —— Brand header ——
    if (useLogo && logoBuffer) {
      try {
        const rowTop = doc.y;
        const logoW = 100;
        const logoH = 36;
        doc.image(logoBuffer, margin, rowTop, { fit: [logoW, logoH] });
        doc.fillColor(TEXT).fontSize(16).font("Helvetica-Bold");
        doc.text(brand, margin + logoW + 12, rowTop + 4, { width: contentW - logoW - 12, lineGap: 2 });
        doc.y = rowTop + Math.max(logoH, doc.heightOfString(brand, { width: contentW - logoW - 12 }) + 4) + 8;
        doc.x = margin;
      } catch {
        doc.fillColor(TEXT).fontSize(18).font("Helvetica-Bold").text(brand, { width: contentW });
        doc.moveDown(0.5);
      }
    } else {
      doc.fillColor(TEXT).fontSize(18).font("Helvetica-Bold").text(brand, { width: contentW });
      doc.moveDown(0.45);
    }

    // —— Title row: “Invoice/Receipt” left, status + meta right-aligned ——
    const titleRowTop = doc.y;
    const metaBlockW = Math.min(280, Math.floor(contentW * 0.52));
    const metaX = margin + contentW - metaBlockW;
    const titleW = contentW - metaBlockW - 16;
    doc.font("Helvetica-Bold").fontSize(22).fillColor(TEXT).text(docTitle, leftX, titleRowTop, {
      width: titleW,
      align: "left",
    });
    const titleH = doc.heightOfString(docTitle, { width: titleW });
    let metaY = titleRowTop;

    // Status badge (top-right)
    const badge = statusBadgeColors(status);
    const badgeText = statusLabel(status).toUpperCase();
    const badgeFontSize = 8;
    doc.font("Helvetica-Bold").fontSize(badgeFontSize);
    const badgeCharSpacing = 0.4;
    const badgeTextW = measureBadgeTextWidth(doc, badgeText, { characterSpacing: badgeCharSpacing });
    const badgePadX = 8;
    const badgePadY = 4;
    const badgeH = badgeFontSize + badgePadY * 2;
    const badgeW = Math.ceil(badgeTextW + badgePadX * 2 + 2); // +2 safety to avoid wrapping
    const badgeX = metaX + metaBlockW - badgeW;
    doc.save();
    doc.rect(badgeX, metaY, badgeW, badgeH).fill(badge.bg);
    doc.restore();
    doc.fillColor(badge.fg).text(badgeText, badgeX + badgePadX, metaY + badgePadY - 1, {
      width: badgeW - badgePadX * 2,
      align: "center",
      characterSpacing: badgeCharSpacing,
      lineBreak: false,
    });
    metaY += badgeH + 8;

    doc.font("Helvetica").fontSize(8).fillColor(TEXT_MUTED).text(`${docTitle} ID`, metaX, metaY, { width: metaBlockW, align: "right" });
    metaY += 11;
    doc.font("Courier").fontSize(8).fillColor(TEXT).text(invoiceId, metaX, metaY, { width: metaBlockW, align: "right" });
    metaY += doc.heightOfString(invoiceId, { width: metaBlockW }) + 6;
    doc.font("Helvetica").fontSize(9).fillColor(TEXT_MUTED);
    doc.text(`Issued ${createdAt.toLocaleDateString()}`, metaX, metaY, { width: metaBlockW, align: "right" });
    metaY += 12;
    doc.text(dueDate ? `Due ${dueDate.toLocaleDateString()}` : "Due —", metaX, metaY, {
      width: metaBlockW,
      align: "right",
    });
    metaY += 12;
    if (paidAt) {
      doc.text(`Paid ${paidAt.toLocaleDateString()}`, metaX, metaY, { width: metaBlockW, align: "right" });
      metaY += 12;
    }

    // Amount emphasis (balance due / paid)
    const amountLabel = paidLike ? "Amount paid" : "Balance due";
    doc.font("Helvetica").fontSize(8).fillColor(TEXT_MUTED).text(amountLabel.toUpperCase(), metaX, metaY, {
      width: metaBlockW,
      align: "right",
      characterSpacing: 0.8,
    });
    metaY += 12;
    doc.font("Helvetica-Bold").fontSize(16).fillColor(paidLike ? "#16a34a" : ACCENT).text(money(amount), metaX, metaY, {
      width: metaBlockW,
      align: "right",
    });
    metaY += 18;
    const titleBandBottom = Math.max(titleRowTop + titleH + 8, metaY);
    doc.y = titleBandBottom;
    doc.x = margin;
    doc.moveDown(0.35);

    // —— Two columns: to / from ——
    const yCols = doc.y;
    const toLines = [tenantName];
    if (suiteName) toLines.push(`Suite ${suiteName}`);
    toLines.push(locationName);
    const fromLines = [brand, ...fromDetailLines.map((l) => l.trim()).filter(Boolean)];
    const endL = drawColumn(doc, yCols, leftX, colW, "Invoice to", toLines);
    const endR = drawColumn(doc, yCols, rightX, colW, "From", fromLines);
    doc.y = Math.max(endL, endR) + 8;
    doc.x = margin;

    // —— Meta strip (compact) ——
    doc.save();
    const metaStripTop = doc.y;
    doc.rect(margin, metaStripTop, contentW, 26).fill(CARD_BG);
    doc.restore();
    doc.font("Helvetica").fontSize(8).fillColor(TEXT_MUTED);
    const metaBits = [
      billingPeriodKey ? `Period: ${billingPeriodKey}` : "",
      dueDate ? `Due: ${dueDate.toLocaleDateString()}` : "",
      paidAt ? `Paid: ${paidAt.toLocaleString()}` : "",
    ].filter(Boolean);
    doc.text(metaBits.join("   ·   "), margin + 10, metaStripTop + 8, { width: contentW - 20, lineGap: 3 });
    doc.y = metaStripTop + 26;
    doc.x = margin;
    doc.moveDown(0.75);

    // —— Line item table ——
    const tableHeaderH = 20;
    const rowH = 28;
    const tableTop = doc.y;
    const descColW = contentW * 0.66;
    const amtColW = contentW - descColW;

    doc.save();
    doc.rect(margin, tableTop, contentW, tableHeaderH).fill(ACCENT_HEADER_BG);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(8).fillColor(ACCENT_HEADER_TEXT);
    doc.text("DESCRIPTION", margin + 10, tableTop + 6, { width: descColW - 16 });
    doc.text("AMOUNT", margin + descColW, tableTop + 6, { width: amtColW - 10, align: "right" });

    const rowTop = tableTop + tableHeaderH;
    doc.strokeColor(LINE).lineWidth(0.5).moveTo(margin, rowTop).lineTo(margin + contentW, rowTop).stroke();
    doc.fillColor(TEXT).font("Helvetica").fontSize(10);
    const descText =
      stripCreditAppliedLine(note) ?? note?.trim().replace(/\r\n/g, "\n") ?? "Rent / charges for this period";
    const descPad = 8;
    const descInnerW = descColW - 16;

    const drawRow = (y: number, d: string, amtText: string, opts: { muted?: boolean } = {}) => {
      doc.font("Helvetica").fontSize(10).fillColor(TEXT);
      const bodyH = doc.heightOfString(d, { width: descInnerW, lineGap: 3 });
      const h = Math.max(rowH - 4, bodyH + descPad * 2);
      doc.text(d, margin + 10, y + descPad, { width: descInnerW, lineGap: 3 });
      doc
        .font("Helvetica-Bold")
        .fontSize(11)
        .fillColor(opts.muted ? TEXT_MUTED : TEXT)
        .text(amtText, margin + descColW, y + descPad, { width: amtColW - 10, align: "right" });
      doc.strokeColor(LINE).moveTo(margin, y + h).lineTo(margin + contentW, y + h).stroke();
      return y + h;
    };

    let cursorY = rowTop;
    if (creditApplied > 0.005 && grossAmount > amount) {
      cursorY = drawRow(cursorY, descText, money(grossAmount));
      cursorY = drawRow(cursorY, "Account credit applied", moneySigned(-creditApplied), { muted: true });
    } else {
      cursorY = drawRow(cursorY, descText, money(amount));
    }

    const belowRow = cursorY;
    doc.strokeColor(LINE).moveTo(margin, belowRow).lineTo(margin + contentW, belowRow).stroke();

    const totalBlockTop = belowRow + 10;
    doc.save();
    doc.rect(margin + descColW, totalBlockTop, amtColW, 46).fill(CARD_BG);
    doc.restore();
    doc.font("Helvetica").fontSize(9).fillColor(TEXT_MUTED).text("Total", margin + descColW, totalBlockTop + 8, {
      width: amtColW - 10,
      align: "right",
    });
    doc.font("Helvetica-Bold").fontSize(14).fillColor(ACCENT).text(money(amount), margin + descColW, totalBlockTop + 22, {
      width: amtColW - 10,
      align: "right",
    });
    doc.y = totalBlockTop + 54;
    doc.x = margin;

    // —— Payments ——
    if (payments.length > 0) {
      doc.moveDown(0.35);
      const payTop = doc.y;
      doc.save();
      doc.rect(margin, payTop, contentW, 18).fill(ACCENT_HEADER_BG);
      doc.restore();
      doc.font("Helvetica-Bold").fontSize(8).fillColor(ACCENT_HEADER_TEXT).text("PAYMENTS RECORDED", margin + 10, payTop + 5, {
        width: contentW - 20,
      });
      doc.y = payTop + 22;
      doc.x = margin;

      for (let i = 0; i < payments.length; i++) {
        const p = payments[i];
        if (i > 0) {
          doc.strokeColor("#f1f5f9").lineWidth(0.75).moveTo(margin, doc.y).lineTo(margin + contentW, doc.y).stroke();
          doc.moveDown(0.3);
        }
        doc
          .font("Helvetica")
          .fontSize(9)
          .fillColor(TEXT_MUTED)
          .text(`${money(p.amount)}  ·  ${p.createdAt.toLocaleString()}  ·  ${paymentMethodLabel(p.method)}`, {
            width: contentW,
          });
        if (p.receiptCode) {
          doc.moveDown(0.12);
          doc.fontSize(8).fillColor(TEXT_SOFT).text(`Receipt code: ${p.receiptCode}`, { width: contentW });
        }
        if (p.note?.trim()) {
          doc.moveDown(0.1);
          doc.fontSize(8).fillColor(TEXT_SOFT).text(p.note.trim(), { width: contentW });
        }
        doc.moveDown(0.35);
      }
    }

    doc.moveDown(0.9);
    doc.strokeColor(LINE).lineWidth(0.75).moveTo(margin, doc.y).lineTo(margin + contentW, doc.y).stroke();
    doc.moveDown(0.65);

    doc.font("Helvetica").fontSize(8).fillColor(TEXT_SOFT).text(
      "For questions about this document, contact your location personnel.",
      { width: contentW, align: "center", lineGap: 3 },
    );
    doc.moveDown(0.45);
    doc.font("Helvetica-Bold").fontSize(8).fillColor(ACCENT);
    doc.text("Powered by NXRENT.com", {
      width: contentW,
      align: "center",
      link: NXRENT_SITE,
      underline: true,
    });

    doc.end();
  });
}
