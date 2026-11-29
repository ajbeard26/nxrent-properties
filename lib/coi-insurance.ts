import { canUseCoiAutomation } from "@/lib/plans";
import { summarizeComplianceDocs, type ComplianceSnapshot } from "@/lib/compliance-doc-status";
import { prisma } from "@/lib/prisma";

export type CoiPortalState = ComplianceSnapshot & {
  portalPayBlocked: boolean;
};

export function coiPortalPayBlockedMessage(): string {
  return "Upload current liability insurance (COI) in your portal Documents before paying online. Contact your salon if you need help.";
}

export function coiMoveInBlockedMessage(): string {
  return "Insurance (COI) must be reviewed before move-in when the COI gate is enabled. Confirm insurance reviewed on the checklist, or upload a current COI on the renter profile first.";
}

export function coiPortalProvisionBlockedMessage(): string {
  return "Portal access is blocked until this renter has a current liability insurance (COI) on file. Upload an unexpired insurance document first, or turn off the COI gate in Automations.";
}

const ownerCoiSelect = {
  coiPortalGateEnabled: true,
  selectedPlan: true,
} as const;

function coiGateActive(owner: { coiPortalGateEnabled: boolean; selectedPlan: string | null } | null | undefined) {
  return Boolean(owner?.coiPortalGateEnabled) && canUseCoiAutomation(owner?.selectedPlan);
}

/** True when owner has COI gate enabled on a plan that includes the feature. */
export async function isOwnerCoiGateEnabled(ownerId: string): Promise<boolean> {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: ownerCoiSelect,
  });
  return coiGateActive(owner);
}

/**
 * True when COI gate is on and the renter has missing/expired insurance —
 * used to block portal invite / activation.
 */
export async function isCoiPortalProvisionBlocked(tenantId: string): Promise<boolean> {
  return isCoiPortalPayBlocked(tenantId);
}

/** True when owner enabled gate and renter has no unexpired INSURANCE document. */
export async function isCoiPortalPayBlocked(tenantId: string): Promise<boolean> {
  const row = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      location: { select: { owner: { select: ownerCoiSelect } } },
      suite: { select: { location: { select: { owner: { select: ownerCoiSelect } } } } },
    },
  });
  if (!coiGateActive(row?.suite?.location.owner ?? row?.location.owner)) return false;
  const status = await tenantCoiPortalState(tenantId, true);
  return status.portalPayBlocked;
}

export async function tenantCoiPortalState(
  tenantId: string,
  gateEnabled?: boolean,
): Promise<CoiPortalState> {
  let gate = gateEnabled;
  if (gate === undefined) {
    const row = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        location: { select: { owner: { select: ownerCoiSelect } } },
        suite: { select: { location: { select: { owner: { select: ownerCoiSelect } } } } },
      },
    });
    gate = coiGateActive(row?.suite?.location.owner ?? row?.location.owner);
  }

  const docs = await prisma.tenantDocument.findMany({
    where: { tenantId, docCategory: "INSURANCE" },
    select: { expiresAt: true },
    orderBy: [{ expiresAt: "desc" }, { createdAt: "desc" }],
  });

  const snapshot = summarizeComplianceDocs(docs);
  return {
    ...snapshot,
    portalPayBlocked: Boolean(gate) && (snapshot.status === "missing" || snapshot.status === "expired"),
  };
}
