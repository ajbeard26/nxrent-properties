import "server-only";

import { prisma } from "@/lib/prisma";
import {
  ADMIN_SUPPORT_TEMPLATES_CONFIG_KEY,
  createAdminSupportTemplateId,
  normalizeAdminSupportTemplate,
  type AdminSupportTemplate,
} from "@/lib/admin-support-templates";

function parseStored(value: string | null | undefined): AdminSupportTemplate[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeAdminSupportTemplate)
      .filter((row): row is AdminSupportTemplate => Boolean(row));
  } catch {
    return [];
  }
}

async function writeTemplates(templates: AdminSupportTemplate[]) {
  const payload = JSON.stringify(
    templates.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      updatedAt: row.updatedAt || new Date().toISOString(),
    })),
  );
  await prisma.systemConfig.upsert({
    where: { key: ADMIN_SUPPORT_TEMPLATES_CONFIG_KEY },
    create: { key: ADMIN_SUPPORT_TEMPLATES_CONFIG_KEY, value: payload },
    update: { value: payload },
  });
  return templates;
}

export async function listAdminSupportCustomTemplates() {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key: ADMIN_SUPPORT_TEMPLATES_CONFIG_KEY },
      select: { value: true },
    });
    return parseStored(row?.value);
  } catch {
    return [];
  }
}

export async function createAdminSupportCustomTemplate(input: {
  title: string;
  body: string;
}) {
  const title = input.title.trim().slice(0, 120);
  const body = input.body.trim().slice(0, 6000);
  if (!title || !body) {
    throw new Error("Title and body are required");
  }
  const current = await listAdminSupportCustomTemplates();
  if (current.length >= 40) {
    throw new Error("Template limit reached (40). Delete one before adding another.");
  }
  const next: AdminSupportTemplate = {
    id: createAdminSupportTemplateId(),
    title,
    body,
    builtIn: false,
    updatedAt: new Date().toISOString(),
  };
  await writeTemplates([next, ...current]);
  return next;
}

export async function updateAdminSupportCustomTemplate(input: {
  id: string;
  title?: string;
  body?: string;
}) {
  const current = await listAdminSupportCustomTemplates();
  const index = current.findIndex((row) => row.id === input.id);
  if (index < 0) throw new Error("Template not found");
  const existing = current[index]!;
  const title =
    input.title !== undefined ? input.title.trim().slice(0, 120) : existing.title;
  const body =
    input.body !== undefined ? input.body.trim().slice(0, 6000) : existing.body;
  if (!title || !body) throw new Error("Title and body are required");
  const updated: AdminSupportTemplate = {
    ...existing,
    title,
    body,
    updatedAt: new Date().toISOString(),
  };
  const next = [...current];
  next[index] = updated;
  await writeTemplates(next);
  return updated;
}

export async function deleteAdminSupportCustomTemplate(id: string) {
  const current = await listAdminSupportCustomTemplates();
  const next = current.filter((row) => row.id !== id);
  if (next.length === current.length) throw new Error("Template not found");
  await writeTemplates(next);
  return true;
}

export async function importAdminSupportCustomTemplates(
  rows: AdminSupportTemplate[],
) {
  const current = await listAdminSupportCustomTemplates();
  if (current.length > 0) return current;
  const imported = rows
    .map(normalizeAdminSupportTemplate)
    .filter((row): row is AdminSupportTemplate => Boolean(row))
    .slice(0, 40)
    .map((row) => ({
      ...row,
      updatedAt: row.updatedAt || new Date().toISOString(),
    }));
  if (!imported.length) return [];
  await writeTemplates(imported);
  return imported;
}
