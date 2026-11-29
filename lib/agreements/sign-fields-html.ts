type AgreementInlineFieldType = "SIGNATURE" | "DATE";

type AgreementInlineFieldRole = "RENTER" | "OWNER";

type ParsedAgreementField = {
  fieldId: string;
  role: AgreementInlineFieldRole;
  fieldType: AgreementInlineFieldType;
  label: string;
};

type AgreementFieldSignerStamp = {
  role: string;
  status?: string;
  signedName: string | null;
  signatureData: string | null;
  signedAt: Date | string | null;
};

const FIELD_SPAN_RE =
  /<span\b[^>]*\bdata-agreement-field\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/span>/gi;

/** Browser + Node safe id (no node:crypto — safe for client bundles). */
function newFieldId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function agreementFieldLabel(role: AgreementInlineFieldRole, fieldType: AgreementInlineFieldType) {
  const who = role === "OWNER" ? "Owner" : "Renter";
  return fieldType === "DATE" ? `${who} date signed` : `${who} signature`;
}

function normalizeFieldType(raw: string): AgreementInlineFieldType | null {
  const v = String(raw || "").trim().toUpperCase();
  if (v === "SIGNATURE" || v === "DATE") return v;
  return null;
}

function normalizeRole(raw: string): AgreementInlineFieldRole | null {
  const v = String(raw || "").trim().toUpperCase();
  if (v === "RENTER" || v === "OWNER") return v;
  return null;
}

function attr(html: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i");
  const m = html.match(re);
  return m?.[1] ?? null;
}

/** Ensure every agreement-field span has a stable data-field-id. */
export function ensureAgreementFieldIds(html: string): string {
  return String(html || "").replace(FIELD_SPAN_RE, (full) => {
    const fieldType = normalizeFieldType(attr(full, "data-agreement-field") || "");
    const role = normalizeRole(attr(full, "data-role") || "");
    if (!fieldType || !role) return full;
    const existing = attr(full, "data-field-id");
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) return full;
    const id = newFieldId();
    if (/\bdata-field-id\s*=/.test(full)) {
      return full.replace(/\bdata-field-id\s*=\s*["'][^"']*["']/i, `data-field-id="${id}"`);
    }
    return full.replace(/<span\b/i, `<span data-field-id="${id}"`);
  });
}

export function parseAgreementSignFields(html: string): ParsedAgreementField[] {
  const out: ParsedAgreementField[] = [];
  const seen = new Set<string>();
  const src = String(html || "");
  let m: RegExpExecArray | null;
  const re = new RegExp(FIELD_SPAN_RE.source, "gi");
  while ((m = re.exec(src)) !== null) {
    const full = m[0];
    const fieldType = normalizeFieldType(m[1] || attr(full, "data-agreement-field") || "");
    const role = normalizeRole(attr(full, "data-role") || "");
    if (!fieldType || !role) continue;
    let fieldId = attr(full, "data-field-id") || "";
    if (!fieldId || seen.has(fieldId)) fieldId = newFieldId();
    seen.add(fieldId);
    const label =
      full.replace(/<[^>]+>/g, "").trim() || agreementFieldLabel(role, fieldType);
    out.push({ fieldId, role, fieldType, label: label.slice(0, 120) });
  }
  return out;
}

export function hasInlineSignatureForRole(html: string, role: AgreementInlineFieldRole): boolean {
  return parseAgreementSignFields(html).some((f) => f.role === role && f.fieldType === "SIGNATURE");
}

function defaultSignFieldCreates(includeOwner: boolean) {
  const rows: Array<{
    recipientRole: "RENTER" | "OWNER";
    fieldType: "SIGNATURE";
    label: string;
    required: boolean;
  }> = [{ recipientRole: "RENTER", fieldType: "SIGNATURE", label: "Renter signature", required: true }];
  if (includeOwner) {
    rows.push({ recipientRole: "OWNER", fieldType: "SIGNATURE", label: "Owner signature", required: true });
  }
  return rows;
}

/** Build create payloads from HTML anchors, or defaults when none present. */
export function signFieldCreatesFromHtml(html: string, includeOwner = true) {
  const parsed = parseAgreementSignFields(html);
  if (parsed.length === 0) return defaultSignFieldCreates(includeOwner);
  return parsed.map((f) => ({
    recipientRole: f.role,
    fieldType: f.fieldType,
    label: f.label,
    required: true,
    layout: { fieldId: f.fieldId, inline: true },
  }));
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function signerForRole(signers: AgreementFieldSignerStamp[], role: string) {
  return signers.find((s) => s.role === role || (role === "OWNER" && s.role === "COUNTERSIGNER"));
}

function formatSignedAt(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
}

/**
 * Render field chips for the sign/view UI: highlight current role, stamp completed, await others.
 */
export function renderAgreementFieldsForViewer(
  html: string,
  opts: {
    currentRole: string;
    signers: AgreementFieldSignerStamp[];
    highlightCurrent?: boolean;
  },
): string {
  const highlight = opts.highlightCurrent !== false;
  return String(html || "").replace(FIELD_SPAN_RE, (full) => {
    const fieldType = normalizeFieldType(attr(full, "data-agreement-field") || "");
    const role = normalizeRole(attr(full, "data-role") || "");
    if (!fieldType || !role) return full;
    const fieldId = attr(full, "data-field-id") || "";
    const label = full.replace(/<[^>]+>/g, "").trim() || agreementFieldLabel(role, fieldType);
    const signer = signerForRole(opts.signers, role);
    const signed = signer?.status === "SIGNED" || Boolean(signer?.signedAt);
    const isMine = role === opts.currentRole || (opts.currentRole === "COUNTERSIGNER" && role === "OWNER");

    if (signed && signer) {
      const name = escapeHtml(signer.signedName?.trim() || "Signed");
      const when = escapeHtml(formatSignedAt(signer.signedAt));
      if (fieldType === "DATE") {
        return `<span class="nx-agreement-field nx-agreement-field--done" data-agreement-field="date" data-role="${role}" data-field-id="${escapeHtml(fieldId)}">${when || name}</span>`;
      }
      const img =
        signer.signatureData && signer.signatureData.startsWith("data:image/")
          ? `<img class="nx-agreement-field__ink" src="${signer.signatureData.replace(/"/g, "")}" alt="Signature" />`
          : "";
      return `<span class="nx-agreement-field nx-agreement-field--done" data-agreement-field="signature" data-role="${role}" data-field-id="${escapeHtml(fieldId)}">${img}<span class="nx-agreement-field__name">${name}</span>${when ? `<span class="nx-agreement-field__when">${when}</span>` : ""}</span>`;
    }

    if (isMine && highlight) {
      return `<span class="nx-agreement-field nx-agreement-field--mine" data-agreement-field="${fieldType.toLowerCase()}" data-role="${role}" data-field-id="${escapeHtml(fieldId)}">${escapeHtml(label)} — your turn</span>`;
    }

    return `<span class="nx-agreement-field nx-agreement-field--wait" data-agreement-field="${fieldType.toLowerCase()}" data-role="${role}" data-field-id="${escapeHtml(fieldId)}">Awaiting ${escapeHtml(label)}</span>`;
  });
}

/**
 * Replace inline fields with plain-text stamps for PDF body conversion.
 * Returns stamped HTML and which roles had an in-doc SIGNATURE field.
 */
export function stampAgreementFieldsForPdf(
  html: string,
  signers: AgreementFieldSignerStamp[],
): { html: string; rolesWithInlineSignature: Set<string> } {
  const rolesWithInlineSignature = new Set<string>();
  const stamped = String(html || "").replace(FIELD_SPAN_RE, (full) => {
    const fieldType = normalizeFieldType(attr(full, "data-agreement-field") || "");
    const role = normalizeRole(attr(full, "data-role") || "");
    if (!fieldType || !role) return full;
    if (fieldType === "SIGNATURE") rolesWithInlineSignature.add(role);
    const signer = signerForRole(signers, role);
    const name = signer?.signedName?.trim() || signer?.role || role;
    const when = formatSignedAt(signer?.signedAt);
    if (fieldType === "DATE") {
      return `<p>[${agreementFieldLabel(role, "DATE")}: ${when || "—"}]</p>`;
    }
    return `<p>[${agreementFieldLabel(role, "SIGNATURE")}: ${name}${when ? ` · ${when}` : ""}]</p>`;
  });
  return { html: stamped, rolesWithInlineSignature };
}
