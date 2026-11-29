import {
  sendOwnerRenterTaxStatementCopyEmail,
  sendRenterTaxStatementEmail,
} from "@/lib/email";
import { buildTenantTransactionExportRows } from "@/lib/tenant-transaction-export";
import {
  renderTenantTransactionPdfBuffer,
  tenantTransactionPdfFilename,
} from "@/lib/tenant-transaction-pdf";
import { prisma } from "@/lib/prisma";

type RenterTaxStatementContext = "move_out" | "tax_year";

type EmailRenterTaxStatementInput = {
  ownerId: string;
  ownerEmail?: string | null;
  salonName: string;
  tenantId: string;
  tenantName: string;
  tenantEmail: string;
  statementYear: number;
  context: RenterTaxStatementContext;
  copyToOwner?: boolean;
  moveOutDate?: Date | null;
};

type EmailRenterTaxStatementResult = {
  renterEmailed: boolean;
  ownerEmailed: boolean;
  rowCount: number;
  errors: string[];
};

export async function emailRenterTaxStatement(
  input: EmailRenterTaxStatementInput,
): Promise<EmailRenterTaxStatementResult> {
  const from = new Date(`${input.statementYear}-01-01T00:00:00.000Z`);
  const to = new Date(`${input.statementYear}-12-31T23:59:59.999Z`);
  const { rows } = await buildTenantTransactionExportRows({
    ownerId: input.ownerId,
    tenantId: input.tenantId,
    from,
    to,
  });

  let moveOutDate = input.moveOutDate ?? null;
  if (input.context === "move_out" && !moveOutDate) {
    const tenant = await prisma.tenant.findFirst({
      where: { id: input.tenantId },
      select: { moveOutDate: true },
    });
    moveOutDate = tenant?.moveOutDate ?? new Date();
  }

  const pdfBuffer = await renderTenantTransactionPdfBuffer({
    salonName: input.salonName,
    tenantName: input.tenantName,
    year: input.statementYear,
    context: input.context,
    moveOutDate,
    rows,
  });

  const filename = tenantTransactionPdfFilename(input.tenantName, input.statementYear);
  const attachment = { filename, content: pdfBuffer };
  const errors: string[] = [];
  let renterEmailed = false;
  let ownerEmailed = false;

  const renterResult = await sendRenterTaxStatementEmail({
    to: input.tenantEmail.trim(),
    tenantName: input.tenantName,
    salonName: input.salonName,
    year: input.statementYear,
    ownerId: input.ownerId,
    context: input.context,
    rowCount: rows.length,
    attachment,
  });

  if (renterResult.ok) {
    renterEmailed = true;
  } else if (renterResult.error) {
    errors.push(renterResult.error);
  }

  const ownerEmail = input.ownerEmail?.trim();
  if (input.copyToOwner && ownerEmail) {
    const ownerResult = await sendOwnerRenterTaxStatementCopyEmail({
      to: ownerEmail,
      tenantId: input.tenantId,
      tenantName: input.tenantName,
      salonName: input.salonName,
      year: input.statementYear,
      ownerId: input.ownerId,
      rowCount: rows.length,
      attachment,
    });

    if (ownerResult.ok) {
      ownerEmailed = true;
    } else if (ownerResult.error) {
      errors.push(`Owner copy: ${ownerResult.error}`);
    }
  }

  return { renterEmailed, ownerEmailed, rowCount: rows.length, errors };
}
