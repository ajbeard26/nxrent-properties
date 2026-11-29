/** Turn Telnyx / Twilio JSON errors into a short admin-facing sentence. */
export function formatSmsProviderError(raw: string, status?: number): string {
  const text = raw.trim();
  if (text) {
    try {
      const parsed = JSON.parse(text) as {
        errors?: Array<{ code?: string | number; title?: string; detail?: string }>;
        code?: number;
        message?: string;
      };
      const first = parsed.errors?.[0];
      const code = String(first?.code ?? parsed.code ?? "");
      const detail = (first?.detail || first?.title || parsed.message || "").trim();
      const mapped = mapProviderError(code, detail, status);
      if (mapped) return mapped;
      if (detail) return detail.slice(0, 220);
    } catch {
      const mapped = mapProviderError("", text, status);
      if (mapped) return mapped;
    }
  }
  if (status === 401 || status === 403) {
    return "Telnyx rejected the API key. Paste the key from Mission Control and save.";
  }
  if (status && status >= 400) return `Telnyx returned HTTP ${status}.`;
  return "SMS provider rejected the message.";
}

function mapProviderError(code: string, detail: string, status?: number): string | null {
  const hay = `${code} ${detail}`.toLowerCase();
  if (status === 401 || code === "40300" || hay.includes("unauthorized") || hay.includes("invalid api")) {
    return "Telnyx rejected the API key. Paste the key from Mission Control and save.";
  }
  if (hay.includes("messaging profile") || hay.includes("messaging_profile")) {
    return "Messaging profile ID is invalid. Leave that field blank unless you copied a real profile UUID.";
  }
  if (hay.includes("from") && (hay.includes("not associated") || hay.includes("not found") || hay.includes("invalid"))) {
    return "From number is not assigned to this Telnyx account. Use the E.164 number from Mission Control.";
  }
  if (hay.includes("to") && (hay.includes("invalid") || hay.includes("not a valid"))) {
    return "That destination number is not a valid mobile number.";
  }
  if (
    hay.includes("10dlc") ||
    hay.includes("a2p") ||
    hay.includes("unregistered") ||
    hay.includes("campaign") ||
    hay.includes("blocked")
  ) {
    return "Telnyx blocked the send. US traffic usually needs a 10DLC campaign on this number.";
  }
  if (hay.includes("fund") || hay.includes("balance") || hay.includes("trial") || hay.includes("spend")) {
    return "Telnyx could not send — check trial limits and daily spend in Mission Control.";
  }
  return null;
}
