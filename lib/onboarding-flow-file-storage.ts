import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { extForTenantDocMime, safeUploadBaseName, TENANT_DOC_MAX_BYTES } from "@/lib/tenant-documents-storage";

export type OnboardingFlowFileMeta = {
  ownerId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  ext: string;
};

function onboardingFlowFilesRootDir() {
  const envUploadDir = process.env.NXRENT_UPLOAD_DIR?.trim();
  if (envUploadDir) {
    return path.resolve(envUploadDir, "onboarding-flow-files");
  }
  return path.join("storage", "onboarding-flow-files");
}

function tokenDir(token: string) {
  return path.join(onboardingFlowFilesRootDir(), token);
}

const TOKEN_RE = /^[a-f0-9]{48}$/;

export function isOnboardingFlowFileToken(value: string): boolean {
  return TOKEN_RE.test(value);
}

export async function saveOnboardingFlowFile(
  ownerId: string,
  buf: Buffer,
  mime: string,
  origName: string,
): Promise<{ token: string }> {
  const ext = extForTenantDocMime(mime);
  if (!ext) {
    throw new Error("Unsupported file type");
  }
  if (buf.length === 0) {
    throw new Error("Empty file");
  }
  if (buf.length > TENANT_DOC_MAX_BYTES) {
    throw new Error(`File too large (max ${TENANT_DOC_MAX_BYTES / (1024 * 1024)} MB)`);
  }

  const token = crypto.randomBytes(24).toString("hex");
  const dir = tokenDir(token);
  await fs.mkdir(dir, { recursive: true });
  const meta: OnboardingFlowFileMeta = {
    ownerId,
    fileName: safeUploadBaseName(origName),
    mimeType: mime,
    sizeBytes: buf.length,
    ext,
  };
  await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta), "utf8");
  const dataPath = path.join(dir, `file${ext}`);
  await fs.writeFile(dataPath, buf);
  return { token };
}

export async function readOnboardingFlowFileMeta(token: string): Promise<OnboardingFlowFileMeta | null> {
  if (!isOnboardingFlowFileToken(token)) return null;
  const metaPath = path.join(tokenDir(token), "meta.json");
  try {
    const raw = await fs.readFile(metaPath, "utf8");
    const parsed = JSON.parse(raw) as OnboardingFlowFileMeta;
    if (
      !parsed ||
      typeof parsed.ownerId !== "string" ||
      typeof parsed.ext !== "string" ||
      typeof parsed.mimeType !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function onboardingFlowFileDataPath(token: string, ext: string): string {
  return path.join(tokenDir(token), `file${ext}`);
}

export async function readOnboardingFlowFileBytes(token: string, meta: OnboardingFlowFileMeta): Promise<Buffer | null> {
  const dataPath = onboardingFlowFileDataPath(token, meta.ext);
  try {
    return await fs.readFile(dataPath);
  } catch {
    return null;
  }
}
