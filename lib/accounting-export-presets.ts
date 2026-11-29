type AccountingExportPreset = {
  id: string;
  label: string;
  description: string;
  columns: { key: string; header: string }[];
};

/** Column maps for owner CSV exports (QuickBooks / Xero friendly). */
export const ACCOUNTING_EXPORT_PRESETS: AccountingExportPreset[] = [
  {
    id: "nxrent",
    label: "NXRENT default",
    description: "Standard columns for reconciliation in a spreadsheet.",
    columns: [
      { key: "date", header: "Date" },
      { key: "tenant", header: "Renter" },
      { key: "invoiceRef", header: "Invoice" },
      { key: "amount", header: "Amount" },
      { key: "method", header: "Method" },
      { key: "status", header: "Status" },
      { key: "note", header: "Note" },
    ],
  },
  {
    id: "qbo",
    label: "QuickBooks Online",
    description: "Date, customer, amount, payment method, memo.",
    columns: [
      { key: "date", header: "Date" },
      { key: "tenant", header: "Customer" },
      { key: "amount", header: "Amount" },
      { key: "method", header: "Payment method" },
      { key: "invoiceRef", header: "Invoice no." },
      { key: "note", header: "Memo" },
    ],
  },
  {
    id: "xero",
    label: "Xero",
    description: "Contact, date, amount, reference, description.",
    columns: [
      { key: "tenant", header: "ContactName" },
      { key: "date", header: "Date" },
      { key: "amount", header: "Amount" },
      { key: "invoiceRef", header: "Reference" },
      { key: "method", header: "PaymentMethod" },
      { key: "note", header: "Description" },
    ],
  },
];

export function accountingPresetById(id: string): AccountingExportPreset {
  return ACCOUNTING_EXPORT_PRESETS.find((p) => p.id === id) ?? ACCOUNTING_EXPORT_PRESETS[0]!;
}

export function rowsToAccountingCsv(
  rows: Record<string, string>[],
  presetId: string,
): string {
  const preset = accountingPresetById(presetId);
  const escape = (v: string) => {
    const s = String(v ?? "");
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [
    preset.columns.map((c) => escape(c.header)).join(","),
    ...rows.map((row) => preset.columns.map((c) => escape(row[c.key] ?? "")).join(",")),
  ];
  return lines.join("\r\n");
}
