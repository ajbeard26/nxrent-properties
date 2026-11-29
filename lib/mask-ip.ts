/** Mask IP for admin display — keeps coarse network prefix only. */
export function maskIpAddress(ip: string | null | undefined): string | null {
  const raw = ip?.trim();
  if (!raw) return null;

  if (raw.includes(":")) {
    const parts = raw.split(":").filter(Boolean);
    if (parts.length >= 2) return `${parts.slice(0, 2).join(":")}:****`;
    return "****";
  }

  const octets = raw.split(".");
  if (octets.length === 4) return `${octets[0]}.${octets[1]}.x.x`;
  return "x.x.x.x";
}
