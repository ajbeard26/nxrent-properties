import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canUseWorkspaceAiCopilots } from "@/lib/plans";
import { adminOpenaiChat } from "@/lib/admin-openai";
import { gateOwnerOrTeamWorkspace } from "@/lib/owner-workspace-gate";
import { getOwnerAccessContext, hasOwnerPermission } from "@/lib/owner-permissions";
import { InputValidationError, asTrimmedString, readJsonObject } from "@/lib/api-input";
import { requireRole } from "@/lib/require-role";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";

const MAX_TOPIC = 1800;
const MAX_PROMPT = 2400;

function clip(s: string, max: number) {
  const t = String(s || "").trim();
  return t.length > max ? t.slice(0, max) : t;
}

export async function POST(req: Request) {
  const user = await requireRole("OWNER", { message: "Salon workspace account required" });
  if (user instanceof NextResponse) return user;

  const gate = await gateOwnerOrTeamWorkspace(req, user);
  if (gate) return gate;

  const limited = await limitAuthenticatedRequest(req, "ai-copilot", user.id, {
    perIp: 40,
    perUser: 30,
    windowMs: 15 * 60 * 1000,
  });
  if (limited) return limited;

  const ctx = await getOwnerAccessContext(user);
  if (!ctx) {
    return NextResponse.json({ error: "Workspace access required" }, { status: 403 });
  }

  if (!canUseWorkspaceAiCopilots(ctx.plan)) {
    return NextResponse.json(
      { error: "Workspace assistant is available on Growth and Scale plans." },
      { status: 403 },
    );
  }

  let body: {
    action?: string;
    topic?: string;
    tone?: string;
    ticketId?: string;
    prompt?: string;
  };
  try {
    body = (await readJsonObject(req)) as typeof body;
  } catch (error) {
    if (error instanceof InputValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = asTrimmedString(body.action, "action");
  const ownerId = ctx.ownerId;

  try {
    if (action === "draft_renter_message") {
      if (!hasOwnerPermission(ctx, "messages.write")) {
        return NextResponse.json({ error: "You do not have permission to draft renter messages." }, { status: 403 });
      }
      const topic = clip(asTrimmedString(body.topic, "topic"), MAX_TOPIC);
      const tone = clip(asTrimmedString(body.tone ?? "professional", "tone"), 40);
      if (!topic) {
        return NextResponse.json({ error: "topic is required" }, { status: 400 });
      }
      const owner = await prisma.salonOwner.findUnique({
        where: { id: ownerId },
        select: { salonName: true, name: true, email: true },
      });
      if (!owner) {
        return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
      }
      const fromLabel = owner.salonName || owner.name || owner.email || "your salon";
      const text = await adminOpenaiChat(
        [
          {
            role: "system",
            content:
              "You write concise, professional messages from a salon / suite rental operator to their booth or suite renter. Output only the message body (no subject line). Never promise legal outcomes. Keep under 220 words.",
          },
          {
            role: "user",
            content: `Tone: ${tone}.\nFrom business: ${fromLabel}.\nWhat the message should cover: ${topic}\n\nWrite text they can paste into NXRENT renter messaging after review.`,
          },
        ],
        700,
      );
      return NextResponse.json({ text, disclaimer: "AI-generated — review before sending." });
    }

    if (action === "summarize_my_ticket") {
      if (!hasOwnerPermission(ctx, "messages.read")) {
        return NextResponse.json({ error: "You do not have permission to view support threads." }, { status: 403 });
      }
      const ticketId = asTrimmedString(body.ticketId, "ticketId");

      const ticket = await prisma.supportTicket.findFirst({
        where: {
          id: ticketId,
          OR: [{ ownerId }, { tenant: { suite: { location: { ownerId } } } }],
        },
        include: {
          replies: { orderBy: { createdAt: "asc" } },
          owner: { select: { salonName: true, email: true } },
          tenant: { select: { name: true, email: true } },
        },
      });
      if (!ticket) {
        return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
      }

      const thread = [
        `Subject: ${ticket.subject}`,
        `Initial: ${ticket.body}`,
        ...ticket.replies.map((r, i) => `Reply ${i + 1} (${r.authorRole}): ${r.body}`),
      ].join("\n\n");

      const text = await adminOpenaiChat(
        [
          {
            role: "system",
            content:
              "You summarize support tickets for the salon owner who opened them. Output: (1) Situation (2) Key facts (3) Open items / risks (4) Suggested next step. Be neutral and factual. Under 220 words.",
          },
          { role: "user", content: clip(thread, 12000) },
        ],
        800,
      );
      return NextResponse.json({ text, disclaimer: "AI-generated summary — verify facts before acting." });
    }

    if (action === "lease_clause_help") {
      if (!hasOwnerPermission(ctx, "tenants.read")) {
        return NextResponse.json({ error: "You do not have permission to use this assistant." }, { status: 403 });
      }
      const prompt = clip(asTrimmedString(body.prompt, "prompt"), MAX_PROMPT);
      const owner = await prisma.salonOwner.findUnique({
        where: { id: ownerId },
        select: {
          salonName: true,
          name: true,
          agreementTerminology: true,
        },
      });
      if (!owner) {
        return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
      }
      const text = await adminOpenaiChat(
        [
          {
            role: "system",
            content:
              "You suggest optional lease or rental agreement language for independent salon suite operators. Output a short clause or bullet list suitable to paste into a template — not legal advice. Include a one-line caveat that an attorney should review. Under 200 words.",
          },
          {
            role: "user",
            content: `Workspace terminology preference: ${owner.agreementTerminology}. Business: ${owner.salonName || owner.name || "Salon"}.\n\nRequest: ${prompt}`,
          },
        ],
        800,
      );
      return NextResponse.json({ text, disclaimer: "Not legal advice — human review required before use." });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Assistant error";
    if (msg.includes("Missing NXRENT_OPENAI") || msg.includes("OPENAI_API_KEY")) {
      return NextResponse.json({ error: "AI assistant is not configured on this server." }, { status: 501 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
