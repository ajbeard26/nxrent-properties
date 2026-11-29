import PDFDocument from "pdfkit";
import { ITNX_CARE } from "@/lib/itnx-care";

const INK = "#0f172a";
const MUTED = "#64748b";
const SOFT = "#94a3b8";
const LINE = "#e2e8f0";
const PALE = "#f8fafc";
const BLUE = "#2563eb";
const BLUE_SOFT = "#eff6ff";
const WHITE = "#ffffff";

type Doc = InstanceType<typeof PDFDocument>;

function contentWidth(doc: Doc) {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function drawFooter(doc: Doc) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - 36;
    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    doc.strokeColor(LINE).lineWidth(0.6).moveTo(left, y - 10).lineTo(left + width, y - 10).stroke();
    doc
      .fillColor(SOFT)
      .font("Helvetica")
      .fontSize(8)
      .text(
        `NXRENT  ·  ${ITNX_CARE.name} add-on package  ·  Page ${i - range.start + 1} of ${range.count}`,
        left,
        y,
        { width, lineBreak: false },
      );
  }
}

function pill(doc: Doc, text: string, x: number, y: number) {
  const padX = 10;
  const h = 18;
  const w = doc.widthOfString(text) + padX * 2;
  doc.roundedRect(x, y, w, h, 9).fill(BLUE_SOFT);
  doc.fillColor(BLUE).font("Helvetica-Bold").fontSize(8).text(text, x + padX, y + 5, {
    lineBreak: false,
    characterSpacing: 0.4,
  });
  return w;
}

function card(
  doc: Doc,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: { fill?: string; stroke?: string },
) {
  doc.roundedRect(x, y, w, h, 12).fillAndStroke(opts?.fill ?? WHITE, opts?.stroke ?? LINE);
}

/**
 * One-page (or short) sales brief for the ITNX Care add-on.
 * Uses workspace wording — not salon-specific.
 */
export function renderItnxCarePackagePdf(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "LETTER",
      margin: 48,
      bufferPages: true,
      info: {
        Title: `NXRENT — ${ITNX_CARE.name} Add-On Package`,
        Author: "NXRENT",
        Subject: ITNX_CARE.tagline,
      },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = doc.page.margins.left;
    const width = contentWidth(doc);
    let y = 42;

    // Top brand bar
    doc.roundedRect(left, y, width, 56, 14).fill(INK);
    doc.fillColor(WHITE).font("Helvetica-Bold").fontSize(11).text("NXRENT", left + 18, y + 14, {
      lineBreak: false,
      characterSpacing: 1.2,
    });
    doc
      .fillColor("#93c5fd")
      .font("Helvetica")
      .fontSize(9)
      .text("ADD-ON PACKAGE", left + 18, y + 32, { lineBreak: false, characterSpacing: 0.8 });
    doc
      .fillColor(WHITE)
      .font("Helvetica-Bold")
      .fontSize(16)
      .text(ITNX_CARE.name, left + width - 150, y + 20, { width: 132, align: "right", lineBreak: false });
    y += 72;

    pill(doc, "NEW ADD-ON", left, y);
    y += 28;

    doc.fillColor(INK).font("Helvetica-Bold").fontSize(26).text(ITNX_CARE.tagline, left, y, {
      width: width * 0.92,
      lineGap: 2,
    });
    y = doc.y + 10;

    doc.fillColor(MUTED).font("Helvetica").fontSize(11).text(ITNX_CARE.summary, left, y, {
      width: width * 0.95,
      lineGap: 3,
    });
    y = doc.y + 18;

    // Pricing row
    const gap = 12;
    const colW = (width - gap) / 2;
    card(doc, left, y, colW, 118, { fill: BLUE_SOFT, stroke: "#bfdbfe" });
    doc.fillColor(BLUE).font("Helvetica-Bold").fontSize(8).text("STANDARD", left + 16, y + 16, {
      characterSpacing: 0.7,
      lineBreak: false,
    });
    doc
      .fillColor(INK)
      .font("Helvetica-Bold")
      .fontSize(28)
      .text(`$${ITNX_CARE.priceMonthlyUsd}`, left + 16, y + 36, { lineBreak: false });
    doc
      .fillColor(MUTED)
      .font("Helvetica")
      .fontSize(10)
      .text(ITNX_CARE.billingLabel, left + 16, y + 72, { width: colW - 32, lineGap: 2 });

    card(doc, left + colW + gap, y, colW, 118, { fill: WHITE, stroke: "#bfdbfe" });
    doc
      .fillColor(BLUE)
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("FOUNDING · 12 MONTH LOCK", left + colW + gap + 16, y + 16, {
        characterSpacing: 0.5,
        lineBreak: false,
      });
    doc
      .fillColor(INK)
      .font("Helvetica-Bold")
      .fontSize(28)
      .text(`$${ITNX_CARE.foundingPriceMonthlyUsd}`, left + colW + gap + 16, y + 36, {
        lineBreak: false,
      });
    doc
      .fillColor(MUTED)
      .font("Helvetica")
      .fontSize(10)
      .text(
        `Founding rate locked for ${ITNX_CARE.foundingLockMonths} months when you enroll as founding.`,
        left + colW + gap + 16,
        y + 72,
        { width: colW - 32, lineGap: 2 },
      );
    y += 134;

    // Remote + on-site
    const remoteH = 168;
    const onsiteH = 168;
    card(doc, left, y, colW, remoteH);
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(12).text("Remote support", left + 16, y + 16);
    doc
      .fillColor(MUTED)
      .font("Helvetica")
      .fontSize(9.5)
      .text(ITNX_CARE.remoteCoverage, left + 16, y + 34, { width: colW - 32 });
    let ry = y + 54;
    for (const line of ITNX_CARE.remoteIncludes) {
      doc.circle(left + 22, ry + 4, 2.2).fill(BLUE);
      doc
        .fillColor(INK)
        .font("Helvetica")
        .fontSize(10)
        .text(line, left + 32, ry, { width: colW - 48, lineGap: 1 });
      ry += 18;
    }

    card(doc, left + colW + gap, y, colW, onsiteH);
    doc
      .fillColor(INK)
      .font("Helvetica-Bold")
      .fontSize(12)
      .text("On-site visits", left + colW + gap + 16, y + 16);
    doc
      .fillColor(MUTED)
      .font("Helvetica")
      .fontSize(9.5)
      .text("Available anywhere in the US", left + colW + gap + 16, y + 34, {
        width: colW - 32,
      });

    const ox = left + colW + gap + 16;
    doc.roundedRect(ox, y + 56, colW - 32, 40, 8).fill(PALE);
    doc
      .fillColor(INK)
      .font("Helvetica-Bold")
      .fontSize(10)
      .text(ITNX_CARE.onsite.michiganLabel, ox + 12, y + 68, { width: colW - 56 });

    doc.roundedRect(ox, y + 104, colW - 32, 48, 8).fill(PALE);
    doc
      .fillColor(INK)
      .font("Helvetica")
      .fontSize(9.5)
      .text(ITNX_CARE.onsite.outsideMichigan, ox + 12, y + 114, {
        width: colW - 56,
        lineGap: 2,
      });
    y += remoteH + 18;

    // Highlights strip
    card(doc, left, y, width, 72, { fill: PALE });
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(10).text("At a glance", left + 16, y + 14);
    const chipW = (width - 48) / 2;
    ITNX_CARE.highlights.forEach((line, i) => {
      const cx = left + 16 + (i % 2) * chipW;
      const cy = y + 34 + Math.floor(i / 2) * 16;
      doc.circle(cx + 3, cy + 4, 2).fill(BLUE);
      doc.fillColor(MUTED).font("Helvetica").fontSize(9).text(line, cx + 12, cy, {
        width: chipW - 20,
        lineBreak: false,
      });
    });
    y += 90;

    // CTA banner
    doc.roundedRect(left, y, width, 78, 14).fill(BLUE);
    doc
      .fillColor(WHITE)
      .font("Helvetica-Bold")
      .fontSize(14)
      .text("Ready to add ITNX Care to your workspace?", left + 20, y + 18, {
        width: width - 40,
      });
    doc
      .fillColor("#dbeafe")
      .font("Helvetica")
      .fontSize(10)
      .text(
        `Request Care in NXRENT Support, or open Pricing → Add-ons → ${ITNX_CARE.name}. Checkout is coming soon.`,
        left + 20,
        y + 42,
        { width: width - 40, lineGap: 2 },
      );

    drawFooter(doc);
    doc.end();
  });
}
