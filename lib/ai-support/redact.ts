/** Strip secrets / payment material before sending text to OpenAI. */
export function redactSensitiveText(input: string): string {
  let s = String(input || "");
  // Stripe-like secrets / tokens
  s = s.replace(/\bsk_(live|test)_[A-Za-z0-9]{10,}\b/g, "[REDACTED_STRIPE_KEY]");
  s = s.replace(/\brk_(live|test)_[A-Za-z0-9]{10,}\b/g, "[REDACTED_STRIPE_KEY]");
  s = s.replace(/\bpk_(live|test)_[A-Za-z0-9]{10,}\b/g, "[REDACTED_STRIPE_PK]");
  s = s.replace(/\bwhsec_[A-Za-z0-9]{10,}\b/g, "[REDACTED_WEBHOOK_SECRET]");
  // Square
  s = s.replace(/\bEAAA[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_SQUARE_TOKEN]");
  s = s.replace(/\bsq0(idp|idb|csp|atb)-[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_SQUARE_ID]");
  // Card-like runs (conservative)
  s = s.replace(/\b(?:\d[ -]*?){13,19}\b/g, "[REDACTED_CARD]");
  // Bank routing/account-ish long digit groups with labels
  s = s.replace(/\b(routing|account|iban)[:\s#]*\d{6,}\b/gi, "$1 [REDACTED]");
  // Bearer / API keys
  s = s.replace(/\bBearer\s+[A-Za-z0-9._\-]{20,}\b/gi, "Bearer [REDACTED]");
  s = s.replace(/\bOPENAI_API_KEY\s*=\s*\S+/gi, "OPENAI_API_KEY=[REDACTED]");
  return s;
}
