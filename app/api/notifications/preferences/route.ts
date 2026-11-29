import { getSessionUserLite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { InputValidationError, readJsonObject } from "@/lib/api-input";
import {
  eventTypesForRole,
  type EventTypeKey,
} from "@/lib/notification-preference-events";

type PrefRow = { eventType: string; email: boolean; push: boolean; inApp: boolean; sms: boolean };

/** GET /api/notifications/preferences — returns all preferences for the current user */
export async function GET() {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  const saved = await prisma.notificationPreference.findMany({
    where: { userId: user.id },
    select: { eventType: true, email: true, push: true, inApp: true, sms: true },
  });

  const eventTypes = eventTypesForRole(user.role);
  const savedMap = Object.fromEntries(saved.map((r) => [r.eventType, r]));
  const preferences: PrefRow[] = eventTypes.map(({ key }) => ({
    eventType: key,
    email: savedMap[key]?.email ?? true,
    push: savedMap[key]?.push ?? true,
    inApp: savedMap[key]?.inApp ?? true,
    sms: savedMap[key]?.sms ?? true,
  }));

  return NextResponse.json({ preferences, eventTypes });
}

/** PATCH /api/notifications/preferences — upsert one or many preferences */
const MAX_PREFERENCE_UPDATES = 40;

export async function PATCH(req: Request) {
  const user = await getSessionUserLite();
  if (!user) return NextResponse.json({ error: "Not logged in" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (e) {
    if (e instanceof InputValidationError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }

  const updatesRaw = body.updates;
  if (!Array.isArray(updatesRaw) || updatesRaw.length === 0) {
    return NextResponse.json({ error: "updates array required" }, { status: 400 });
  }
  if (updatesRaw.length > MAX_PREFERENCE_UPDATES) {
    return NextResponse.json(
      { error: `At most ${MAX_PREFERENCE_UPDATES} preference updates per request` },
      { status: 400 },
    );
  }

  const updates = updatesRaw as {
    eventType: string;
    email?: boolean;
    push?: boolean;
    inApp?: boolean;
    sms?: boolean;
  }[];

  const validKeys = new Set(eventTypesForRole(user.role).map((e) => e.key));

  await Promise.all(
    updates
      .filter((u) => validKeys.has(u.eventType as EventTypeKey))
      .map((u) =>
        prisma.notificationPreference.upsert({
          where: { userId_eventType: { userId: user.id, eventType: u.eventType } },
          update: {
            ...(u.email !== undefined ? { email: u.email } : {}),
            ...(u.push !== undefined ? { push: u.push } : {}),
            ...(u.inApp !== undefined ? { inApp: u.inApp } : {}),
            ...(u.sms !== undefined ? { sms: u.sms } : {}),
          },
          create: {
            userId: user.id,
            eventType: u.eventType,
            email: u.email ?? true,
            push: u.push ?? true,
            inApp: u.inApp ?? true,
            sms: u.sms ?? true,
          },
        }),
      ),
  );

  return NextResponse.json({ success: true });
}
