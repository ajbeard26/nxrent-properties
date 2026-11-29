type CoiReminderWindow = 30 | 14 | 7;

/**
 * The notice that applies today. A missed exact day still sends while the
 * document is inside that window (30–15, 14–8, or 7–0 days left).
 */
export function coiUpcomingWindow(daysUntilExpiry: number): CoiReminderWindow | null {
  if (!Number.isFinite(daysUntilExpiry) || daysUntilExpiry < 0) return null;
  if (daysUntilExpiry <= 7) return 7;
  if (daysUntilExpiry <= 14) return 14;
  if (daysUntilExpiry <= 30) return 30;
  return null;
}
