import { InputValidationError, asTrimmedString } from "@/lib/api-input";

const LEASE_SIGNED_NAME_MIN = 2;
const LEASE_SIGNED_NAME_MAX = 120;

/** Typed legal name used for ESIGN-style lease close (not a drawn image). */
export function parseLeaseSignedName(raw: unknown): string {
  const name = asTrimmedString(raw, "Legal name", {
    min: LEASE_SIGNED_NAME_MIN,
    max: LEASE_SIGNED_NAME_MAX,
  }).replace(/\s+/g, " ");
  if (!/[A-Za-z]/.test(name)) {
    throw new InputValidationError("Legal name must include letters");
  }
  return name;
}

export function formatLeaseSignedAt(at: Date): string {
  return at.toLocaleString(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  });
}
