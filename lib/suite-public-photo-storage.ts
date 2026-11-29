import fs from "fs/promises";
import path from "path";
import {
  SUITE_PUBLIC_PHOTO_MAX_BYTES,
  SUITE_PUBLIC_PHOTO_MAX_COUNT,
  normalizeSuitePublicPhotoKind,
  suitePublicPhotoUrl,
} from "@/lib/suite-public-photo";

export {
  SUITE_PUBLIC_PHOTO_MAX_BYTES,
  SUITE_PUBLIC_PHOTO_MAX_COUNT,
  normalizeSuitePublicPhotoKind,
  suitePublicPhotoUrl,
};

const SUITE_PUBLIC_PHOTO_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

function suitePublicPhotosRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(/* turbopackIgnore: true */ envUploadDir, "suite-public-photos");
  }
  return path.join("storage", "suite-public-photos");
}

export function suitePublicPhotoDiskPath(ownerId: string, suiteId: string, photoId: string, ext: string) {
  return path.join(suitePublicPhotosRootDir(), ownerId, suiteId, `${photoId}${ext}`);
}

export async function ensureDirForFile(filePath: string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export function extForSuitePublicPhotoMime(mime: string): string | null {
  return SUITE_PUBLIC_PHOTO_MIME_TO_EXT[mime] ?? null;
}
