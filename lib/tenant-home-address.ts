import { parseStrictBooleanBody } from "@/lib/parse-boolean-body";

/** Renter home / mailing address (distinct from salon Location). */

type TenantHomeAddressCurrent = {
  homeAddressLine: string | null;
  homeCity: string | null;
  homeState: string | null;
  homeZipCode: string | null;
  homeAddressVerifiedAt: Date | null;
};

function norm(s: unknown, max: number): string | null {
  if (s == null) return null;
  const t = String(s).trim().slice(0, max);
  return t || null;
}

function sameAddr(a: TenantHomeAddressCurrent, line: string | null, city: string | null, state: string | null, zip: string | null) {
  return (
    (a.homeAddressLine ?? "") === (line ?? "") &&
    (a.homeCity ?? "") === (city ?? "") &&
    (a.homeState ?? "") === (state ?? "") &&
    (a.homeZipCode ?? "") === (zip ?? "")
  );
}

/**
 * Build Prisma update slice from JSON body. Returns null if body omits all home keys.
 * Preserves verification when the normalized address matches the current row unless
 * `verifyHomeAddress` is true (re-confirms via lookup) or the address changed without verify.
 */
export function mergeHomeAddressForUpdate(
  body: Record<string, unknown>,
  current: TenantHomeAddressCurrent,
): Partial<{
  homeAddressLine: string | null;
  homeCity: string | null;
  homeState: string | null;
  homeZipCode: string | null;
  homeAddressVerifiedAt: Date | null;
}> | null {
  const keys = ["homeAddressLine", "homeCity", "homeState", "homeZipCode"] as const;
  if (!keys.some((k) => Object.prototype.hasOwnProperty.call(body, k))) {
    return null;
  }

  const line = norm(body.homeAddressLine, 255);
  const city = norm(body.homeCity, 120);
  const state = norm(body.homeState, 64);
  const zip = norm(body.homeZipCode, 20);
  const verifyRequested = parseStrictBooleanBody(body.verifyHomeAddress);

  let homeAddressVerifiedAt = current.homeAddressVerifiedAt;
  if (verifyRequested && line) {
    homeAddressVerifiedAt = new Date();
  } else if (!sameAddr(current, line, city, state, zip)) {
    homeAddressVerifiedAt = null;
  }

  return {
    homeAddressLine: line,
    homeCity: city,
    homeState: state,
    homeZipCode: zip,
    homeAddressVerifiedAt,
  };
}
