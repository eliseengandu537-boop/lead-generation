import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { controlDb, db } from "@/lib/db";
import { gautengDayStart } from "./prospect-options";

// The call desk's Today and KPIs tabs: a daily tracker, a weekly table, the discovery calls to
// confirm, no-shows to rebook, the warm call queue and target health. All times are SAST.

const DAY = 86400000;
/** Outcomes where the caller reached a person. */
export const spokeOutcomes = ["CONNECTED", "CALLBACK", "QUALIFIED", "NOT_QUALIFIED", "DO_NOT_CALL"];
/** Lead sources that are cold research lists; every other source is a lead that came in. */
const coldSources = ["OVERTURE", "BRAVE_SEARCH", "CSV"];

export const kpiTargetsSchema = z
  .object({
    dialsPerDay: z.number().int().min(1).max(1000),
    spokeToPerDay: z.number().int().min(1).max(500),
    bookedPerWeek: z.number().int().min(1).max(500),
    heldPerWeek: z.number().int().min(1).max(500),
    billablePerWeek: z.number().int().min(1).max(500),
    showRatePercent: z.number().int().min(1).max(100),
    confirmedPercent: z.number().int().min(1).max(100),
  })
  .partial();
export type KpiTargets = Required<z.infer<typeof kpiTargetsSchema>>;
export const kpiDefaults: KpiTargets = {
  dialsPerDay: 100,
  spokeToPerDay: 25,
  bookedPerWeek: 10,
  heldPerWeek: 7,
  billablePerWeek: 5,
  showRatePercent: 70,
  confirmedPercent: 90,
};
export function kpiTargets(stored: unknown, dailyCallTarget?: number | null): KpiTargets {
  const parsed = kpiTargetsSchema.safeParse(stored ?? {});
  return {
    ...kpiDefaults,
    ...(dailyCallTarget ? { dialsPerDay: dailyCallTarget } : {}),
    ...(parsed.success ? parsed.data : {}),
  };
}

/** Monday 00:00 SAST of the week containing `at`. */
export function sastWeekStart(at = new Date()) {
  const day = gautengDayStart(at);
  const weekday = new Date(day.getTime() + 2 * 3600000).getUTCDay();
  return new Date(day.getTime() - ((weekday + 6) % 7) * DAY);
}

/** Working days (Mon–Fri, 08:00–17:00 SAST) already behind us this week, from 0 to 5. */
export function workdaysElapsed(now = new Date()) {
  const start = sastWeekStart(now).getTime();
  let worked = 0;
  for (let index = 0; index < 5; index++) {
    const open = start + index * DAY + 8 * 3600000;
    worked += Math.min(1, Math.max(0, (now.getTime() - open) / (9 * 3600000)));
  }
  return worked;
}

export function bookingScopeFor(user: { id: string; agencyAdmin: boolean }): Prisma.PlatformBookingWhereInput {
  return user.agencyAdmin
    ? {}
    : {
        OR: [
          { bookedById: user.id },
          { hostId: user.id },
          { lead: { OR: [{ ownerId: user.id }, { ownerId: null }] } },
        ],
      };
}

const leadFields = {
  id: true,
  company: true,
  name: true,
  phone: true,
  email: true,
  location: true,
  industry: true,
  notes: true,
  status: true,
  doNotCall: true,
  unsubscribedAt: true,
  salesQualification: true,
  salesQualificationNotes: true,
  sourceKind: true,
} satisfies Prisma.PlatformLeadSelect;

type CallRow = { status: string; outcome: string; createdAt: Date; endedAt: Date | null; updatedAt: Date };
type BookingRow = {
  status: string;
  createdAt: Date;
  startAt: Date;
  endAt: Date;
  confirmedAt: Date | null;
  billable: boolean | null;
};

function tally(calls: CallRow[], bookings: BookingRow[], from: Date, to: Date, now: Date) {
  const within = (at: Date | null) => !!at && at >= from && at < to;
  const outcomeAt = (call: CallRow) => call.endedAt ?? call.updatedAt;
  const meetings = bookings.filter(
    (row) => within(row.startAt) && !["CANCELED", "RESCHEDULED"].includes(row.status),
  );
  const held = meetings.filter((row) => row.status === "COMPLETED").length;
  const noShows = meetings.filter((row) => row.status === "NO_SHOW").length;
  const started = meetings.filter((row) => row.startAt <= now);
  return {
    dials: calls.filter((call) => call.status !== "CANCELED" && within(call.createdAt)).length,
    spokeTo: calls.filter((call) => spokeOutcomes.includes(call.outcome) && within(outcomeAt(call))).length,
    callbacks: calls.filter((call) => call.outcome === "CALLBACK" && within(outcomeAt(call))).length,
    booked: bookings.filter((row) => row.status !== "RESCHEDULED" && within(row.createdAt)).length,
    confirmed: bookings.filter((row) => within(row.confirmedAt)).length,
    meetings: meetings.length,
    held,
    noShows,
    billable: meetings.filter((row) => row.status === "COMPLETED" && row.billable === true).length,
    awaiting: meetings.filter((row) => row.status === "SCHEDULED" && row.endAt < now).length,
    showRate: held + noShows ? Math.round((held / (held + noShows)) * 100) : null,
    started: started.length,
    confirmedBefore: started.filter((row) => row.confirmedAt && row.confirmedAt <= row.startAt).length,
  };
}
type Tally = ReturnType<typeof tally>;

type KpiItem = {
  id: string;
  label: string;
  detail: string;
  unit: "count" | "percent";
  period: string;
  actual: number | null;
  target: number;
  expected: number;
  status: "ON_TRACK" | "AT_RISK" | "BEHIND" | "NO_DATA";
  history: (boolean | null)[];
};

function kpis(targets: KpiTargets, weeks: Tally[], now: Date) {
  const progress = workdaysElapsed(now);
  const [week, ...earlier] = weeks;
  const lastFour = weeks.slice(0, 4);
  const sum = (key: keyof Tally) => lastFour.reduce((total, row) => total + Number(row[key] || 0), 0);
  const weekly = (
    id: string,
    label: string,
    detail: string,
    key: "dials" | "spokeTo" | "booked" | "held" | "billable",
    target: number,
  ): Omit<KpiItem, "status"> => ({
    id,
    label,
    detail,
    unit: "count",
    period: "This week",
    actual: week[key],
    target,
    expected: (target * progress) / 5,
    history: earlier.slice(0, 4).map((row) => row[key] >= target),
  });
  const decided = sum("held") + sum("noShows");
  const items: Omit<KpiItem, "status">[] = [
    weekly("dials", "Dials", `${targets.dialsPerDay} a working day`, "dials", targets.dialsPerDay * 5),
    weekly("spokeTo", "Spoke to", `${targets.spokeToPerDay} conversations a working day`, "spokeTo", targets.spokeToPerDay * 5),
    weekly("booked", "Discovery calls booked", `${targets.bookedPerWeek} a week`, "booked", targets.bookedPerWeek),
    weekly("held", "Calls held", `${targets.heldPerWeek} a week`, "held", targets.heldPerWeek),
    weekly("billable", "Billable calls", `${targets.billablePerWeek} a week`, "billable", targets.billablePerWeek),
    {
      id: "showRate",
      label: "Show rate",
      detail: `${targets.showRatePercent}% of booked calls turn up`,
      unit: "percent",
      period: "Last 4 weeks",
      actual: decided ? Math.round((sum("held") / decided) * 100) : null,
      target: targets.showRatePercent,
      expected: targets.showRatePercent,
      history: earlier.slice(0, 4).map((row) => (row.showRate === null ? null : row.showRate >= targets.showRatePercent)),
    },
    {
      id: "confirmed",
      label: "Confirmed before the call",
      detail: `${targets.confirmedPercent}% of calls confirmed beforehand`,
      unit: "percent",
      period: "Last 4 weeks",
      actual: sum("started") ? Math.round((sum("confirmedBefore") / sum("started")) * 100) : null,
      target: targets.confirmedPercent,
      expected: targets.confirmedPercent,
      history: earlier
        .slice(0, 4)
        .map((row) => (row.started ? (row.confirmedBefore / row.started) * 100 >= targets.confirmedPercent : null)),
    },
  ];
  const rated = items.map((item): KpiItem => {
    if (item.actual === null) return { ...item, status: "NO_DATA" };
    const ratio = item.expected > 0 ? item.actual / item.expected : 1;
    return { ...item, status: ratio >= 1 ? "ON_TRACK" : ratio >= 0.75 ? "AT_RISK" : "BEHIND" };
  });
  const scored = rated.filter((item) => item.status !== "NO_DATA");
  const score = scored.length
    ? Math.round(
        (scored.reduce(
          (total, item) => total + Math.min(1, item.expected > 0 ? Number(item.actual) / item.expected : 1),
          0,
        ) /
          scored.length) *
          100,
      )
    : null;
  return {
    score,
    onTrack: rated.filter((item) => item.status === "ON_TRACK").length,
    rated: scored.length,
    progress: Math.round(progress * 100) / 100,
    items: rated,
  };
}

export async function deskSummary(
  workspaceId: string,
  user: { id: string; agencyAdmin: boolean },
  config: {
    dailyCallTarget?: number | null;
    kpiTargets?: unknown;
    calendlyUrl?: string | null;
    encryptedCalendlyToken?: string | null;
    calendlySyncedAt?: Date | null;
    calendlyError?: string | null;
  } | null,
) {
  const now = new Date();
  const today = gautengDayStart(now);
  const week = sastWeekStart(now);
  const since = new Date(week.getTime() - 7 * 7 * DAY);
  const visibleLead: Prisma.PlatformLeadWhereInput = user.agencyAdmin
    ? {}
    : { OR: [{ ownerId: user.id }, { ownerId: null }] };
  const scope = bookingScopeFor(user);
  const [calls, bookings, queueLeads, callbacksDue] = await Promise.all([
    db.platformCall.findMany({
      where: { ...(user.agencyAdmin ? {} : { callerId: user.id }), createdAt: { gte: since } },
      select: { status: true, outcome: true, createdAt: true, endedAt: true, updatedAt: true },
    }),
    db.platformBooking.findMany({
      where: {
        AND: [
          scope,
          { OR: [{ startAt: { gte: since } }, { createdAt: { gte: since } }, { confirmedAt: { gte: since } }] },
        ],
      },
      select: {
        id: true,
        version: true,
        status: true,
        source: true,
        title: true,
        startAt: true,
        endAt: true,
        createdAt: true,
        confirmedAt: true,
        confirmedById: true,
        billable: true,
        bookedById: true,
        notes: true,
        location: true,
        meetingUrl: true,
        leadId: true,
        lead: { select: leadFields },
      },
      orderBy: { startAt: "asc" },
    }),
    db.platformLead.findMany({
      where: {
        ...visibleLead,
        doNotCall: false,
        unsubscribedAt: null,
        status: { notIn: ["ARCHIVED", "UNSUBSCRIBED", "CONVERTED"] },
        bookings: { none: { status: { in: ["SCHEDULED", "COMPLETED", "NO_SHOW"] } } },
        OR: [
          { salesQualification: "QUALIFIED" },
          { repliedAt: { not: null } },
          { sourceKind: { notIn: coldSources }, calls: { none: {} } },
        ],
      },
      select: {
        ...leadFields,
        createdAt: true,
        repliedAt: true,
        salesQualifiedAt: true,
        calls: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "asc" },
      take: 300,
    }),
    db.platformLead.count({
      where: {
        ...visibleLead,
        salesQualification: "CALLBACK",
        callbackAt: { lte: now },
        doNotCall: false,
        unsubscribedAt: null,
        phone: { not: "" },
        status: { notIn: ["ARCHIVED", "UNSUBSCRIBED"] },
      },
    }),
  ]);

  // No-shows from the last 30 days stay on the rebook list until they are rebooked, or a
  // later call ends it. Older ones have gone cold and drop off.
  const noShowRows = bookings.filter(
    (row) => row.status === "NO_SHOW" && row.startAt.getTime() >= now.getTime() - 30 * DAY,
  );
  const noShowLeadIds = [...new Set(noShowRows.map((row) => row.leadId))];
  const [laterBookings, laterCalls] = noShowLeadIds.length
    ? await Promise.all([
        db.platformBooking.findMany({
          where: { leadId: { in: noShowLeadIds } },
          select: { leadId: true, createdAt: true, status: true },
        }),
        db.platformCall.findMany({
          where: { leadId: { in: noShowLeadIds }, outcome: { in: ["NOT_QUALIFIED", "DO_NOT_CALL"] } },
          select: { leadId: true, createdAt: true },
        }),
      ])
    : [[], []];
  const rebook = noShowRows
    .filter(
      (row) =>
        !row.lead.doNotCall &&
        !laterBookings.some(
          (other) => other.leadId === row.leadId && other.createdAt > row.startAt && other.status !== "NO_SHOW",
        ) &&
        !laterCalls.some((call) => call.leadId === row.leadId && call.createdAt > row.startAt),
    )
    .filter((row, index, list) => list.findIndex((other) => other.leadId === row.leadId) === index)
    .sort((a, b) => b.startAt.getTime() - a.startAt.getTime());

  const people = new Map(
    (
      await controlDb.user.findMany({
        where: {
          id: {
            in: [
              ...new Set(
                bookings.flatMap((row) => [row.bookedById, row.confirmedById]).filter((id): id is string => !!id),
              ),
            ],
          },
        },
        select: { id: true, name: true },
      })
    ).map((person) => [person.id, person.name]),
  );
  const booking = (row: (typeof bookings)[number]) => ({
    id: row.id,
    version: row.version,
    status: row.status,
    source: row.source,
    startAt: row.startAt,
    endAt: row.endAt,
    createdAt: row.createdAt,
    confirmedAt: row.confirmedAt,
    confirmedBy: row.confirmedById ? people.get(row.confirmedById) || "" : "",
    bookedBy: people.get(row.bookedById) || "",
    bookedById: row.bookedById,
    billable: row.billable,
    notes: row.notes,
    location: row.location,
    meetingUrl: row.meetingUrl,
    lead: row.lead,
  });

  const queue = queueLeads
    .map((lead) => {
      const lastCall = lead.calls[0]?.createdAt;
      const { calls: _calls, ...rest } = lead;
      void _calls;
      if (lead.salesQualification === "QUALIFIED")
        return { ...rest, reason: "INTERESTED", since: lead.salesQualifiedAt ?? lead.createdAt };
      if (lead.repliedAt && (!lastCall || lastCall < lead.repliedAt))
        return { ...rest, reason: "REPLIED", since: lead.repliedAt };
      if (!coldSources.includes(lead.sourceKind) && !lastCall)
        return { ...rest, reason: "NEW", since: lead.createdAt };
      return null;
    })
    .filter((row): row is NonNullable<typeof row> => !!row)
    .sort((a, b) => a.since.getTime() - b.since.getTime());

  const weekStarts = Array.from({ length: 8 }, (_, index) => new Date(week.getTime() - index * 7 * DAY));
  const weeks = weekStarts.map((from) => tally(calls, bookings, from, new Date(from.getTime() + 7 * DAY), now));
  const targets = kpiTargets(config?.kpiTargets, config?.dailyCallTarget);
  const live = bookings.filter((row) => row.status === "SCHEDULED");
  return {
    today: tally(calls, bookings, today, new Date(today.getTime() + DAY), now),
    targets,
    weekly: weeks.map((row, index) => ({ weekStart: weekStarts[index], ...row })),
    toConfirm: live
      .filter((row) => row.startAt >= now && row.startAt.getTime() <= now.getTime() + 21 * DAY)
      .slice(0, 40)
      .map(booking),
    needsOutcome: live
      .filter((row) => row.startAt < now && row.startAt.getTime() >= now.getTime() - 14 * DAY)
      .reverse()
      .slice(0, 20)
      .map(booking),
    rebook: rebook.slice(0, 30).map(booking),
    queue: queue.slice(0, 60),
    queueTotal: queue.length,
    callbacksDue,
    kpis: kpis(targets, weeks, now),
    calendly: {
      configured: Boolean(config?.calendlyUrl),
      connected: Boolean(config?.calendlyUrl && config?.encryptedCalendlyToken),
      syncedAt: config?.calendlySyncedAt ?? null,
      error: config?.calendlyError ?? null,
    },
  };
}
