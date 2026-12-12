// When each show-up email (E1 to E5) goes out for one booked call. Pure: no database.
//
// The rules come from the show-up plan (Cristiano, week of 7 Dec 2026):
// - E1 within 5 minutes of booking, E2 at 12:50 and E3 at 15:30 the day before,
//   E4 on the morning of the call (6 hours before), E5 3 hours before.
// - Business hours only: nothing is sent before 07:30 or after 18:00 (SAST).
// Choices made here where the plan leaves it open (Tristan and Cristiano can change them):
// - An email whose time has already passed when the call is booked is skipped, except E1.
// - Two emails never land within an hour of each other. On a morning call E4 gives way to E5,
//   because E5 carries the join link.
// - Nothing goes in the last 15 minutes before the call.
// - On an evening call, E4 and E5 go by 17:30 at the latest, so they still land in business hours.

export const showUpSteps = ["E1", "E2", "E3", "E4", "E5"] as const;
export type ShowUpStep = (typeof showUpSteps)[number];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** South Africa has no daylight saving: SAST is always UTC+2. */
const SAST = 2 * HOUR;
export const businessOpens = 7 * 60 + 30;
export const businessCloses = 18 * 60;
const spacing = HOUR;
const lastCall = 15 * MINUTE;

/** Midnight SAST of the day `date` falls on, as a UTC instant. */
export function sastMidnight(date: Date) {
  const local = date.getTime() + SAST;
  return new Date(local - (((local % DAY) + DAY) % DAY) - SAST);
}
/** Minutes since midnight SAST. */
export function sastMinutes(date: Date) {
  const local = date.getTime() + SAST;
  return Math.floor((((local % DAY) + DAY) % DAY) / MINUTE);
}
const at = (midnight: Date, minutes: number) => new Date(midnight.getTime() + minutes * MINUTE);

export function inBusinessHours(date: Date) {
  const minutes = sastMinutes(date);
  return minutes >= businessOpens && minutes < businessCloses;
}
/** The same moment if it is in business hours, otherwise the next 07:30 SAST. */
export function nextBusinessMoment(date: Date) {
  const minutes = sastMinutes(date);
  const midnight = sastMidnight(date);
  if (minutes < businessOpens) return at(midnight, businessOpens);
  if (minutes >= businessCloses) return at(new Date(midnight.getTime() + DAY), businessOpens);
  return date;
}

export type PlannedEmail =
  | { step: ShowUpStep; dueAt: Date; latestAt: Date }
  | { step: ShowUpStep; skipped: string };

/**
 * The plan for one call. `bookedAt` is when the call was booked; `now` is when the plan is made
 * (a call booked before the emails were switched on is planned from now).
 */
export function planShowUp(startAt: Date, bookedAt: Date, now: Date): PlannedEmail[] {
  const start = startAt.getTime();
  const callDay = sastMidnight(startAt);
  const dayBefore = new Date(callDay.getTime() - DAY);
  const morning = at(callDay, businessOpens).getTime();
  const evening = at(callDay, businessCloses - 30).getTime();
  const raw: Record<ShowUpStep, number> = {
    E1: nextBusinessMoment(new Date(Math.max(bookedAt.getTime(), now.getTime()))).getTime(),
    E2: at(dayBefore, 12 * 60 + 50).getTime(),
    E3: at(dayBefore, 15 * 60 + 30).getTime(),
    E4: Math.min(Math.max(start - 6 * HOUR, morning), evening),
    E5: Math.min(Math.max(start - 3 * HOUR, morning), evening),
  };
  // How late each email may still go out if its details arrive late.
  const latest = (step: ShowUpStep) =>
    step === "E1" ? start - 30 * MINUTE : Math.min(raw[step] + 2 * HOUR, start - lastCall);
  const viable = (step: ShowUpStep): string | null => {
    if (raw[step] > start - lastCall) return "too close to the call";
    if (step !== "E1" && latest(step) < now.getTime()) return "the call was booked after this email's time";
    if (step === "E1" && latest(step) < now.getTime()) return "the call starts too soon";
    return null;
  };
  const plan: PlannedEmail[] = [];
  let previous: { step: ShowUpStep; due: number } | null = null;
  for (const step of showUpSteps) {
    const problem = viable(step);
    if (problem) {
      plan.push({ step, skipped: problem });
      continue;
    }
    const due = Math.max(raw[step], step === "E1" ? raw.E1 : now.getTime());
    if (!inBusinessHours(new Date(due))) {
      plan.push({ step, skipped: "its time falls outside business hours" });
      continue;
    }
    if (previous && due - previous.due < spacing) {
      plan.push({ step, skipped: `less than an hour after ${previous.step}` });
      continue;
    }
    if (step === "E4" && !viable("E5")) {
      const e5 = Math.max(raw.E5, now.getTime());
      if (e5 - due < spacing) {
        plan.push({ step, skipped: "morning call: E5 carries the join link" });
        continue;
      }
    }
    plan.push({ step, dueAt: new Date(due), latestAt: new Date(Math.max(latest(step), due)) });
    previous = { step, due };
  }
  return plan;
}

/** Hours left before the call, for "In 3 hours", to the nearest half hour. */
export function hoursLeftLabel(startAt: Date, now: Date) {
  const halves = Math.max(1, Math.round((startAt.getTime() - now.getTime()) / (30 * MINUTE)));
  const whole = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  if (!whole) return "30 minutes";
  const number = half ? `${whole}½` : `${whole}`;
  return `${number} ${whole === 1 && !half ? "hour" : "hours"}`;
}
