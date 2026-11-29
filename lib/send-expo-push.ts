import { prisma } from "@/lib/prisma";

/** Shape of one ticket returned by `POST /--/api/v2/push/send` (single-message form). */
type ExpoPushTicket =
  | { status: "ok"; id: string }
  | { status: "error"; message: string; details?: { error?: string; expoPushToken?: string } };

/** Shape of the push/send response body. */
type ExpoPushSendResponse = {
  data?: ExpoPushTicket | ExpoPushTicket[];
  errors?: { code: string; message: string }[];
};

/**
 * Clears a stale/invalid Expo push token from the DB so we don't keep retrying dead tokens.
 */
async function clearExpoPushToken(userId: string) {
  await prisma.user
    .update({ where: { id: userId }, data: { expoPushToken: null, expoPushTokenUpdatedAt: null } })
    .catch(() => {});
}

/**
 * Sends a push via Expo Push API when the user has registered an Expo token from the native app.
 * Fire-and-forget; logs are intentionally quiet.
 */
export async function sendExpoPushToUser(
  userId: string,
  payload: { title: string; body: string; data?: Record<string, string>; channelId?: string },
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { expoPushToken: true },
  });
  const token = user?.expoPushToken?.trim();
  if (!token) return;

  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: token,
        title: payload.title,
        body: payload.body,
        data: payload.data ?? {},
        sound: "default",
        priority: "high",
        ...(payload.channelId ? { channelId: payload.channelId } : {}),
      }),
    });

    // Parse the structured JSON response from Expo -- never rely on raw text matching
    const json = await res.json().catch(() => null) as ExpoPushSendResponse | null;

    if (!res.ok || json?.errors?.length) {
      // HTTP-level error with no parseable ticket
      await clearExpoPushToken(userId);
      return;
    }

    // The response `data` field is a single ticket when sending to one token
    const ticket = Array.isArray(json?.data) ? json.data[0] : json?.data;
    if (!ticket) return;

    if (ticket.status === "error") {
      const errCode = ticket.details?.error;
      // DeviceNotRegistered = token is permanently invalid; InvalidCredentials = bad project config
      if (errCode === "DeviceNotRegistered" || errCode === "InvalidCredentials") {
        await clearExpoPushToken(userId);
      }
      // MessageTooBig / MessageRateExceeded are transient -- don't wipe the token
    }
    // status === "ok" → ticket.id can be used later for receipt verification
  } catch {
    // ignore transient network errors
  }
}
