/** Client-safe suite public photo constants/helpers (no Node fs). */

export const SUITE_PUBLIC_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const SUITE_PUBLIC_PHOTO_MAX_COUNT = 8;

export type SuitePublicPhotoKind = "GENERAL" | "BEFORE" | "AFTER";

export function normalizeSuitePublicPhotoKind(value: unknown): SuitePublicPhotoKind {
  const raw = String(value ?? "").trim().toUpperCase();
  if (raw === "BEFORE" || raw === "AFTER") return raw;
  return "GENERAL";
}

export function suitePublicPhotoUrl(photoId: string) {
  return `/api/public/suite-photos/${encodeURIComponent(photoId)}`;
}
