export function maskAccountEmail(email: string): string {
  const value = email.trim();
  const at = value.indexOf("@");
  if (at <= 0) return "••••@••••";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const localMasked =
    local.length <= 1 ? "•" : `${local.slice(0, 1)}${"•".repeat(Math.min(local.length - 1, 6))}`;
  const domainParts = domain.split(".");
  const domainMasked = domainParts
    .map((part, i) => {
      if (!part) return part;
      if (i === domainParts.length - 1) return part;
      return part.length <= 2 ? `${part[0]}•` : `${part.slice(0, 2)}${"•".repeat(Math.min(part.length - 2, 4))}`;
    })
    .join(".");
  return `${localMasked}@${domainMasked}`;
}

export function formatSecurityWhen(at: Date, timeZone?: string | null): string {
  const zone = timeZone?.trim() || "UTC";
  try {
    const label = at.toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: zone,
    });
    return `${label} ${zone}`;
  } catch {
    try {
      return (
        at.toLocaleString("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "UTC",
        }) + " UTC"
      );
    } catch {
      return at.toISOString();
    }
  }
}
