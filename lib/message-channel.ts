export type MessageChannel = "IN_APP" | "SMS" | "SYSTEM";

export function normalizeMessageChannel(raw: string | null | undefined): MessageChannel {
  const v = (raw || "").trim().toUpperCase();
  if (v === "SMS" || v === "SYSTEM") return v;
  return "IN_APP";
}

export function mapMessageForApi<T extends {
  id: string;
  senderRole: string;
  body: string;
  createdAt: Date | string;
  channel?: string | null;
  smsLogId?: string | null;
  workOrderId?: string | null;
  smsLog?: { status: string | null; providerStatus: string | null; error: string | null } | null;
  attachments?: Array<{
    id: string;
    mimeType: string;
    fileName: string;
    sizeBytes: number;
    createdAt: Date | string;
  }>;
}>(m: T) {
  const channel = normalizeMessageChannel(m.channel);
  return {
    id: m.id,
    senderRole: m.senderRole,
    body: m.body,
    createdAt: typeof m.createdAt === "string" ? m.createdAt : m.createdAt.toISOString(),
    channel,
    smsLogId: m.smsLogId ?? null,
    workOrderId: m.workOrderId ?? null,
    smsStatus: channel === "SMS" ? m.smsLog?.status ?? null : null,
    smsProviderStatus: channel === "SMS" ? m.smsLog?.providerStatus ?? null : null,
    smsError: channel === "SMS" ? m.smsLog?.error ?? null : null,
    attachments: (m.attachments ?? []).map((a) => ({
      id: a.id,
      mimeType: a.mimeType,
      fileName: a.fileName,
      sizeBytes: a.sizeBytes,
      createdAt: typeof a.createdAt === "string" ? a.createdAt : a.createdAt.toISOString(),
    })),
  };
}
