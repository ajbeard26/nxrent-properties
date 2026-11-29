import fs from "node:fs/promises";
import path from "node:path";

export type ClosureFile = { root: string; relative: string };
const safeId = /^[a-zA-Z0-9_-]+$/;

export function closureStorageRoots(uploadDir = process.env.NXRENT_UPLOAD_DIR, cwd = process.cwd()) {
  const base = uploadDir?.trim() ? path.resolve(uploadDir) : path.resolve(cwd, "storage");
  return {
    tenant: uploadDir?.trim() ? base : path.join(base, "tenant-documents"),
    owner: path.join(base, "owner-documents"), photos: path.join(base, "suite-public-photos"),
    workOrders: path.join(base, "work-order-attachments"), agreements: path.join(base, "agreements"),
    support: path.join(base, "support-ticket-attachments"), onboarding: path.join(base, "onboarding-flow-files"),
    messages: path.resolve(cwd, "private-uploads", "message-attachments"),
  };
}

export function resolveClosureFile(file: ClosureFile, allowedRoots: string[]) {
  const root = path.resolve(file.root);
  if (!allowedRoots.map((r) => path.resolve(r)).includes(root)) throw new Error("Unrecognized storage root");
  const target = path.resolve(root, file.relative);
  const relative = path.relative(root, target);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Deletion target escapes storage root");
  return { root, target };
}

export async function buildClosureFileManifest(ownerId: string, tickets: string[], messageAttachments: string[]): Promise<ClosureFile[]> {
  if (!safeId.test(ownerId) || [...tickets, ...messageAttachments].some((id) => !safeId.test(id))) throw new Error("Invalid storage identifier");
  const roots = closureStorageRoots();
  const result: ClosureFile[] = [roots.tenant, roots.owner, roots.photos, roots.workOrders, roots.agreements].map((root) => ({ root, relative: ownerId }));
  result.push(...tickets.map((id) => ({ root: roots.support, relative: id })));
  try {
    const files = await fs.readdir(roots.messages);
    const ids = new Set(messageAttachments);
    for (const file of files) if (ids.has(file.split(".")[0])) result.push({ root: roots.messages, relative: file });
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  try {
    for (const token of await fs.readdir(roots.onboarding)) {
      if (!/^[a-f0-9]{48}$/.test(token)) continue;
      const target = path.join(roots.onboarding, token);
      if ((await fs.lstat(target)).isSymbolicLink()) throw new Error("Unexpected onboarding storage symlink");
      const meta = JSON.parse(await fs.readFile(path.join(target, "meta.json"), "utf8"));
      if (meta.ownerId === ownerId) result.push({ root: roots.onboarding, relative: token });
    }
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  return result;
}

/** Idempotent, scoped deletion. Never follow a junction outside its declared root. */
export async function deleteClosureFiles(files: ClosureFile[], allowedRoots = Object.values(closureStorageRoots())) {
  for (const file of files) {
    const { root, target } = resolveClosureFile(file, allowedRoots);
    try {
      const [realRoot, realTarget] = await Promise.all([fs.realpath(root), fs.realpath(target)]);
      const rel = path.relative(realRoot, realTarget);
      if (!rel || rel.startsWith(`..${path.sep}`) || rel === ".." || path.isAbsolute(rel)) throw new Error("Storage path crosses an external junction");
      if ((await fs.lstat(target)).isSymbolicLink()) throw new Error("Refusing a linked deletion target");
      await fs.rm(target, { recursive: true, force: true });
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  for (const file of files) {
    const { target } = resolveClosureFile(file, allowedRoots);
    try { await fs.lstat(target); throw new Error("Deletion verification failed"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
}
