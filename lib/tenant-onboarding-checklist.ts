/** Shared checklist for owner + renter portals (manual + auto-detected steps). */

import {
  taskShowsRenterUploadButton,
  type OwnerOnboardingSection,
  type OwnerOnboardingTask,
} from "./owner-onboarding";
import { flowTextResponseKey } from "./onboarding-flow-text";

/** Persisted prefix for owner-defined flow tasks on the tenant checklist. */
const FLOW_TASK_STEP_PREFIX = "ot:";

function flowTaskStepId(taskId: string): string {
  return `${FLOW_TASK_STEP_PREFIX}${taskId}`;
}

export function parseFlowTaskStepId(stepId: string): string | null {
  if (!stepId.startsWith(FLOW_TASK_STEP_PREFIX)) return null;
  const rest = stepId.slice(FLOW_TASK_STEP_PREFIX.length);
  return rest || null;
}

export function collectFlowTaskIds(flow: OwnerOnboardingSection[]): Set<string> {
  const ids = new Set<string>();
  for (const sec of flow) {
    for (const t of sec.tasks) {
      ids.add(t.id);
    }
  }
  return ids;
}

export function findFlowTaskByStepId(
  flow: OwnerOnboardingSection[],
  stepId: string,
): { sectionId: string; taskId: string } | null {
  const taskId = parseFlowTaskStepId(stepId);
  if (!taskId) return null;
  for (const sec of flow) {
    for (const t of sec.tasks) {
      if (t.id === taskId) return { sectionId: sec.id, taskId };
    }
  }
  return null;
}

function flowTaskBlurb(task: OwnerOnboardingTask, opts?: { skipResourceLabels?: boolean }): string {
  const parts: string[] = [];
  if (task.notes?.trim()) parts.push(task.notes.trim());
  if (!opts?.skipResourceLabels && task.resources?.length) {
    const bits = task.resources
      .map((r) => {
        if (r.kind === "text") return r.label?.trim() || "";
        return r.label?.trim() ? r.label.trim() : r.url;
      })
      .filter(Boolean)
      .slice(0, 4);
    if (bits.length) parts.push(bits.join(" · "));
  }
  if (parts.length) return parts.join(" · ");
  if (task.resources?.some((r) => r.url)) return "";
  return "Mark when you’ve finished this step.";
}

export type ChecklistStepLink = {
  label: string;
  url: string;
  kind: "link" | "attachment";
};

export type ChecklistTextPrompt = {
  id: string;
  label: string;
  hint?: string;
  value: string;
};

type OnboardingManualRole = "owner" | "tenant";

export type TenantOnboardingSnapshot = {
  suiteId: string | null;
  userId: string | null;
  leaseAcknowledgedAt: Date | null;
  autoPayEnabled: boolean;
  stripePaymentMethodId: string | null;
  squareCardId: string | null;
  leaseProgramEnabled: boolean;
  welcomePacketSentAt: Date | null;
};

type OnboardingStepDef = {
  id: string;
  title: string;
  blurb: string;
  /** Who may toggle when not auto-completed; null = auto only */
  manualRole: OnboardingManualRole | null;
  isAuto: (t: TenantOnboardingSnapshot) => boolean;
  /** Include in progress denominator */
  applies: (t: TenantOnboardingSnapshot) => boolean;
};

const TENANT_ONBOARDING_STEPS: OnboardingStepDef[] = [
  {
    id: "suite_assigned",
    title: "Assigned to a unit",
    blurb: "Shows on the lease summary and portal.",
    manualRole: null,
    isAuto: (t) => Boolean(t.suiteId),
    applies: () => true,
  },
  {
    id: "portal_live",
    title: "Portal access enabled",
    blurb: "Renter can sign in with their email.",
    manualRole: null,
    isAuto: (t) => Boolean(t.userId),
    applies: () => true,
  },
  {
    id: "owner_walkthrough",
    title: "Explained rent and billing",
    blurb: "You walked through rent amount, due dates, and how the portal works.",
    manualRole: "owner",
    isAuto: () => false,
    applies: () => true,
  },
  {
    id: "welcome_sent",
    title: "Welcome packet shared",
    blurb: "Auto-completes when the welcome packet email is sent. Renters can also view it under Portal → Onboarding.",
    manualRole: "owner",
    isAuto: (t) => Boolean(t.welcomePacketSentAt),
    applies: () => true,
  },
  {
    id: "tenant_signed_in",
    title: "Sign in to your portal",
    blurb: "Complete at least one successful login.",
    manualRole: "tenant",
    isAuto: () => false,
    applies: () => true,
  },
  {
    id: "profile_confirmed",
    title: "Review your account details",
    blurb: "Confirm name, email, and phone under Account.",
    manualRole: "tenant",
    isAuto: () => false,
    applies: () => true,
  },
  {
    id: "lease_ack",
    title: "Review your agreement",
    blurb: "Acknowledged in the portal when your salon uses agreements.",
    manualRole: null,
    isAuto: (t) => Boolean(t.leaseAcknowledgedAt),
    applies: (t) => t.leaseProgramEnabled,
  },
  {
    id: "payment_ready",
    title: "Set up payment or autopay",
    blurb: "Card, ACH on file, or autopay is on.",
    manualRole: null,
    isAuto: (t) =>
      Boolean(t.autoPayEnabled || (t.stripePaymentMethodId && t.stripePaymentMethodId.length > 0) || (t.squareCardId && t.squareCardId.length > 0)),
    applies: () => true,
  },
];

const STEP_IDS = new Set(TENANT_ONBOARDING_STEPS.map((s) => s.id));
const FLOW_STEP_ID_RE = /^ot:[a-zA-Z0-9_-]+$/;

export function parseOnboardingChecklistDone(raw: unknown): Set<string> {
  if (!Array.isArray(raw)) return new Set();
  const out = new Set<string>();
  for (const x of raw) {
    if (typeof x !== "string") continue;
    if (STEP_IDS.has(x)) out.add(x);
    else if (FLOW_STEP_ID_RE.test(x)) out.add(x);
  }
  return out;
}

/** Persist checklist IDs. When `validFlowTaskIds` is set, only `ot:` keys for those task ids are kept. */
export function serializeOnboardingChecklistDone(done: Set<string>, validFlowTaskIds?: Set<string>): string[] {
  const out: string[] = [];
  for (const s of TENANT_ONBOARDING_STEPS) {
    if (done.has(s.id)) out.push(s.id);
  }
  if (validFlowTaskIds) {
    for (const tid of validFlowTaskIds) {
      const k = flowTaskStepId(tid);
      if (done.has(k)) out.push(k);
    }
  } else {
    for (const k of done) {
      if (FLOW_STEP_ID_RE.test(k)) out.push(k);
    }
  }
  return out;
}

type ChecklistStepResponse = {
  id: string;
  title: string;
  blurb: string;
  done: boolean;
  source: "auto" | "manual";
  bucket: "owner" | "tenant";
  canToggle: boolean;
  /** Groups rows in the renter portal (owner flow section title, etc.). */
  sectionTitle?: string | null;
  /** Flow-task links / attachments (https URLs only from sanitize). */
  links?: ChecklistStepLink[];
  /** Flow task: shortcut to renter document uploads. */
  showRenterUpload?: boolean;
  /** Flow task: free-text fields configured by the owner. */
  textPrompts?: ChecklistTextPrompt[];
};

export function buildChecklistResponse(
  snapshot: TenantOnboardingSnapshot,
  manualDone: Set<string>,
  viewer: "owner" | "tenant",
  canOwnerWrite: boolean,
): { steps: ChecklistStepResponse[]; done: number; total: number } {
  let done = 0;
  let total = 0;
  const steps: ChecklistStepResponse[] = [];

  for (const def of TENANT_ONBOARDING_STEPS) {
    if (!def.applies(snapshot)) continue;
    total += 1;
    const auto = def.isAuto(snapshot);
    const manual = manualDone.has(def.id);
    const completed = auto || manual;
    if (completed) done += 1;

    const bucket: "owner" | "tenant" = def.manualRole === "tenant" ? "tenant" : "owner";

    const canToggle =
      def.manualRole === "owner"
        ? viewer === "owner" && canOwnerWrite && !auto
        : def.manualRole === "tenant"
          ? viewer === "tenant" && !auto
          : false;

    steps.push({
      id: def.id,
      title: def.title,
      blurb: def.blurb,
      done: completed,
      source: completed && auto ? "auto" : "manual",
      bucket,
      canToggle,
      sectionTitle: null,
    });
  }

  return { steps, done, total };
}

/** Rows from the salon owner’s onboarding flow (renter completes in portal). */
function buildFlowTaskChecklistRows(
  manualDone: Set<string>,
  ownerFlow: OwnerOnboardingSection[],
  canToggle: boolean,
  flowTextResponses: Record<string, string> = {},
): ChecklistStepResponse[] {
  const rows: ChecklistStepResponse[] = [];
  for (const sec of ownerFlow) {
    const sectionHeading = sec.title?.trim() || "Checklist";
    for (const task of sec.tasks) {
      if (!task.title?.trim()) continue;
      const id = flowTaskStepId(task.id);
      const completed = manualDone.has(id);
      const links: ChecklistStepLink[] = (task.resources || [])
        .filter((r) => r.kind !== "text" && r.url && r.label)
        .map((r) => ({
          label: r.label.trim(),
          url: r.url,
          kind: r.kind === "attachment" ? "attachment" : "link",
        }));
      const textPrompts: ChecklistTextPrompt[] = (task.resources || [])
        .filter((r) => r.kind === "text" && r.label?.trim())
        .map((r) => {
          const key = flowTextResponseKey(task.id, r.id);
          return {
            id: r.id,
            label: r.label.trim(),
            hint: r.hint?.trim() || undefined,
            value: flowTextResponses[key] ?? "",
          };
        });
      const skipLabelsInBlurb = links.length > 0 || textPrompts.length > 0;
      const showRenterUpload = taskShowsRenterUploadButton(task);
      rows.push({
        id,
        title: task.title.trim(),
        blurb: flowTaskBlurb(task, { skipResourceLabels: skipLabelsInBlurb }),
        done: completed,
        source: "manual",
        bucket: "tenant",
        canToggle,
        sectionTitle: sectionHeading,
        ...(links.length ? { links } : {}),
        ...(textPrompts.length ? { textPrompts } : {}),
        ...(showRenterUpload ? { showRenterUpload: true } : {}),
      });
    }
  }
  return rows;
}

/** Renter portal: owner flow tasks + tenant-only steps + auto status rows (no salon-setup column). */
export function buildTenantPortalSteps(
  snapshot: TenantOnboardingSnapshot,
  manualDone: Set<string>,
  ownerFlow: OwnerOnboardingSection[],
  flowTextResponses: Record<string, string> = {},
): { steps: ChecklistStepResponse[]; done: number; total: number } {
  const steps: ChecklistStepResponse[] = [];
  steps.push(...buildFlowTaskChecklistRows(manualDone, ownerFlow, true, flowTextResponses));

  for (const def of TENANT_ONBOARDING_STEPS) {
    if (def.manualRole !== "tenant") continue;
    if (!def.applies(snapshot)) continue;
    const auto = def.isAuto(snapshot);
    const manual = manualDone.has(def.id);
    const completed = auto || manual;
    steps.push({
      id: def.id,
      title: def.title,
      blurb: def.blurb,
      done: completed,
      source: completed && auto ? "auto" : "manual",
      bucket: "tenant",
      canToggle: !auto,
      sectionTitle: "Your account",
    });
  }

  for (const def of TENANT_ONBOARDING_STEPS) {
    if (def.id !== "lease_ack" && def.id !== "payment_ready") continue;
    if (!def.applies(snapshot)) continue;
    const auto = def.isAuto(snapshot);
    steps.push({
      id: def.id,
      title: def.title,
      blurb: def.blurb,
      done: auto,
      source: "auto",
      bucket: "tenant",
      canToggle: false,
      sectionTitle: "Status",
    });
  }

  const total = steps.length;
  const done = steps.filter((s) => s.done).length;
  return { steps, done, total };
}

/** Owner tenant modal: same two columns, with flow tasks in the renter column (read-only for owner). */
export function mergeOwnerChecklistWithFlow(
  base: { steps: ChecklistStepResponse[]; done: number; total: number },
  manualDone: Set<string>,
  ownerFlow: OwnerOnboardingSection[],
  flowTextResponses: Record<string, string> = {},
): { steps: ChecklistStepResponse[]; done: number; total: number } {
  const flowRows = buildFlowTaskChecklistRows(manualDone, ownerFlow, false, flowTextResponses);
  const ownerRows = base.steps.filter((s) => s.bucket === "owner");
  const tenantRows = base.steps.filter((s) => s.bucket === "tenant");
  const mergedSteps = [...ownerRows, ...flowRows, ...tenantRows];
  const total = mergedSteps.length;
  const done = mergedSteps.filter((s) => s.done).length;
  return { steps: mergedSteps, done, total };
}

export function getStepDef(stepId: string): OnboardingStepDef | undefined {
  return TENANT_ONBOARDING_STEPS.find((s) => s.id === stepId);
}
