import { autoCloseIdleSupportTickets } from "@/lib/support-ticket-close";

export async function runAutoCloseSupportTickets() {
  return autoCloseIdleSupportTickets();
}
