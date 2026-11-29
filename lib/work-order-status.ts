import type { WorkOrderStatus } from "@/generated/prisma/client";

/** UI labels for stored WorkOrderStatus enum values (do not expand the enum without product approval). */
export const WORK_ORDER_DISPLAY_STATUS: Record<WorkOrderStatus, string> = {
  OPEN: "New",
  IN_PROGRESS: "In Progress",
  WAITING_ON_TENANT: "Waiting on Renter",
  COMPLETED: "Completed",
};

export function workOrderDisplayStatus(status: WorkOrderStatus | string | null | undefined): string {
  const key = String(status || "").toUpperCase() as WorkOrderStatus;
  return WORK_ORDER_DISPLAY_STATUS[key] ?? String(status || "Unknown");
}
