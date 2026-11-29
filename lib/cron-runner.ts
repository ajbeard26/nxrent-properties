import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { safeCronError, summarizeCronResult } from "@/lib/cron-result";


const LEASE_MS = 10 * 60 * 1000;

type CronTrigger = "schedule" | "admin";

function cronTrigger(req: Request): CronTrigger {
  return req.headers.get("x-nxrent-cron-trigger") === "admin" ? "admin" : "schedule";
}

async function recoverAbandonedRun(slug: string, now: Date) {
  await prisma.cronRun.updateMany({
    where: {
      slug,
      status: "running",
      startedAt: { lt: new Date(now.getTime() - LEASE_MS) },
    },
    data: {
      status: "timed_out",
      finishedAt: now,
      error: "Lease expired before the job finished.",
    },
  });
}

type Lease =
  | { ok: true; token: string }
  | { ok: false; reason: "paused" | "already_running" };

async function acquireLease(slug: string, now: Date): Promise<Lease> {
  const token = randomUUID();
  const until = new Date(now.getTime() + LEASE_MS);
  await prisma.cronJobControl.upsert({
    where: { slug },
    create: { slug, paused: false, leaseToken: null, leaseUntil: null },
    update: {},
  });
  const claimed = await prisma.cronJobControl.updateMany({
    where: {
      slug,
      paused: false,
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    },
    data: { leaseToken: token, leaseUntil: until },
  });
  if (claimed.count === 1) return { ok: true, token };
  const row = await prisma.cronJobControl.findUnique({ where: { slug }, select: { paused: true } });
  return { ok: false, reason: row?.paused ? "paused" : "already_running" };
}

async function releaseLease(slug: string, token: string) {
  await prisma.cronJobControl.updateMany({
    where: { slug, leaseToken: token },
    data: { leaseToken: null, leaseUntil: null },
  });
}

/**
 * Runs a registered job with a database lease and a CronRun row.
 * If the ledger tables are missing, the job still runs so a deploy is not blocked
 * before `prisma db push`.
 */
export async function runCronJob(
  req: Request,
  slug: string,
  work: () => Promise<unknown>,
): Promise<NextResponse> {
  const trigger = cronTrigger(req);
  const now = new Date();
  let token: string | null = null;
  let runId: string | null = null;
  const ledger = await (async () => {
    try {
      await recoverAbandonedRun(slug, now);
      const lease = await acquireLease(slug, now);
      if (!lease.ok) {
        return { skipped: lease.reason as "paused" | "already_running" };
      }
      token = lease.token;
      const run = await prisma.cronRun.create({
        data: { slug, status: "running", trigger, startedAt: now },
        select: { id: true },
      });
      runId = run.id;
      return { skipped: null };
    } catch (error) {
      console.error(`[cron] ledger unavailable for ${slug}`, safeCronError(error));
      token = null;
      runId = null;
      return { skipped: null };
    }
  })();

  if (ledger.skipped) {
    return NextResponse.json({ ok: true, skipped: true, reason: ledger.skipped });
  }

  const started = Date.now();
  try {
    const result = await work();
    const durationMs = Date.now() - started;
    if (runId) {
      await prisma.cronRun
        .update({
          where: { id: runId },
          data: {
            status: "succeeded",
            finishedAt: new Date(),
            durationMs,
            summary: summarizeCronResult(result),
          },
        })
        .catch((error) => console.error(`[cron] could not finish run ${slug}`, safeCronError(error)));
    }
    const body =
      result && typeof result === "object" && !Array.isArray(result)
        ? { ok: true, ...(result as Record<string, unknown>) }
        : { ok: true, result };
    return NextResponse.json(body);
  } catch (error) {
    const durationMs = Date.now() - started;
    const message = safeCronError(error);
    console.error(`[cron] ${slug} failed`, message);
    if (runId) {
      await prisma.cronRun
        .update({
          where: { id: runId },
          data: { status: "failed", finishedAt: new Date(), durationMs, error: message },
        })
        .catch((writeError) => console.error(`[cron] could not record failure ${slug}`, safeCronError(writeError)));
    }
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  } finally {
    if (token) {
      await releaseLease(slug, token).catch((error) =>
        console.error(`[cron] could not release ${slug}`, safeCronError(error)),
      );
    }
  }
}
