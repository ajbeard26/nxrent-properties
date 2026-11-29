import type {
  WaitlistEntry,
  WaitlistPipelineStage,
} from "@/app/waitlist/_components/types";

type PipelineStageDefinition = {
  id: WaitlistPipelineStage;
  label: string;
  shortLabel: string;
  tone: "slate" | "blue" | "violet" | "amber" | "emerald";
};

const ACTIVE_PIPELINE_STAGES: PipelineStageDefinition[] = [
  { id: "NEW_LEAD", label: "New lead", shortLabel: "New", tone: "blue" },
  { id: "WAITLISTED", label: "Waitlisted", shortLabel: "Waitlist", tone: "slate" },
  { id: "CONTACTED", label: "Contacted", shortLabel: "Contacted", tone: "blue" },
  { id: "TOUR_SCHEDULED", label: "Tour scheduled", shortLabel: "Tour set", tone: "violet" },
  { id: "TOUR_COMPLETED", label: "Tour completed", shortLabel: "Toured", tone: "violet" },
  { id: "APPLICATION_SENT", label: "Application sent", shortLabel: "App sent", tone: "amber" },
  { id: "APPLICATION_IN_PROGRESS", label: "Application in progress", shortLabel: "In progress", tone: "amber" },
  { id: "APPLICATION_SUBMITTED", label: "Application submitted", shortLabel: "Submitted", tone: "amber" },
  { id: "UNDER_REVIEW", label: "Under review", shortLabel: "Review", tone: "amber" },
  { id: "APPROVED", label: "Approved", shortLabel: "Approved", tone: "emerald" },
  { id: "AGREEMENT_SENT", label: "Agreement sent", shortLabel: "Agreement", tone: "violet" },
  { id: "AGREEMENT_SIGNED", label: "Agreement signed", shortLabel: "Signed", tone: "emerald" },
  { id: "MOVE_IN_SCHEDULED", label: "Move-in scheduled", shortLabel: "Move-in", tone: "emerald" },
  { id: "ACTIVE_RENTER", label: "Active renter", shortLabel: "Active", tone: "emerald" },
];

const CLOSED_PIPELINE_STAGES: PipelineStageDefinition[] = [
  { id: "DENIED", label: "Denied", shortLabel: "Denied", tone: "slate" },
  { id: "WITHDRAWN", label: "Withdrawn", shortLabel: "Withdrawn", tone: "slate" },
  { id: "INACTIVE", label: "Inactive", shortLabel: "Inactive", tone: "slate" },
];

export const PIPELINE_STAGE_LABELS = Object.fromEntries(
  [...ACTIVE_PIPELINE_STAGES, ...CLOSED_PIPELINE_STAGES].map((stage) => [stage.id, stage.label]),
) as Record<WaitlistPipelineStage, string>;

export function resolveWaitlistPipelineStage(entry: WaitlistEntry): WaitlistPipelineStage {
  if (entry.pipelineStage) return entry.pipelineStage;
  if (entry.status === "CONVERTED" || entry.convertedTenantId) return "ACTIVE_RENTER";
  if (entry.applicationStage === "CONVERTED") return "ACTIVE_RENTER";
  if (entry.applicationStage === "APPROVED") return "APPROVED";
  if (entry.applicationStage === "DECLINED") return "DENIED";
  if (entry.applicationStage === "WITHDRAWN") return "WITHDRAWN";
  if (entry.applicationStage === "REVIEWING") return "UNDER_REVIEW";
  if (entry.applicationSubmittedAt) return "APPLICATION_SUBMITTED";
  if (entry.applicationPublicToken) return "APPLICATION_SENT";
  if (entry.tourStatus === "COMPLETED" || entry.tourCompletedAt) return "TOUR_COMPLETED";
  if (entry.tourAt) return "TOUR_SCHEDULED";
  if (entry.status === "CONTACTED") return "CONTACTED";
  if (entry.applicationStage === "WAITLISTED") return "WAITLISTED";
  if (entry.status === "REMOVED") return "INACTIVE";
  return "NEW_LEAD";
}

export function pipelinePatchForStage(stage: WaitlistPipelineStage): Record<string, unknown> {
  if (stage === "CONTACTED") return { pipelineStage: stage, status: "CONTACTED" };
  if (stage === "WAITLISTED") return { pipelineStage: stage, status: "WAITING" };
  if (stage === "UNDER_REVIEW") return { pipelineStage: stage, applicationStage: "REVIEWING" };
  if (stage === "APPROVED") return { pipelineStage: stage, applicationStage: "APPROVED" };
  if (stage === "DENIED") return { pipelineStage: stage, applicationStage: "DECLINED" };
  if (stage === "WITHDRAWN") return { pipelineStage: stage, applicationStage: "WITHDRAWN" };
  if (stage === "INACTIVE") return { pipelineStage: stage, status: "REMOVED" };
  return { pipelineStage: stage };
}

export type PipelineBoardColumn =
  | "NEW_LEADS"
  | "APPLICATION"
  | "REVIEW"
  | "TOUR"
  | "APPROVED"
  | "ONBOARDING"
  | "CONVERTED"
  | "WAITLISTED"
  | "DENIED"
  | "WITHDRAWN"
  | "INACTIVE";

export const PRIMARY_BOARD_COLUMNS: Array<{
  id: PipelineBoardColumn;
  label: string;
  dropStage: WaitlistPipelineStage | null;
}> = [
  { id: "NEW_LEADS", label: "New Leads", dropStage: "NEW_LEAD" },
  { id: "APPLICATION", label: "Application Submitted", dropStage: "APPLICATION_SUBMITTED" },
  { id: "REVIEW", label: "Under Review", dropStage: "UNDER_REVIEW" },
  { id: "TOUR", label: "Tour Scheduled", dropStage: "TOUR_SCHEDULED" },
  { id: "APPROVED", label: "Approved", dropStage: "APPROVED" },
  { id: "ONBOARDING", label: "Onboarding", dropStage: "AGREEMENT_SENT" },
  { id: "CONVERTED", label: "Converted to Renter", dropStage: null },
];

export const ALTERNATE_BOARD_COLUMNS: Array<{
  id: PipelineBoardColumn;
  label: string;
  dropStage: WaitlistPipelineStage | null;
}> = [
  { id: "WAITLISTED", label: "Waitlisted", dropStage: "WAITLISTED" },
  { id: "DENIED", label: "Denied", dropStage: "DENIED" },
  { id: "WITHDRAWN", label: "Withdrawn", dropStage: "WITHDRAWN" },
];

export function boardColumnForStage(stage: WaitlistPipelineStage): PipelineBoardColumn {
  switch (stage) {
    case "NEW_LEAD":
    case "CONTACTED":
      return "NEW_LEADS";
    case "APPLICATION_SENT":
    case "APPLICATION_IN_PROGRESS":
    case "APPLICATION_SUBMITTED":
      return "APPLICATION";
    case "UNDER_REVIEW":
      return "REVIEW";
    case "TOUR_SCHEDULED":
    case "TOUR_COMPLETED":
      return "TOUR";
    case "APPROVED":
      return "APPROVED";
    case "AGREEMENT_SENT":
    case "AGREEMENT_SIGNED":
    case "MOVE_IN_SCHEDULED":
      return "ONBOARDING";
    case "ACTIVE_RENTER":
      return "CONVERTED";
    case "WAITLISTED":
      return "WAITLISTED";
    case "DENIED":
      return "DENIED";
    case "WITHDRAWN":
      return "WITHDRAWN";
    default:
      return "INACTIVE";
  }
}

export function isSensitiveBoardDrop(stage: WaitlistPipelineStage): boolean {
  return stage === "APPROVED" || stage === "DENIED" || stage === "WITHDRAWN" || stage === "INACTIVE";
}
