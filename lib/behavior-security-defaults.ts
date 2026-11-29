/**
 * Defaults for UBA/UEBA detectors.
 * Override via SystemConfig key `platform.behavior_security.config` (JSON).
 */
export const BEHAVIOR_SECURITY_CONFIG_KEY = "platform.behavior_security.config";

export const BEHAVIOR_SECURITY_DEFAULTS = {
  /** Failed-password attempt counts that open/refresh a UBA alert. */
  failedLoginAlertCounts: [3, 5, 10] as number[],
  /** Window to correlate failed streak → successful sign-in (UEBA). */
  failedThenSuccessWindowMinutes: 30,
  /** Window to correlate first-seen device → privileged change (UEBA). */
  firstDevicePrivilegedWindowMinutes: 120,
  /** Local-hour quiet band start (inclusive) for unusual-hour heuristic. */
  unusualHourStartLocal: 6,
  /** Local-hour quiet band end (exclusive). */
  unusualHourEndLocal: 23,
  /** Need this many prior successful sign-ins before hour baseline is trusted. */
  minSignInsForHourBaseline: 8,
  /** How long AuthSecurityEvent rows are kept (cleanup optional). */
  eventRetentionDays: 90,
} as const;
