import crypto from "crypto";

export function computeSquareWebhookSignature({
  signatureKey,
  notificationUrl,
  body,
}: {
  signatureKey: string;
  notificationUrl: string;
  body: string;
}) {
  const hmac = crypto.createHmac("sha256", signatureKey);
  hmac.update(notificationUrl + body, "utf8");
  return hmac.digest("base64");
}

export function timingSafeEqualBase64(a: string, b: string) {
  const aBuf = Buffer.from(a, "base64");
  const bBuf = Buffer.from(b, "base64");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

