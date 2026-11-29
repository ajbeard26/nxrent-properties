export const ADVANCED_BILLING_CADENCES = [
  "MONTHLY",
  "WEEKLY",
  "BIWEEKLY",
  "FOUR_WEEKLY",
  "SEMIMONTHLY",
  "DAILY",
  "CUSTOM",
  "ONE_TIME",
  "MANUAL",
] as const;

export type AdvancedBillingCadence = (typeof ADVANCED_BILLING_CADENCES)[number];
type BillingIntervalUnit = "DAY" | "WEEK" | "MONTH";
type BillingProrationMode = "NONE" | "DAILY";
type BillingDiscountType = "NONE" | "FLAT" | "PERCENT";

type RecurringBillingCharge = {
  id: string;
  label: string;
  amount: number;
};

export type AdvancedBillingScheduleConfig = {
  version: 1;
  cadence: AdvancedBillingCadence;
  startDate: string | null;
  endDate: string | null;
  invoiceDay: number;
  secondInvoiceDay: number;
  weekday: number;
  intervalCount: number;
  intervalUnit: BillingIntervalUnit;
  invoiceLeadDays: number;
  dueDays: number;
  graceDays: number | null;
  autoInvoice: boolean;
  autoCollect: boolean;
  prorationMode: BillingProrationMode;
  discountType: BillingDiscountType;
  discountValue: number;
  recurringCharges: RecurringBillingCharge[];
  pausedFrom: string | null;
  pausedUntil: string | null;
};

export type BillingSchedulePreviewRow = {
  key: string;
  serviceDate: Date;
  invoiceDate: Date;
  dueDate: Date;
  subtotal: number;
  discount: number;
  total: number;
  prorated: boolean;
};

const DAY_MS = 86_400_000;

function money(value: number) {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function ymd(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function parseYmd(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  return ymd(date) === value ? date : null;
}

function dateAtUtcNoon(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 12));
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY_MS);
}

function addMonthsClamped(date: Date, months: number, day = date.getUTCDate()) {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1, 12));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, lastDay), 12));
}

function safeDateString(value: unknown) {
  return parseYmd(value) ? String(value) : null;
}

export function defaultAdvancedBillingSchedule(input?: {
  cadence?: string | null;
  chargeDays?: number[];
  weekday?: number | null;
  dueDays?: number | null;
  autoInvoice?: boolean;
}): AdvancedBillingScheduleConfig {
  const legacyCadence = String(input?.cadence ?? "MONTHLY").toUpperCase();
  const cadence: AdvancedBillingCadence = ADVANCED_BILLING_CADENCES.includes(legacyCadence as AdvancedBillingCadence)
    ? (legacyCadence as AdvancedBillingCadence)
    : "MONTHLY";
  const chargeDays = input?.chargeDays?.filter((day) => Number.isInteger(day) && day >= 1 && day <= 31) ?? [];
  return {
    version: 1,
    cadence,
    startDate: null,
    endDate: null,
    invoiceDay: chargeDays[0] ?? 1,
    secondInvoiceDay: chargeDays[1] ?? 15,
    weekday: clampInt(input?.weekday, 0, 6, 1),
    intervalCount: 1,
    intervalUnit: "MONTH",
    invoiceLeadDays: 0,
    dueDays: clampInt(input?.dueDays, 0, 90, 7),
    graceDays: null,
    autoInvoice: Boolean(input?.autoInvoice),
    autoCollect: false,
    prorationMode: "NONE",
    discountType: "NONE",
    discountValue: 0,
    recurringCharges: [],
    pausedFrom: null,
    pausedUntil: null,
  };
}

export function parseAdvancedBillingSchedule(
  raw: unknown,
  fallback?: Parameters<typeof defaultAdvancedBillingSchedule>[0],
): AdvancedBillingScheduleConfig {
  const base = defaultAdvancedBillingSchedule(fallback);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const value = raw as Record<string, unknown>;
  const cadenceValue = String(value.cadence ?? base.cadence).toUpperCase();
  const cadence = ADVANCED_BILLING_CADENCES.includes(cadenceValue as AdvancedBillingCadence)
    ? (cadenceValue as AdvancedBillingCadence)
    : base.cadence;
  const intervalUnitValue = String(value.intervalUnit ?? base.intervalUnit).toUpperCase();
  const intervalUnit: BillingIntervalUnit = ["DAY", "WEEK", "MONTH"].includes(intervalUnitValue)
    ? (intervalUnitValue as BillingIntervalUnit)
    : base.intervalUnit;
  const discountTypeValue = String(value.discountType ?? base.discountType).toUpperCase();
  const discountType: BillingDiscountType = ["NONE", "FLAT", "PERCENT"].includes(discountTypeValue)
    ? (discountTypeValue as BillingDiscountType)
    : base.discountType;
  const prorationMode: BillingProrationMode = value.prorationMode === "DAILY" ? "DAILY" : "NONE";
  const recurringCharges = Array.isArray(value.recurringCharges)
    ? value.recurringCharges.slice(0, 20).flatMap((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return [];
        const row = item as Record<string, unknown>;
        const label = String(row.label ?? "").trim().slice(0, 80);
        const amount = money(Number(row.amount));
        if (!label || !Number.isFinite(amount) || amount < 0 || amount > 999_999) return [];
        return [{ id: String(row.id ?? `charge-${index + 1}`).slice(0, 80), label, amount }];
      })
    : [];
  return {
    version: 1,
    cadence,
    startDate: safeDateString(value.startDate),
    endDate: safeDateString(value.endDate),
    invoiceDay: clampInt(value.invoiceDay, 1, 31, base.invoiceDay),
    secondInvoiceDay: clampInt(value.secondInvoiceDay, 1, 31, base.secondInvoiceDay),
    weekday: clampInt(value.weekday, 0, 6, base.weekday),
    intervalCount: clampInt(value.intervalCount, 1, 365, 1),
    intervalUnit,
    invoiceLeadDays: clampInt(value.invoiceLeadDays, 0, 90, 0),
    dueDays: clampInt(value.dueDays, 0, 90, base.dueDays),
    graceDays: value.graceDays === null || value.graceDays === undefined || value.graceDays === ""
      ? null
      : clampInt(value.graceDays, 0, 60, 0),
    autoInvoice: Boolean(value.autoInvoice),
    autoCollect: Boolean(value.autoCollect),
    prorationMode,
    discountType,
    discountValue: Math.min(999_999, Math.max(0, money(Number(value.discountValue) || 0))),
    recurringCharges,
    pausedFrom: safeDateString(value.pausedFrom),
    pausedUntil: safeDateString(value.pausedUntil),
  };
}

function isPaused(config: AdvancedBillingScheduleConfig, date: Date) {
  const key = ymd(date);
  if (!config.pausedFrom) return false;
  if (key < config.pausedFrom) return false;
  return !config.pausedUntil || key <= config.pausedUntil;
}

function scheduleAnchor(config: AdvancedBillingScheduleConfig, from: Date) {
  return parseYmd(config.startDate) ?? dateAtUtcNoon(from);
}

function nextWeekday(from: Date, weekday: number) {
  const delta = (weekday - from.getUTCDay() + 7) % 7;
  return addDays(from, delta);
}

function monthlyDates(from: Date, config: AdvancedBillingScheduleConfig, count: number) {
  const result: Date[] = [];
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1, 12));
  const days = config.cadence === "SEMIMONTHLY"
    ? [...new Set([config.invoiceDay, config.secondInvoiceDay])].sort((a, b) => a - b)
    : [config.invoiceDay];
  while (result.length < count && result.length < 120) {
    const lastDay = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0, 12)).getUTCDate();
    for (const day of days) {
      const candidate = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), Math.min(day, lastDay), 12));
      if (candidate >= from) result.push(candidate);
      if (result.length >= count) break;
    }
    cursor = addMonthsClamped(cursor, 1, 1);
  }
  return result;
}

function intervalDates(from: Date, config: AdvancedBillingScheduleConfig, count: number) {
  const anchor = scheduleAnchor(config, from);
  let stepDays = 1;
  if (config.cadence === "WEEKLY") stepDays = 7;
  if (config.cadence === "BIWEEKLY") stepDays = 14;
  if (config.cadence === "FOUR_WEEKLY") stepDays = 28;
  if (config.cadence === "DAILY") stepDays = 1;
  if (config.cadence === "CUSTOM" && config.intervalUnit !== "MONTH") {
    stepDays = config.intervalCount * (config.intervalUnit === "WEEK" ? 7 : 1);
  }
  let cursor = ["WEEKLY", "BIWEEKLY", "FOUR_WEEKLY"].includes(config.cadence)
    ? nextWeekday(anchor, config.weekday)
    : anchor;
  if (config.cadence === "CUSTOM" && config.intervalUnit === "MONTH") {
    const result: Date[] = [];
    while (cursor < from) cursor = addMonthsClamped(cursor, config.intervalCount, config.invoiceDay);
    while (result.length < count) {
      result.push(cursor);
      cursor = addMonthsClamped(cursor, config.intervalCount, config.invoiceDay);
    }
    return result;
  }
  while (cursor < from) cursor = addDays(cursor, stepDays);
  return Array.from({ length: count }, (_, index) => addDays(cursor, index * stepDays));
}

export function calculateBillingSchedulePreview(input: {
  config: AdvancedBillingScheduleConfig;
  baseAmount: number;
  from?: Date;
  count?: number;
}): BillingSchedulePreviewRow[] {
  const { config } = input;
  if (config.cadence === "MANUAL") return [];
  const from = dateAtUtcNoon(input.from ?? new Date());
  const count = Math.min(24, Math.max(1, input.count ?? 12));
  let serviceDates: Date[];
  if (config.cadence === "MONTHLY" || config.cadence === "SEMIMONTHLY") {
    serviceDates = monthlyDates(from, config, count * 2);
  } else if (config.cadence === "ONE_TIME") {
    const oneTime = parseYmd(config.startDate);
    serviceDates = oneTime && oneTime >= from ? [oneTime] : [];
  } else {
    serviceDates = intervalDates(from, config, count * 2);
  }
  const start = parseYmd(config.startDate);
  const end = parseYmd(config.endDate);
  if (
    config.prorationMode === "DAILY" &&
    start &&
    start >= from &&
    ["MONTHLY", "SEMIMONTHLY"].includes(config.cadence) &&
    !serviceDates.some((date) => ymd(date) === ymd(start))
  ) {
    serviceDates.unshift(start);
  }
  const additional = config.recurringCharges.reduce((sum, row) => sum + row.amount, 0);
  return serviceDates
    .filter((date) => (!start || date >= start) && (!end || date <= end) && !isPaused(config, date))
    .slice(0, count)
    .map((serviceDate) => {
      // Lead days only control when the invoice row is created. Net terms and
      // "due on invoice date" stay anchored to the configured invoice/service day
      // (e.g. Every Saturday), not the earlier generate-ahead date.
      const invoiceDate = addDays(serviceDate, -config.invoiceLeadDays);
      const dueDate = addDays(serviceDate, config.dueDays);
      const isProratedStart = Boolean(
        config.prorationMode === "DAILY" &&
        start &&
        ymd(serviceDate) === ymd(start) &&
        !(
          serviceDate.getUTCDate() === config.invoiceDay ||
          (config.cadence === "SEMIMONTHLY" && serviceDate.getUTCDate() === config.secondInvoiceDay)
        ),
      );
      const daysInMonth = new Date(Date.UTC(serviceDate.getUTCFullYear(), serviceDate.getUTCMonth() + 1, 0, 12)).getUTCDate();
      const proratedBase = isProratedStart
        ? Math.max(0, input.baseAmount) * ((daysInMonth - serviceDate.getUTCDate() + 1) / daysInMonth)
        : Math.max(0, input.baseAmount);
      const subtotal = money(proratedBase + additional);
      const discount = money(
        config.discountType === "FLAT"
          ? Math.min(subtotal, config.discountValue)
          : config.discountType === "PERCENT"
            ? subtotal * Math.min(100, config.discountValue) / 100
            : 0,
      );
      return {
        key: `${config.cadence}:${ymd(serviceDate)}`,
        serviceDate,
        invoiceDate,
        dueDate,
        subtotal,
        discount,
        total: money(Math.max(0, subtotal - discount)),
        prorated: isProratedStart,
      };
    });
}

export function billingScheduleOccurrenceForDate(
  config: AdvancedBillingScheduleConfig,
  asOf: Date,
): BillingSchedulePreviewRow | null {
  const day = dateAtUtcNoon(asOf);
  const targetServiceDate = addDays(day, config.invoiceLeadDays);
  const preview = calculateBillingSchedulePreview({
    config,
    baseAmount: 0,
    from: targetServiceDate,
    count: 1,
  });
  const occurrence = preview[0];
  return occurrence && ymd(occurrence.serviceDate) === ymd(targetServiceDate) ? occurrence : null;
}

/**
 * Returns scheduled invoice occurrences that should already exist as of a
 * workspace-local calendar day. The bounded lookback recovers missed cron
 * executions and schedule edits without backfilling old financial history.
 */
export function billingScheduleOccurrencesReadyForDate(
  config: AdvancedBillingScheduleConfig,
  asOf: Date,
  lookbackDays = config.cadence === "DAILY" ? 7 : 31,
): BillingSchedulePreviewRow[] {
  if (!config.autoInvoice || config.cadence === "MANUAL") return [];
  const day = dateAtUtcNoon(asOf);
  const safeLookback = clampInt(lookbackDays, 0, 31, 31);
  const invoiceWindowStart = addDays(day, -safeLookback);
  const serviceWindowStart = addDays(invoiceWindowStart, config.invoiceLeadDays);
  return calculateBillingSchedulePreview({
    config,
    baseAmount: 0,
    from: serviceWindowStart,
    count: 24,
  }).filter((row) => row.invoiceDate >= invoiceWindowStart && row.invoiceDate <= day);
}
