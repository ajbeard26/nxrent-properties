export type GuidedTopicId =
  | "new_owner"
  | "existing_owner"
  | "payments_payouts"
  | "manage_renters"
  | "account_billing"
  | "talk_to_support";

export type GuidedStep = {
  id: string;
  prompt: string;
  /** Next step ids keyed by normalized choice label, or "default" */
  next?: Record<string, string>;
  /** When true, offer escalate / resolve */
  resolveCheck?: boolean;
  instructions?: string;
};

export const GUIDED_QUICK_ACTIONS: { id: GuidedTopicId; label: string }[] = [
  { id: "new_owner", label: "I'm a New Salon Owner" },
  { id: "existing_owner", label: "I'm an Existing Salon Owner" },
  { id: "payments_payouts", label: "Payments & Payouts" },
  { id: "manage_renters", label: "Manage Renters" },
  { id: "account_billing", label: "Account & Billing" },
  { id: "talk_to_support", label: "Talk to Support" },
];

const FLOWS: Record<GuidedTopicId, GuidedStep[]> = {
  new_owner: [
    {
      id: "start",
      prompt:
        "Welcome! To get your salon live on NXRENT, start with registration, then Locations → Suites, invite renters, and connect Stripe or Square under Settings → Payments.\n\nWhere are you stuck?",
      next: {
        register: "register",
        suites: "suites",
        renters: "renters",
        payments: "payments",
        default: "register",
      },
      instructions:
        "Ask which step they need: registration, suites, renters, or payments. Give short verified NXRENT steps only.",
    },
    {
      id: "register",
      prompt:
        "Create an owner account at the NXRENT signup page, verify your email, then finish salon profile (name, country, timezone).\n\nDid that get you signed in?",
      resolveCheck: true,
    },
    {
      id: "suites",
      prompt:
        "In the owner hub open Locations, add a location, then add suites/spaces. Assign renters from the renter roster after invites.\n\nDid that unblock you?",
      resolveCheck: true,
    },
    {
      id: "renters",
      prompt:
        "Open Renters → add or invite. Use Create login on the renter profile so they get portal access (Gmail uses Continue with Google).\n\nDid the invite send?",
      resolveCheck: true,
    },
    {
      id: "payments",
      prompt:
        "Go to Settings → Payments. Connect Stripe (owner-direct keys/OAuth) and/or Square. Enable the methods you want renters to use. NXRENT Payments (platform Connect) is a separate mode if your salon uses it.\n\nIs the connection showing ready?",
      resolveCheck: true,
    },
  ],
  existing_owner: [
    {
      id: "start",
      prompt:
        "I can help with salon setup, renters, payments, or your NXRENT subscription. What do you need help with today?",
      resolveCheck: false,
      instructions: "Identify the issue and use KB + account tools when authenticated.",
    },
  ],
  payments_payouts: [
    {
      id: "start",
      prompt:
        "Payments & payouts: are you asking about (1) renter checkout / failed rent payments, (2) Stripe or Square connection, or (3) where payouts go?",
      next: {
        failed: "failed",
        connect: "connect",
        payout: "payout",
        default: "connect",
      },
    },
    {
      id: "failed",
      prompt:
        "Open Collections / the renter invoice. Check recovery status and ask the renter to update their card or bank method in the portal. Autopay retries on schedule; SMS quiet hours can delay texts.\n\nIs the invoice still unpaid?",
      resolveCheck: true,
    },
    {
      id: "connect",
      prompt:
        "Settings → Payments: confirm Stripe and/or Square credentials, location/application IDs, and that charges are enabled. Sandbox vs production follows your Square Application ID.\n\nStill stuck connecting?",
      resolveCheck: true,
    },
    {
      id: "payout",
      prompt:
        "If your salon uses NXRENT Payments (platform Connect), payouts follow Stripe Connect timing and readiness. If you use owner-direct Stripe/Square, funds go to your provider dashboard — not a separate NXRENT wallet.\n\nWant me to check your connection mode (when signed in)?",
      resolveCheck: true,
    },
  ],
  manage_renters: [
    {
      id: "start",
      prompt:
        "Renters: add from Renters, assign a suite, invite portal login, and manage leases/documents from the profile.\n\nNeed invite help, suite assignment, or something else?",
      resolveCheck: true,
    },
  ],
  account_billing: [
    {
      id: "start",
      prompt:
        "NXRENT plan billing is under Settings → Billing (plan, card, renewal). Failed owner-plan charges have a short grace window, then payment hold before suspension — separate from renter rent.\n\nIs this about your NXRENT subscription or a renter invoice?",
      resolveCheck: true,
    },
  ],
  talk_to_support: [
    {
      id: "start",
      prompt:
        "I can open a support ticket for the marketplace team. Briefly describe the issue (salon name, what you tried, and any error text). Say **escalate** when ready, or keep chatting if you want to try more steps first.",
      resolveCheck: true,
    },
  ],
};

function getGuidedFlow(topic: GuidedTopicId): GuidedStep[] {
  return FLOWS[topic] || FLOWS.existing_owner;
}

export function getGuidedStep(topic: GuidedTopicId, stepId?: string | null): GuidedStep {
  const flow = getGuidedFlow(topic);
  return flow.find((s) => s.id === stepId) || flow[0];
}

export function wantsEscalate(text: string) {
  return /\b(escalate|talk to (a )?(human|person|agent|support)|human support|real person|talk to support)\b/i.test(
    text,
  );
}

export function parseGuidedTopic(raw: string | null | undefined): GuidedTopicId | null {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return null;
  if (v.includes("new") && v.includes("owner")) return "new_owner";
  if (v.includes("existing") && v.includes("owner")) return "existing_owner";
  if (v.includes("payout") || v.includes("payment")) return "payments_payouts";
  if (v.includes("renter")) return "manage_renters";
  if (v.includes("billing") || v.includes("account")) return "account_billing";
  if (v === "talk_to_support" || v.includes("talk to support") || v.includes("talk to a human") || v.includes("human support")) {
    return "talk_to_support";
  }
  const ids: GuidedTopicId[] = [
    "new_owner",
    "existing_owner",
    "payments_payouts",
    "manage_renters",
    "account_billing",
    "talk_to_support",
  ];
  return ids.includes(v as GuidedTopicId) ? (v as GuidedTopicId) : null;
}
