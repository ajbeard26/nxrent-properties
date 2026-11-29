import type { UserRole } from "@/generated/prisma/client";

export function formatMobileInboxTime(d: Date): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

type MobileChatMessageJson = {
  id: string;
  text: string;
  time: string;
  fromOwner: boolean;
  createdAt: string;
};

export function prismaMessageToMobileJson(m: {
  id: string;
  body: string;
  createdAt: Date;
  senderRole: UserRole;
}): MobileChatMessageJson {
  return {
    id: m.id,
    text: m.body,
    time: formatMobileInboxTime(m.createdAt),
    fromOwner: m.senderRole === "OWNER",
    createdAt: m.createdAt.toISOString(),
  };
}
