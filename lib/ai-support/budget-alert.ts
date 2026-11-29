import "server-only";
import { prisma } from "@/lib/prisma";
import { getAiSupportConfig } from "@/lib/ai-support/config";
import { getMonthUsageCents } from "@/lib/ai-support/usage";
import { sendEmail } from "@/lib/email";

const ALERT_STATE_KEY = "ai_support.budget_alert_state";

type AlertState = { month: string; level: 0 | 80 | 100 };

function monthKey(now = new Date()) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function readAlertState(): Promise<AlertState> {
  const row = await prisma.systemConfig.findUnique({ where: { key: ALERT_STATE_KEY } });
  if (!row?.value) return { month: monthKey(), level: 0 };
  try {
    const parsed = JSON.parse(row.value) as AlertState;
    if (parsed.month !== monthKey()) return { month: monthKey(), level: 0 };
    if (parsed.level === 80 || parsed.level === 100 || parsed.level === 0) return parsed;
  } catch {
    /* ignore */
  }
  return { month: monthKey(), level: 0 };
}

async function writeAlertState(state: AlertState) {
  await prisma.systemConfig.upsert({
    where: { key: ALERT_STATE_KEY },
    create: { key: ALERT_STATE_KEY, value: JSON.stringify(state) },
    update: { value: JSON.stringify(state) },
  });
}

/** Fire-and-forget safe: call after recording usage. */
export async function maybeSendAiBudgetAlert(): Promise<void> {
  const cfg = await getAiSupportConfig();
  if (!cfg.alertEmail || cfg.monthlyBudgetCents <= 0) return;

  const used = await getMonthUsageCents();
  const pct = Math.floor((used / cfg.monthlyBudgetCents) * 100);
  const state = await readAlertState();
  let nextLevel: 0 | 80 | 100 = state.level;

  if (pct >= 100 && state.level < 100) nextLevel = 100;
  else if (pct >= 80 && state.level < 80) nextLevel = 80;
  else return;

  await writeAlertState({ month: monthKey(), level: nextLevel });

  const subject =
    nextLevel >= 100
      ? "[NXRENT] AI Support monthly budget reached"
      : "[NXRENT] AI Support monthly budget at 80%";
  const html = `<p style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;color:#0f172a;">
    AI Support estimated spend is <strong>$${(used / 100).toFixed(2)}</strong>
    of <strong>$${(cfg.monthlyBudgetCents / 100).toFixed(2)}</strong> this UTC month
    (${pct}%).
  </p>
  <p style="font-family:system-ui,sans-serif;font-size:13px;color:#475569;">
    ${
      nextLevel >= 100
        ? "New OpenAI replies are paused; guided fallback still works. Raise the budget in Admin → AI Support or wait for next month."
        : "Approaching the app-enforced monthly cap. Review usage in Admin → AI Support."
    }
  </p>`;

  await sendEmail({
    to: cfg.alertEmail,
    subject,
    type: "admin_ai_budget_alert",
    html,
  });
}
