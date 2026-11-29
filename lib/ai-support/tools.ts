import "server-only";
import { prisma } from "@/lib/prisma";

type ToolResult = { name: string; ok: boolean; summary: string };

function clip(s: string, n: number) {
  const t = s.trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

export async function runOwnerSupportTools(
  ownerId: string,
  intent: string,
): Promise<ToolResult[]> {
  const q = intent.toLowerCase();
  const wantPayments =
    /payout|stripe|square|payment|failed|checkout|connect|invoice|billing|plan/.test(q);
  const wantTickets = /ticket|support|escalat/.test(q);
  const results: ToolResult[] = [];

  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: {
      id: true,
      salonName: true,
      email: true,
      name: true,
      country: true,
      currency: true,
      selectedPlan: true,
      paymentMode: true,
      acceptStripePayments: true,
      acceptSquarePayments: true,
      stripeConnectAccountId: true,
      stripeConnectChargesEnabled: true,
      stripeConnectPayoutsEnabled: true,
      squareApplicationId: true,
      squareLocationId: true,
      squareViaOAuthConnect: true,
      stripePublishableKey: true,
      workspaceStanding: true,
      stripeSubscriptionStatus: true,
    },
  });

  if (!owner) {
    return [{ name: "get_salon_profile", ok: false, summary: "Salon not found for this session." }];
  }

  results.push({
    name: "get_salon_profile",
    ok: true,
    summary: clip(
      `Salon: ${owner.salonName || "Unnamed"} · Plan: ${owner.selectedPlan} · Country/currency: ${owner.country}/${owner.currency} · Standing: ${owner.workspaceStanding || "n/a"} · NXRENT subscription: ${owner.stripeSubscriptionStatus || "n/a"}`,
      500,
    ),
  });

  if (wantPayments || true) {
    const mode = owner.paymentMode;
    const stripeDirect = Boolean(owner.acceptStripePayments && owner.stripePublishableKey);
    const squareOn = Boolean(owner.acceptSquarePayments && owner.squareApplicationId);
    const connectReady =
      mode === "PLATFORM_COLLECT" &&
      Boolean(owner.stripeConnectAccountId) &&
      owner.stripeConnectChargesEnabled;

    results.push({
      name: "get_payment_connection_status",
      ok: true,
      summary: clip(
        [
          `Payment mode: ${mode}`,
          mode === "PLATFORM_COLLECT"
            ? `NXRENT Payments Connect: account ${owner.stripeConnectAccountId ? "linked" : "missing"}, charges=${owner.stripeConnectChargesEnabled}, payouts=${owner.stripeConnectPayoutsEnabled}, ready=${connectReady}`
            : "Owner-direct: renter funds go to your Stripe/Square accounts (not NXRENT Connect wallet).",
          `Stripe owner-direct enabled: ${stripeDirect}`,
          `Square enabled: ${squareOn}${owner.squareViaOAuthConnect ? " (OAuth Connect)" : ""}`,
        ].join(" · "),
        700,
      ),
    });

    if (mode === "PLATFORM_COLLECT") {
      results.push({
        name: "get_payout_summary",
        ok: true,
        summary: clip(
          owner.stripeConnectPayoutsEnabled
            ? "Connect payouts are enabled on the linked Stripe account. Exact bank arrival times are in Stripe; NXRENT does not hold a separate cash balance for owner-direct modes."
            : "Connect payouts are not enabled yet. Finish Stripe Connect onboarding under Settings → Payments / NXRENT Payments.",
          500,
        ),
      });
    } else {
      results.push({
        name: "get_payout_summary",
        ok: true,
        summary:
          "This salon uses OWNER_DIRECT. Payouts/settlement appear in your Stripe or Square dashboard, not as NXRENT platform Connect payouts.",
      });
    }

    const recentPayments = await prisma.payment.findMany({
      where: { tenant: { location: { ownerId } } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        amount: true,
        method: true,
        recordStatus: true,
        stripeStatus: true,
        squareStatus: true,
        createdAt: true,
        recoveryStage: true,
        recoveryReason: true,
      },
    });

    results.push({
      name: "get_recent_renter_payments",
      ok: true,
      summary:
        recentPayments.length === 0
          ? "No recent renter payments found."
          : recentPayments
              .map(
                (p) =>
                  `${p.createdAt.toISOString().slice(0, 10)} · ${p.amount} · ${p.method} · ${p.recordStatus}${p.recoveryStage ? ` · recovery=${p.recoveryStage}` : ""}`,
              )
              .join("; "),
    });

    const failed = recentPayments.filter(
      (p) =>
        p.recordStatus === "FAILED" ||
        Boolean(p.recoveryStage) ||
        String(p.stripeStatus || "").toLowerCase().includes("fail") ||
        String(p.squareStatus || "").toLowerCase().includes("fail"),
    );
    results.push({
      name: "get_failed_payments",
      ok: true,
      summary:
        failed.length === 0
          ? "No failed/recovery payments in the latest batch."
          : failed
              .map((p) => `${p.createdAt.toISOString().slice(0, 10)} · ${p.recoveryReason || p.recordStatus}`)
              .join("; "),
    });

    results.push({
      name: "get_billing_standing",
      ok: true,
      summary: `Workspace standing: ${owner.workspaceStanding || "unknown"} · Owner plan: ${owner.selectedPlan} · Subscription status: ${owner.stripeSubscriptionStatus || "n/a"}`,
    });
  }

  if (wantTickets || true) {
    const tickets = await prisma.supportTicket.findMany({
      where: { ownerId, status: { in: ["OPEN", "IN_PROGRESS"] } },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: { ticketNumber: true, subject: true, status: true, priority: true, updatedAt: true },
    });
    results.push({
      name: "list_open_support_tickets",
      ok: true,
      summary:
        tickets.length === 0
          ? "No open support tickets."
          : tickets
              .map((t) => `#${t.ticketNumber || "—"} ${t.status} ${t.priority}: ${t.subject}`)
              .join("; "),
    });
  }

  return results;
}
