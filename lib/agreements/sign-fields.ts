import { prisma } from "@/lib/prisma";
import {
  signFieldCreatesFromHtml,
} from "@/lib/agreements/sign-fields-html";

export * from "@/lib/agreements/sign-fields-html";

/** Server-only: sync AgreementSignField rows from HTML anchors. */
export async function syncAgreementSignFieldsForVersion(opts: {
  versionId: string;
  bodyHtml: string;
  includeOwner?: boolean;
}) {
  const creates = signFieldCreatesFromHtml(opts.bodyHtml, opts.includeOwner !== false);
  await prisma.agreementSignField.deleteMany({ where: { versionId: opts.versionId } });
  if (creates.length === 0) return;
  await prisma.agreementSignField.createMany({
    data: creates.map((c) => {
      const row: {
        versionId: string;
        recipientRole: "RENTER" | "OWNER";
        fieldType: "SIGNATURE" | "DATE";
        label: string;
        required: boolean;
        layout?: { fieldId: string; inline: boolean };
      } = {
        versionId: opts.versionId,
        recipientRole: c.recipientRole,
        fieldType: c.fieldType,
        label: c.label,
        required: c.required,
      };
      if ("layout" in c && c.layout) row.layout = c.layout;
      return row;
    }),
  });
}
