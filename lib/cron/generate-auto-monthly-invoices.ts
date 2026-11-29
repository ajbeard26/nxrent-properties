import {
  isWeeklyInvoiceDayForTenant,
  normalizeInvoiceDueDays,
  resolveTenantInvoiceDueDate,
  resolveWeeklyInvoiceAmount,
  weeklyUsesWorkDayPricing,
} from "@/lib/billing-weekly-charge";
import { prisma } from "@/lib/prisma";
import { normalizeChargeDays } from "@/lib/lease-templates";
import { sendInvoiceCreatedEmail } from "@/lib/email";
import {
  computeScheduleRangeBreakdown,
  dateKeyUtcFromDate,
  DEFAULT_WORKDAY_MASK_MON_FRI,
  getISOWeekYearAndNumber,
  resolveSchedulePeriod,
} from "@/lib/schedule-billing";
import { createInAppNotificationAndPush } from "@/lib/notify-user-mobile";
import { tenantPaymentNotificationHref } from "@/lib/notification-hrefs";
import { applyAutoInvoiceAccountCreditIfEnabled } from "@/lib/apply-auto-invoice-account-credit";
import { applyInvoiceTax, invoiceTaxCreateFields } from "@/lib/invoice-tax";
import {
  billingScheduleOccurrencesReadyForDate,
  calculateBillingSchedulePreview,
  parseAdvancedBillingSchedule,
} from "@/lib/advanced-billing-schedule";
import { zonedParts } from "@/lib/zoned-time";

type GenerateAutoMonthlyInvoicesResult = {
  ok: true;
  created: number;
  skipped: number;
  evaluated: number;
  recovered: number;
};

type GenerateAutoMonthlyInvoicesOptions = {
  /** Restrict a manual eligibility run to one owner workspace. Scheduled cron runs omit this. */
  ownerId?: string;
  /** Optional team-member location boundary inside the owner workspace. */
  locationIds?: string[];
};

function utcDayParts(d: Date) {
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function billingPeriodKeyAuto(y: number, m: number) {
  return `AUTO-${y}-${String(m).padStart(2, "0")}`;
}

/** True if today's calendar day matches tenant charge days (default: 1st when unset). */
function isChargeDayForTenant(billingMonthlyChargeDays: string | null, dayOfMonth: number): boolean {
  const parsed = normalizeChargeDays(billingMonthlyChargeDays || "");
  const days = parsed.length ? parsed : [1];
  return days.includes(dayOfMonth);
}

/**
 * Creates PENDING rent invoices for tenants with autoMonthlyInvoiceEnabled.
 * Supports:
 * - flat monthly billing on charge day
 * - scheduled daily billing each day
 * - scheduled weekly billing on the tenant's chosen weekday (invoice for the ISO week)
 * - scheduled monthly billing on charge day
 */
export async function generateAutoMonthlyInvoices(
  asOf: Date = new Date(),
  options: GenerateAutoMonthlyInvoicesOptions = {},
): Promise<GenerateAutoMonthlyInvoicesResult> {
  const { y, m, day } = utcDayParts(asOf);
  const flatMonthlyPeriodKey = billingPeriodKeyAuto(y, m);
  const isoWeekMeta = getISOWeekYearAndNumber(asOf);

  const tenants = await prisma.tenant.findMany({
    where: {
      autoMonthlyInvoiceEnabled: true,
      // PAST_DUE renters still owe prior invoices but must receive new billing periods.
      status: { not: "INACTIVE" },
      monthlyRent: { gt: 0 },
      ...(options.ownerId
        ? {
            location: {
              ownerId: options.ownerId,
              ...(options.locationIds ? { id: { in: options.locationIds } } : {}),
            },
          }
        : {}),
      OR: [
        { location: { owner: { workspaceStanding: "ACTIVE", closureRequestedAt: null } } },
        { suite: { location: { owner: { workspaceStanding: "ACTIVE", closureRequestedAt: null } } } },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      userId: true,
      monthlyRent: true,
      autoMonthlyInvoiceEnabled: true,
      defaultInvoiceDueDays: true,
      billingMonthlyChargeDays: true,
      billingWeeklyInvoiceWeekday: true,
      billingCadence: true,
      billingScheduleConfig: true,
      scheduleBillingEnabled: true,
      scheduleWorkMode: true,
      scheduleWorkdayMask: true,
      scheduleDayRate: true,
      scheduleRentIsPerDay: true,
      followAutoLateFeePolicy: true,
      autoInvoiceApplyAccountCredit: true,
      accountCreditBalance: true,
      scheduleCredits: {
        select: {
          creditDate: true,
          note: true,
        },
      },
      pickedWorkDates: {
        select: {
          workDate: true,
        },
      },
      location: {
        select: {
          owner: {
            select: {
              id: true,
              salonName: true,
              name: true,
              invoiceTaxRate: true,
              invoiceTaxLabel: true,
              timeZone: true,
            },
          },
        },
      },
      suite: {
        select: {
          location: {
            select: {
              owner: {
                select: {
                  id: true,
                  salonName: true,
                  name: true,
                  invoiceTaxRate: true,
                  invoiceTaxLabel: true,
                  timeZone: true,
                },
              },
            },
          },
        },
      },
    },
  });

  let created = 0;
  let skipped = 0;
  let recovered = 0;

  for (const t of tenants) {
    const scheduleOwner = t.suite?.location?.owner ?? t.location?.owner ?? null;
    const localDay = zonedParts(asOf, scheduleOwner?.timeZone);
    const tenantCalendarAsOf = new Date(Date.UTC(localDay.year, localDay.month - 1, localDay.day, 12));
    let invoiceAmount = 0;
    let invoicePeriodKey = flatMonthlyPeriodKey;
    let invoiceNote = `Auto rent invoice - ${m}/${y}`;
    let configuredDueDate: Date | null = null;
    let recoveredOccurrence = false;

    if (t.billingScheduleConfig) {
      const advanced = parseAdvancedBillingSchedule(t.billingScheduleConfig, {
        cadence: String(t.billingCadence),
        chargeDays: normalizeChargeDays(t.billingMonthlyChargeDays || ""),
        weekday: t.billingWeeklyInvoiceWeekday,
        dueDays: t.defaultInvoiceDueDays,
        autoInvoice: t.autoMonthlyInvoiceEnabled,
      });
      if (!advanced.autoInvoice || advanced.cadence === "MANUAL") {
        skipped += 1;
        continue;
      }
      const readyOccurrences = billingScheduleOccurrencesReadyForDate(advanced, tenantCalendarAsOf);
      const readyKeys = readyOccurrences.map((row) => `ADV-${row.key}`);
      const existing = readyKeys.length
        ? await prisma.invoice.findMany({
            where: { tenantId: t.id, billingPeriodKey: { in: readyKeys } },
            select: { billingPeriodKey: true },
          })
        : [];
      const existingKeys = new Set(existing.map((row) => row.billingPeriodKey).filter(Boolean));
      const occurrence = readyOccurrences.find((row) => !existingKeys.has(`ADV-${row.key}`));
      if (!occurrence) {
        skipped += 1;
        continue;
      }
      recoveredOccurrence = occurrence.invoiceDate < tenantCalendarAsOf;
      const priced = calculateBillingSchedulePreview({
        config: advanced,
        baseAmount: t.monthlyRent,
        from: occurrence.serviceDate,
        count: 1,
      })[0];
      if (!priced || priced.total <= 0) {
        skipped += 1;
        continue;
      }
      invoiceAmount = priced.total;
      invoicePeriodKey = `ADV-${priced.key}`;
      configuredDueDate = priced.dueDate;
      invoiceNote = [
        `Auto rent invoice - ${advanced.cadence.replaceAll("_", " ").toLowerCase()}`,
        `Service date: ${priced.serviceDate.toISOString().slice(0, 10)}`,
        advanced.recurringCharges.length
          ? `Includes ${advanced.recurringCharges.map((charge) => charge.label).join(", ")}`
          : null,
        priced.discount > 0 ? `Discount: $${priced.discount.toFixed(2)}` : null,
      ].filter(Boolean).join("\n");
    } else if (!t.scheduleBillingEnabled) {
      if (!["MONTHLY", "AUTO"].includes(t.billingCadence)) {
        skipped += 1;
        continue;
      }
      if (!isChargeDayForTenant(t.billingMonthlyChargeDays, day)) {
        skipped += 1;
        continue;
      }
      invoiceAmount = Math.round(t.monthlyRent * 100) / 100;
    } else {
      const cadence = String(t.billingCadence).toUpperCase();
      if (cadence === "CUSTOM" || cadence === "AUTO") {
        skipped += 1;
        continue;
      }
      if (cadence === "WEEKLY" && !isWeeklyInvoiceDayForTenant(t.billingWeeklyInvoiceWeekday, asOf)) {
        skipped += 1;
        continue;
      }
      if (cadence === "MONTHLY" && !isChargeDayForTenant(t.billingMonthlyChargeDays, day)) {
        skipped += 1;
        continue;
      }

      const resolved = resolveSchedulePeriod({
        view: cadence === "DAILY" ? "day" : cadence === "WEEKLY" ? "week" : "month",
        year: y,
        month: m,
        day,
        isoWeek: isoWeekMeta.isoWeek,
        isoYear: isoWeekMeta.isoYear,
      });
      if ("error" in resolved) {
        skipped += 1;
        continue;
      }

      const creditDates = new Map<string, { note: string | null }>();
      for (const credit of t.scheduleCredits) {
        creditDates.set(dateKeyUtcFromDate(credit.creditDate), { note: credit.note });
      }

      const pickedDateKeys = new Set(t.pickedWorkDates.map((picked) => dateKeyUtcFromDate(picked.workDate)));
      const breakdown = computeScheduleRangeBreakdown({
        from: resolved.from,
        to: resolved.to,
        workMode: t.scheduleWorkMode === "PICKED" ? "PICKED" : "PATTERN",
        workdayMask: t.scheduleWorkdayMask || DEFAULT_WORKDAY_MASK_MON_FRI,
        pickedDateKeys,
        monthlyRent: t.monthlyRent,
        scheduleDayRate: t.scheduleDayRate,
        scheduleRentIsPerDay: t.scheduleRentIsPerDay,
        creditDates,
        rateYear: resolved.from.getFullYear(),
        rateMonth: resolved.from.getMonth() + 1,
      });

      const workDayPricing = weeklyUsesWorkDayPricing({
        scheduleDayRate: t.scheduleDayRate,
        scheduleRentIsPerDay: t.scheduleRentIsPerDay,
      });

      if (cadence === "WEEKLY") {
        invoiceAmount = resolveWeeklyInvoiceAmount({
          monthlyRent: t.monthlyRent,
          scheduleDayRate: t.scheduleDayRate,
          scheduleRentIsPerDay: t.scheduleRentIsPerDay,
          breakdownTenantOwes: breakdown.tenantOwes,
        });
        if (invoiceAmount <= 0) {
          skipped += 1;
          continue;
        }
        if (workDayPricing && breakdown.tenantOwes <= 0) {
          skipped += 1;
          continue;
        }
      } else {
        if (breakdown.tenantOwes <= 0) {
          skipped += 1;
          continue;
        }
        invoiceAmount = Math.round(breakdown.tenantOwes * 100) / 100;
      }

      invoicePeriodKey = resolved.periodKey;
      invoiceNote =
        cadence === "WEEKLY" && !workDayPricing
          ? [`Auto scheduled invoice - ${resolved.label}`, `Weekly rent: $${invoiceAmount.toFixed(2)}`].join("\n")
          : [
              `Auto scheduled invoice - ${resolved.label}`,
              `${breakdown.billableDays} billable booth day(s) x $${breakdown.dayRate.toFixed(2)}`,
              `${breakdown.scheduledDays} scheduled day(s), ${breakdown.creditedDays} credit day(s)`,
            ].join("\n");
    }

    const dd = normalizeInvoiceDueDays(t.defaultInvoiceDueDays);
    const cadenceForDue = t.scheduleBillingEnabled
      ? String(t.billingCadence).toUpperCase()
      : "MONTHLY";
    const dueFromIssue = resolveTenantInvoiceDueDate({
      scheduleBillingEnabled: t.scheduleBillingEnabled,
      billingCadence: cadenceForDue,
      billingWeeklyInvoiceWeekday: t.billingWeeklyInvoiceWeekday,
      defaultInvoiceDueDays: dd,
      asOf,
    });
    const configuredDue = configuredDueDate ?? dueFromIssue;
    const issuedDay = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate()).getTime();
    const configuredDay = new Date(
      configuredDue.getFullYear(),
      configuredDue.getMonth(),
      configuredDue.getDate(),
    ).getTime();
    const due = configuredDay < issuedDay ? dueFromIssue : configuredDue;

    const ownerForTax = scheduleOwner;
    const taxFields = invoiceTaxCreateFields(applyInvoiceTax(invoiceAmount, ownerForTax ?? {}));
    // Lock the tenant+period so two runners cannot insert two open invoices.
    const invoice = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`autoinv:${t.id}:${invoicePeriodKey}`}))`;
      const dup = await tx.invoice.findFirst({
        where: {
          tenantId: t.id,
          billingPeriodKey: invoicePeriodKey,
        },
        select: { id: true },
      });
      if (dup) return null;
      return tx.invoice.create({
        data: {
          tenantId: t.id,
          status: "PENDING",
          dueDate: due,
          billingPeriodKey: invoicePeriodKey,
          note: invoiceNote,
          followAutoLateFeePolicy: t.followAutoLateFeePolicy,
          ...taxFields,
        },
      });
    });
    if (!invoice) {
      skipped += 1;
      continue;
    }
    created += 1;
    if (recoveredOccurrence) recovered += 1;

    const ownerId = ownerForTax?.id ?? null;
    await applyAutoInvoiceAccountCreditIfEnabled(prisma, {
      tenantId: t.id,
      invoiceId: invoice.id,
      billingPeriodKey: invoicePeriodKey,
      autoInvoiceApplyAccountCredit: t.autoInvoiceApplyAccountCredit,
      accountCreditBalance: t.accountCreditBalance ?? 0,
      ownerIdHint: ownerId,
    });

    void (async () => {
      try {
        const owner = t.suite?.location?.owner ?? t.location?.owner ?? null;
        const salonName = owner?.salonName?.trim() || owner?.name?.trim() || "Your workspace";
        const ownerName = owner?.name?.trim() || salonName;
        const invoiceOwnerId = owner?.id ?? null;
        if (t.email) {
          await sendInvoiceCreatedEmail({
            to: t.email,
            tenantName: t.name,
            ownerName,
            salonName,
            amount: invoice.amount,
            dueDate: invoice.dueDate ? invoice.dueDate.toISOString() : null,
            note: invoice.note,
            invoiceId: invoice.id,
            ownerId: invoiceOwnerId,
          });
        }
        if (t.userId) {
          await createInAppNotificationAndPush(t.userId, {
            title: `New invoice - $${invoice.amount.toFixed(2)}`,
            body: `A new invoice has been created${salonName ? ` by ${salonName}` : ""}. Due ${invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString() : "on request"}.`,
            href: tenantPaymentNotificationHref(invoice.id, { openPay: true }),
            invoiceId: invoice.id,
            kind: "tenant_new_invoice",
            eventType: "invoice.created",
          });
        }
      } catch {
        // non-fatal
      }
    })();
  }

  return { ok: true, created, skipped, evaluated: tenants.length, recovered };
}
