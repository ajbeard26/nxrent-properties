import PDFDocument from "pdfkit";
import type { TenantTransactionExportRow } from "@/lib/tenant-transaction-export";
import { summarizeTenantTransactionRows } from "@/lib/tenant-transaction-export";

const TEXT = "#0f172a";
const TEXT_MUTED = "#64748b";
const LINE = "#e2e8f0";
const HEADER_BG = "#f8fafc";

type TenantTransactionPdfInput = {
  salonName: string;
  tenantName: string;
  year: number;
  context: "move_out" | "tax_year";
  moveOutDate?: Date | null;
  rows: TenantTransactionExportRow[];
};

function money(n: number) {
  return `$${Number(n).toFixed(2)}`;
}

function formatDisplayDate(isoYmd: string) {
  const d = new Date(`${isoYmd}T12:00:00.000Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function rowAmountLabel(row: TenantTransactionExportRow): string {
  if (row.direction === "voided") return "$0.00";
  if (row.direction === "paid") return `-${money(row.amount)}`;
  if (row.direction === "credit_applied") return `-${money(row.amount)}`;
  return money(row.amount);
}

export function tenantTransactionPdfFilename(tenantName: string, year: number): string {
  const slug = tenantName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `nxrent-${slug || "renter"}-${year}-statement.pdf`;
}

export async function renderTenantTransactionPdfBuffer(
  input: TenantTransactionPdfInput,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 54 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const title =
      input.context === "move_out" ? "Final Transaction Statement" : "Transaction Statement";
    const { charged, paid, net } = summarizeTenantTransactionRows(input.rows);

    doc.fillColor(TEXT).fontSize(22).text(title);
    doc.moveDown(0.35);
    doc.fillColor(TEXT_MUTED).fontSize(11).text(input.salonName);
    doc.moveDown(1);

    doc.fillColor(TEXT).fontSize(10);
    doc.text(`Renter: ${input.tenantName}`);
    doc.text(`Tax year: ${input.year}`);
    if (input.context === "move_out" && input.moveOutDate) {
      doc.text(
        `Move-out date: ${input.moveOutDate.toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        })}`,
      );
    }
    doc.text(`Generated: ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`);

    doc.moveDown(1);
    const summaryY = doc.y;
    const colW = (doc.page.width - doc.page.margins.left - doc.page.margins.right) / 3;
    const labels = ["Total charged", "Total paid", "Net balance"];
    const values = [money(charged), money(paid), money(net)];
    for (let i = 0; i < 3; i++) {
      const x = doc.page.margins.left + i * colW;
      doc
        .roundedRect(x, summaryY, colW - 8, 52, 6)
        .fillAndStroke(HEADER_BG, LINE);
      doc.fillColor(TEXT_MUTED).fontSize(8).text(labels[i], x + 10, summaryY + 10, { width: colW - 20 });
      doc.fillColor(TEXT).fontSize(13).text(values[i], x + 10, summaryY + 26, { width: colW - 20 });
    }
    doc.y = summaryY + 68;

    doc.moveDown(0.5);
    doc.fillColor(TEXT_MUTED).fontSize(9).text(
      `${input.rows.length} transaction${input.rows.length === 1 ? "" : "s"} in ${input.year}`,
    );
    doc.moveDown(0.75);

    const tableLeft = doc.page.margins.left;
    const tableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const cols = [
      { label: "Date", width: 0.14 },
      { label: "Type", width: 0.14 },
      { label: "Description", width: 0.38 },
      { label: "Period", width: 0.14 },
      { label: "Amount", width: 0.2 },
    ];

    function drawTableHeader() {
      const y = doc.y;
      doc.rect(tableLeft, y, tableWidth, 22).fill(HEADER_BG);
      let x = tableLeft + 8;
      doc.fillColor(TEXT_MUTED).fontSize(8);
      for (const col of cols) {
        const w = tableWidth * col.width - 8;
        doc.text(col.label, x, y + 7, { width: w, lineBreak: false });
        x += tableWidth * col.width;
      }
      doc.y = y + 26;
    }

    drawTableHeader();

    if (input.rows.length === 0) {
      doc.fillColor(TEXT_MUTED).fontSize(10).text("No transactions recorded for this tax year.");
    } else {
      for (const row of input.rows) {
        if (doc.y > doc.page.height - doc.page.margins.bottom - 40) {
          doc.addPage();
          drawTableHeader();
        }
        const startY = doc.y;
        let x = tableLeft + 8;
        const cells = [
          formatDisplayDate(row.date),
          row.type,
          row.description,
          row.billingPeriod || "—",
          rowAmountLabel(row),
        ];
        let maxH = 16;
        doc.fillColor(TEXT).fontSize(9);
        for (let i = 0; i < cols.length; i++) {
          const w = tableWidth * cols[i].width - 8;
          const h = doc.heightOfString(cells[i], { width: w });
          maxH = Math.max(maxH, h);
          doc.text(cells[i], x, startY, { width: w, lineGap: 1 });
          x += tableWidth * cols[i].width;
        }
        doc
          .moveTo(tableLeft, startY + maxH + 6)
          .lineTo(tableLeft + tableWidth, startY + maxH + 6)
          .strokeColor(LINE)
          .lineWidth(0.5)
          .stroke();
        doc.y = startY + maxH + 10;
      }
    }

    doc.moveDown(1.5);
    doc
      .fillColor(TEXT_MUTED)
      .fontSize(8)
      .text(
        "This statement summarizes invoices, payments, and account credits for tax and bookkeeping. Generated by NXRENT.",
        { align: "center" },
      );

    doc.end();
  });
}
