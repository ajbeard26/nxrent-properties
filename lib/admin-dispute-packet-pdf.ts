import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import type { DisputePacket, DisputePacketCase } from "@/lib/admin-dispute-packet";

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const INK = "#0f172a";
const MUTED = "#64748b";
const SOFT = "#94a3b8";
const LINE = "#e2e8f0";
const BLUE = "#2563eb";
const PAPER = "#f8fafc";
const PAGE_BOTTOM = 58;
const HEADER_H = 86;

type Doc = InstanceType<typeof PDFDocument>;

let cachedLogo: Buffer | null | undefined;

function nxrentLogo(): Buffer | null {
  if (cachedLogo !== undefined) return cachedLogo;
  const names = ["nxrent-logo-lockup.png", "nxrent-email-logo.png"];
  for (const name of names) {
    try {
      cachedLogo = readFileSync(path.join(process.cwd(), "public", name));
      return cachedLogo;
    } catch {
      /* try next */
    }
  }
  cachedLogo = null;
  return null;
}

function latin(value: string | null | undefined): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  const safe = text.replace(/[^\u0009\u000A\u000D\u0020-\u00ff]/g, "");
  return safe || "—";
}

function soft(value: string | null | undefined, every = 24): string {
  const n = Math.max(8, Math.floor(every));
  return latin(value).replace(new RegExp(`(\\S{${n}})`, "g"), "$1\u200b");
}

function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return latin(iso);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function day(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return latin(iso);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function contentWidth(doc: Doc): number {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function measureText(doc: Doc, text: string, width: number, font: string, size: number): number {
  doc.font(font).fontSize(size);
  return Math.max(11, doc.heightOfString(text, { width, lineGap: 2 }));
}

function drawHeader(doc: Doc, compiledAt: string) {
  const left = doc.page.margins.left;
  const width = contentWidth(doc);
  const logo = nxrentLogo();
  doc.save();
  doc.rect(0, 0, doc.page.width, HEADER_H).fill("#ffffff");
  if (logo) {
    try {
      doc.image(logo, left, 22, { fit: [168, 40], valign: "center" });
    } catch {
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(16).text("NXRENT", left, 34, { lineBreak: false });
    }
  } else {
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(16).text("NXRENT", left, 34, { lineBreak: false });
  }
  doc.fillColor(SOFT).font("Helvetica-Bold").fontSize(7).text("EVIDENCE PACKET", left + width - 160, 28, {
    width: 160,
    align: "right",
    characterSpacing: 0.8,
    lineBreak: false,
  });
  doc.fillColor(INK).font("Helvetica").fontSize(9).text(compiledAt, left + width - 160, 42, {
    width: 160,
    align: "right",
    lineBreak: false,
  });
  doc.fillColor(BLUE).rect(left, HEADER_H - 3, width, 2).fill();
  doc.restore();
}

function ensure(doc: Doc, y: number, height: number): number {
  if (y + height <= doc.page.height - PAGE_BOTTOM) return y;
  doc.addPage();
  return HEADER_H + 20;
}

function sectionTitle(doc: Doc, title: string, y: number): number {
  y = ensure(doc, y, 34);
  const left = doc.page.margins.left;
  doc.fillColor(BLUE).rect(left, y + 2, 2.5, 11).fill();
  doc.fillColor(INK).font("Helvetica-Bold").fontSize(11).text(title, left + 10, y, {
    width: contentWidth(doc) - 10,
    lineBreak: false,
  });
  return y + 22;
}

function facts(doc: Doc, rows: Array<[string, string]>, y: number): number {
  const left = doc.page.margins.left;
  const width = contentWidth(doc);
  const gap = 24;
  const colW = (width - gap) / 2;
  for (let i = 0; i < rows.length; i += 2) {
    const pair = [rows[i], rows[i + 1]].filter(Boolean) as Array<[string, string]>;
    const values = pair.map((row) => soft(row[1]));
    const heights = values.map((value) => 13 + measureText(doc, value, colW, "Helvetica", 9.5));
    const rowH = Math.max(32, ...heights) + 8;
    y = ensure(doc, y, rowH);
    pair.forEach((row, index) => {
      const x = left + index * (colW + gap);
      doc.fillColor(SOFT).font("Helvetica").fontSize(7.5).text(row[0], x, y, {
        width: colW,
        lineBreak: false,
      });
      doc.fillColor(INK).font("Helvetica").fontSize(9.5).text(values[index]!, x, y + 13, {
        width: colW,
        lineGap: 2,
      });
    });
    y += rowH;
  }
  return y + 4;
}

function stackFacts(doc: Doc, rows: Array<[string, string]>, y: number): number {
  const left = doc.page.margins.left;
  const width = contentWidth(doc);
  for (const [label, value] of rows) {
    const text = soft(value, 40);
    const valueH = measureText(doc, text, width, "Helvetica", 9.5);
    const rowH = 13 + valueH + 10;
    y = ensure(doc, y, rowH);
    doc.fillColor(SOFT).font("Helvetica").fontSize(7.5).text(label, left, y, { width, lineBreak: false });
    doc.fillColor(INK).font("Helvetica").fontSize(9.5).text(text, left, y + 13, { width, lineGap: 2 });
    y += rowH;
  }
  return y + 4;
}

function prose(doc: Doc, text: string, y: number): number {
  const left = doc.page.margins.left;
  const width = contentWidth(doc);
  const body = soft(text, 42);
  const height = measureText(doc, body, width, "Helvetica", 9.5);
  y = ensure(doc, y, height + 12);
  doc.fillColor(MUTED).font("Helvetica").fontSize(9.5).text(body, left, y, { width, lineGap: 3 });
  return y + height + 14;
}

function table(doc: Doc, headers: string[], rows: string[][], widths: number[], y: number): number {
  const left = doc.page.margins.left;
  const width = contentWidth(doc);
  const padX = 8;
  const padY = 7;

  const drawHead = (top: number) => {
    doc.rect(left, top, width, 22).fill(PAPER);
    let x = left;
    doc.fillColor(SOFT).font("Helvetica").fontSize(7.5);
    headers.forEach((header, index) => {
      doc.text(header, x + padX, top + 7, { width: widths[index]! - padX * 2, lineBreak: false });
      x += widths[index]!;
    });
    return top + 22;
  };

  const cellText = (cell: string, colW: number) => soft(cell, Math.max(10, Math.floor((colW - padX * 2) / 5)));
  const rowHeight = (row: string[]) => {
    const heights = row.map((cell, index) =>
      measureText(doc, cellText(cell, widths[index]!), widths[index]! - padX * 2, "Helvetica", 8),
    );
    return Math.max(24, Math.max(...heights) + padY * 2);
  };

  y = ensure(doc, y, 48);
  y = drawHead(y);
  if (rows.length === 0) {
    doc.fillColor(MUTED).font("Helvetica").fontSize(9).text("None on file.", left + padX, y + 8);
    return y + 28;
  }

  for (const row of rows) {
    const h = rowHeight(row);
    if (y + h > doc.page.height - PAGE_BOTTOM) {
      doc.addPage();
      y = drawHead(HEADER_H + 20);
    }
    let x = left;
    row.forEach((cell, index) => {
      doc.fillColor(INK).font("Helvetica").fontSize(8).text(cellText(cell, widths[index]!), x + padX, y + padY, {
        width: widths[index]! - padX * 2,
        lineGap: 1,
      });
      x += widths[index]!;
    });
    doc.strokeColor(LINE).lineWidth(0.5).moveTo(left, y + h).lineTo(left + width, y + h).stroke();
    y += h;
  }
  return y + 16;
}

function paintFooters(doc: Doc) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const y = doc.page.height - 36;
    doc.strokeColor(LINE).lineWidth(0.5).moveTo(48, y - 8).lineTo(doc.page.width - 48, y - 8).stroke();
    doc.fillColor(SOFT).font("Helvetica").fontSize(8).text(
      `NXRENT  ·  Confidential staff file  ·  Page ${i - range.start + 1} of ${range.count}`,
      48,
      y,
      { width: doc.page.width - 96, lineBreak: false },
    );
  }
}

export function renderDisputePacketPdf(packet: DisputePacket, disputeCase: DisputePacketCase): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 48, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const compiled = `${when(packet.generatedAt)} ET`;
    doc.on("pageAdded", () => drawHeader(doc, compiled));
    doc.info.Title = `NXRENT evidence packet — ${packet.owner.salonName}`;
    doc.info.Author = "NXRENT";

    drawHeader(doc, compiled);
    let y = HEADER_H + 22;
    const left = doc.page.margins.left;
    const width = contentWidth(doc);

    doc.fillColor(INK).font("Helvetica-Bold").fontSize(18).text(latin(packet.owner.salonName), left, y, { width });
    y += 24;
    doc.fillColor(MUTED).font("Helvetica").fontSize(10).text(
      `${latin(packet.owner.contactName)}  ·  ${latin(packet.owner.email)}`,
      left,
      y,
      { width },
    );
    y += 22;

    const hasCase = Object.values(disputeCase).some((value) => value.trim().length > 0);
    if (hasCase) {
      const caseRows: Array<[string, string]> = [
        ["Dispute", disputeCase.disputeId || "—"],
        ["Amount", disputeCase.amount ? `$${disputeCase.amount.replace(/^\$/, "")}` : "—"],
        ["Reason", disputeCase.reason || "—"],
        ["Network code", disputeCase.networkCode || "—"],
        ["Payment date", disputeCase.paidOn || "—"],
        ["Card", disputeCase.cardLast4 ? `···· ${disputeCase.cardLast4}` : "—"],
        ["Evidence due", disputeCase.evidenceDue || "—"],
        ["Customer", packet.owner.email],
      ];
      const colW = (width - 36) / 2;
      const lineH = 26;
      const boxHeight = 36 + Math.ceil(caseRows.length / 2) * lineH + 8;
      y = ensure(doc, y, boxHeight + 12);
      doc.roundedRect(left, y, width, boxHeight, 8).fill(PAPER);
      doc.fillColor(BLUE).font("Helvetica-Bold").fontSize(7.5).text("STRIPE CASE", left + 16, y + 12, {
        characterSpacing: 0.7,
        lineBreak: false,
      });
      caseRows.forEach((row, index) => {
        const x = left + 16 + (index % 2) * (colW + 4);
        const rowY = y + 32 + Math.floor(index / 2) * lineH;
        doc.fillColor(SOFT).font("Helvetica").fontSize(7).text(row[0], x, rowY, { width: colW, lineBreak: false });
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(9).text(soft(row[1], 20), x, rowY + 11, {
          width: colW,
          lineGap: 1,
        });
      });
      y += boxHeight + 18;
    }

    y = prose(
      doc,
      "Records NXRENT has for this owner: signup, the plan that was sold, charges collected, workspace use, support, and message logs. Internal staff notes are omitted. Match a plan-charge row to the disputed Stripe payment before upload.",
      y,
    );

    y = sectionTitle(doc, "Signup", y);
    y = facts(
      doc,
      [
        ["Salon", packet.owner.salonName],
        ["Contact", packet.owner.contactName],
        ["Email", packet.owner.email],
        ["Joined", when(packet.owner.joinedAt)],
        ["Signup", packet.owner.signupMethod],
        ["Signup status", packet.owner.signupStatus],
        ["Phone", packet.owner.phone || "—"],
        ["Team size", packet.owner.teamSize || "—"],
        ["Previous software", packet.owner.currentSoftware || "—"],
        ["Country / zone", `${packet.owner.country} · ${packet.owner.timeZone}`],
        ["Onboarding", packet.owner.onboarding],
        ["Login", packet.owner.login],
        ["Payment terms accepted", when(packet.owner.paymentTermsAcceptedAt)],
        ["Owner id", packet.owner.id],
      ],
      y,
    );

    const terms = packet.billingTermsAcceptance;
    const termsStatusLabel =
      terms.status === "accepted"
        ? "Accepted (current version)"
        : terms.status === "outdated"
          ? "Accepted older version"
          : "Not accepted";
    y = sectionTitle(doc, "Stripe plan cancel / refund acceptance", y);
    y = prose(
      doc,
      "Click-to-agree evidence for NXRENT SaaS subscription charges collected through Stripe. The owner acknowledged that renewals continue until canceled, access continues through the paid period, and mid-period cancel does not create a prorated refund right unless NXRENT agrees in writing.",
      y,
    );
    y = facts(
      doc,
      [
        ["Acceptance status", termsStatusLabel],
        ["Accepted at", when(terms.acceptedAt)],
        ["Accepted version", terms.acceptedVersion || "—"],
        ["Current version", terms.currentVersion],
      ],
      y,
    );
    y = prose(doc, "Disclosure shown at signup / subscription pay / in-app acknowledgment:", y);
    for (const bullet of terms.disclosureBullets) {
      const left = doc.page.margins.left;
      const width = contentWidth(doc);
      const body = soft(`• ${bullet}`, 42);
      const height = measureText(doc, body, width, "Helvetica", 9);
      y = ensure(doc, y, height + 8);
      doc.fillColor(INK).font("Helvetica").fontSize(9).text(body, left, y, { width, lineGap: 2 });
      y += height + 8;
    }
    y += 6;
    if (terms.audit.length > 0) {
      y = table(
        doc,
        ["Accepted", "Source", "IP"],
        terms.audit.map((row) => [when(row.createdAt), row.source, row.ip || "—"]),
        [160, 200, 156],
        y,
      );
    } else if (terms.acceptedAt) {
      y = prose(
        doc,
        "Owner record shows acceptance timestamp, but no audit rows were found for this workspace.",
        y,
      );
    } else {
      y = prose(
        doc,
        "No click-to-agree acceptance is on file for this owner. Prefer a signed acknowledgment or portal note before relying on cancel/refund terms in the Stripe response.",
        y,
      );
    }

    y = sectionTitle(doc, "Plan sold", y);
    y = facts(
      doc,
      [
        ["Plan", packet.subscription.planLabel],
        ["List price", packet.subscription.listPrice],
        ["Standing", packet.subscription.standing],
        ["Trial ended", when(packet.subscription.trialEndsAt)],
        ["Stripe", packet.subscription.stripeStatus],
        ["Customer", packet.subscription.stripeCustomerId || "—"],
        ["Subscription", packet.subscription.stripeSubscriptionId || "—"],
        ["Period end", when(packet.subscription.periodEnd)],
        ["Next charge", when(packet.subscription.nextChargeAt)],
        ["Discount", packet.subscription.foundingDiscount],
      ],
      y,
    );
    if (packet.subscription.standingNote) {
      y = prose(doc, `Standing note: ${packet.subscription.standingNote}`, y);
    }
    y = prose(doc, packet.service.summary, y);

    y = sectionTitle(doc, "Workspace in use", y);
    y = facts(
      doc,
      [
        ["Locations", String(packet.service.locationCount)],
        ["Suites", String(packet.service.suiteCount)],
        ["Renters", String(packet.service.renterCount)],
        ["Open renter invoices", `${packet.service.openInvoiceCount} · $${packet.service.openInvoiceTotal.toFixed(2)}`],
        ["Last online", when(packet.service.lastSeenAt)],
        ["Last IP", packet.service.lastSeenIp || "—"],
      ],
      y,
    );
    y = stackFacts(
      doc,
      [
        ["Login IP", packet.service.lastSecurityLoginIp || "—"],
        ["Browser", packet.service.lastSeenUserAgent || "—"],
      ],
      y,
    );
    y = prose(
      doc,
      "Open renter invoices are booth rent this salon bills its renters. They are separate from the NXRENT subscription charges below.",
      y,
    );
    y = table(
      doc,
      ["Location", "Place", "Suites", "Renters", "Added"],
      packet.service.locations.map((row) => [
        row.name,
        row.place,
        String(row.suites),
        String(row.renters),
        day(row.createdAt),
      ]),
      [150, 130, 70, 70, 96],
      y,
    );

    y = sectionTitle(doc, "NXRENT charges", y);
    y = table(
      doc,
      ["Paid", "Amount", "Plan", "Reason", "Stripe invoice"],
      packet.payments.map((row) => [
        day(row.paidAt),
        row.refundedCents > 0
          ? `${money(row.amountCents)} (${money(row.refundedCents)} refunded)`
          : money(row.amountCents),
        row.plan,
        row.billingReason || row.source,
        row.stripeInvoiceId || "—",
      ]),
      [78, 88, 70, 110, 170],
      y,
    );

    y = sectionTitle(doc, "Support tickets", y);
    if (packet.tickets.length === 0) {
      y = prose(doc, "No support tickets on this account.", y);
    }
    for (const ticket of packet.tickets) {
      y = ensure(doc, y, 48);
      const title = latin(`${ticket.number ? `#${ticket.number} · ` : ""}${ticket.subject}`);
      const titleH = measureText(doc, title, width, "Helvetica-Bold", 9.5);
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(9.5).text(title, left, y, { width });
      y += titleH + 4;
      doc.fillColor(MUTED).font("Helvetica").fontSize(8).text(`${day(ticket.createdAt)}  ·  ${latin(ticket.status)}`, left, y, {
        width,
      });
      y += 16;
      y = prose(doc, ticket.body || "No message body.", y);
      for (const reply of ticket.replies.filter((item) => !item.internal)) {
        y = prose(doc, `${day(reply.createdAt)} · ${reply.role}: ${reply.body}`, y);
      }
    }

    y = sectionTitle(doc, "AI support", y);
    if (packet.aiChats.length === 0) {
      y = prose(doc, "No AI support chats linked to this account.", y);
    } else {
      y = table(
        doc,
        ["Started", "Status", "IP", "Summary"],
        packet.aiChats.map((row) => [day(row.createdAt), row.status, row.visitorIp || "—", row.summary]),
        [78, 78, 150, 210],
        y,
      );
    }

    y = sectionTitle(doc, "Email log", y);
    y = table(
      doc,
      ["Sent", "Type", "Status", "Subject"],
      packet.emails.map((row) => [day(row.createdAt), row.type, row.status, row.subject]),
      [78, 110, 70, 258],
      y,
    );

    y = sectionTitle(doc, "SMS log", y);
    y = table(
      doc,
      ["Sent", "Type", "Status", "Message"],
      packet.sms.map((row) => [day(row.createdAt), row.type, row.status, row.body || "—"]),
      [78, 100, 70, 268],
      y,
    );

    y = sectionTitle(doc, "Workspace activity", y);
    y = table(
      doc,
      ["When", "Action", "Target", "Detail"],
      packet.activity.map((row) => [day(row.createdAt), row.action, row.target, row.detail || "—"]),
      [78, 140, 120, 178],
      y,
    );

    paintFooters(doc);
    doc.end();
  });
}
