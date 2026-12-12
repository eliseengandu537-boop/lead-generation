import assert from "node:assert/strict";
import test from "node:test";
import { hoursLeftLabel, inBusinessHours, nextBusinessMoment, planShowUp, type PlannedEmail } from "../src/platform/calling/show-up/schedule";
import { missingFor, showUpSettings, type ShowUpBooking } from "../src/platform/calling/show-up/content";
import { renderShowUp } from "../src/platform/calling/show-up/render";
import { readTrackingToken, trackingToken } from "../src/platform/calling/show-up/tracking";

const sast = (value: string) => new Date(`${value}+02:00`);
/** "E4 09:00" style summary of a plan, in South African time. */
const summary = (plan: PlannedEmail[]) =>
  plan.map((item) =>
    "dueAt" in item
      ? `${item.step} ${item.dueAt.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`
      : `${item.step} skipped`,
  );

test("an afternoon call booked days ahead gets all five emails at the plan's times", () => {
  // Booked Monday 14 Dec 2026 10:00 for Thursday 17 Dec 15:00.
  const plan = planShowUp(sast("2026-12-17T15:00:00"), sast("2026-12-14T10:00:00"), sast("2026-12-14T10:00:00"));
  assert.deepEqual(summary(plan), ["E1 Mon 10:00", "E2 Wed 12:50", "E3 Wed 15:30", "E4 Thu 09:00", "E5 Thu 12:00"]);
});

test("a morning call drops E4, because E5 carries the join link", () => {
  const plan = planShowUp(sast("2026-12-17T10:00:00"), sast("2026-12-14T10:00:00"), sast("2026-12-14T10:00:00"));
  assert.deepEqual(summary(plan), ["E1 Mon 10:00", "E2 Wed 12:50", "E3 Wed 15:30", "E4 skipped", "E5 Thu 07:30"]);
  const e4 = plan.find((item) => item.step === "E4");
  assert.ok(e4 && "skipped" in e4 && /morning call/.test(e4.skipped));
});

test("a late booking skips the emails whose time has passed and keeps an hour between the rest", () => {
  // Booked Wednesday 16:00 for Thursday 15:00: E2's time has gone, E3 would land with E1.
  const plan = planShowUp(sast("2026-12-17T15:00:00"), sast("2026-12-16T16:00:00"), sast("2026-12-16T16:00:00"));
  assert.deepEqual(summary(plan), ["E1 Wed 16:00", "E2 skipped", "E3 skipped", "E4 Thu 09:00", "E5 Thu 12:00"]);
});

test("a booking made after hours sends E1 at 07:30 the next morning", () => {
  const plan = planShowUp(sast("2026-12-17T15:00:00"), sast("2026-12-16T21:00:00"), sast("2026-12-16T21:00:00"));
  assert.deepEqual(summary(plan), ["E1 Thu 07:30", "E2 skipped", "E3 skipped", "E4 Thu 09:00", "E5 Thu 12:00"]);
});

test("a call booked minutes before it starts gets nothing", () => {
  const plan = planShowUp(sast("2026-12-17T15:00:00"), sast("2026-12-17T14:50:00"), sast("2026-12-17T14:50:00"));
  assert.ok(plan.every((item) => "skipped" in item));
});

test("no planned email is ever due outside 07:30 to 18:00 or within an hour of the last", () => {
  for (let bookedHalf = 0; bookedHalf < 48 * 2; bookedHalf += 1)
  for (let hour = 0; hour < 24 * 4; hour += 1) {
    const booked = new Date(sast("2026-12-14T00:10:00").getTime() + bookedHalf * 30 * 60_000);
    const start = new Date(booked.getTime() + (1 + hour) * 3_600_000 + 20 * 60_000);
    const due = planShowUp(start, booked, booked).flatMap((item) => ("dueAt" in item ? [item] : []));
    for (const item of due) {
      assert.ok(inBusinessHours(item.dueAt), `${item.step} at ${item.dueAt.toISOString()} for a call at ${start.toISOString()}`);
      assert.ok(item.dueAt.getTime() <= start.getTime() - 15 * 60_000);
      assert.ok(item.latestAt.getTime() >= item.dueAt.getTime());
    }
    for (let index = 1; index < due.length; index += 1)
      assert.ok(due[index].dueAt.getTime() - due[index - 1].dueAt.getTime() >= 3_600_000);
  }
});

test("business hours and the hours-left label", () => {
  assert.equal(nextBusinessMoment(sast("2026-12-16T06:10:00")).toISOString(), sast("2026-12-16T07:30:00").toISOString());
  assert.equal(nextBusinessMoment(sast("2026-12-16T18:00:00")).toISOString(), sast("2026-12-17T07:30:00").toISOString());
  const start = sast("2026-12-17T15:00:00");
  assert.equal(hoursLeftLabel(start, sast("2026-12-17T12:00:00")), "3 hours");
  assert.equal(hoursLeftLabel(start, sast("2026-12-17T12:20:00")), "2½ hours");
  assert.equal(hoursLeftLabel(start, sast("2026-12-17T14:00:00")), "1 hour");
  assert.equal(hoursLeftLabel(start, sast("2026-12-17T14:40:00")), "30 minutes");
});

test("tracking tokens round-trip and refuse tampering", () => {
  process.env.ENCRYPTION_KEY ||= "test-key-for-show-up-tracking-0001";
  const token = trackingToken("cmabc123def456ghi", 3);
  assert.deepEqual(readTrackingToken(token), { sendId: "cmabc123def456ghi", part: 3 });
  assert.deepEqual(readTrackingToken(trackingToken("cmabc123def456ghi", "o")), { sendId: "cmabc123def456ghi", part: "o" });
  assert.equal(readTrackingToken(token.replace(".3.", ".4.")), null);
  assert.equal(readTrackingToken(token.replace("cmabc", "cmabd")), null);
  assert.equal(readTrackingToken("../../etc"), null);
});

const settings = showUpSettings({
  senderEmail: "tristan@monettic.com",
  videos: { A: { url: "https://www.loom.com/share/a1" }, B: {}, C: {} },
  demo: { url: "https://www.loom.com/share/demo" },
});
const lead = { name: "thandi Mokoena", company: "Mokoena Builders", email: "thandi@example.co.za" };
const complete: ShowUpBooking = {
  startAt: sast("2026-12-17T15:00:00"),
  endAt: sast("2026-12-17T15:25:00"),
  meetingUrl: "https://meet.google.com/abc-defg-hij",
  rescheduleUrl: "https://calendly.com/reschedulings/abc",
  source: "CALENDLY",
  showUp: {
    industry: "CONSTRUCTION",
    assetType: "WEBSITE",
    assetUrl: "https://preview.monettic.com/mokoena",
    hiddenGap: "When we searched “builders in Midrand” on Google, Mokoena Builders wasn't on the first page.",
    findingBig: "0 of 5",
    findingSentence: "Mokoena Builders was named in 0 of 5 AI answers for builders in Midrand.",
    findingSubject: "Missing from ChatGPT answers",
  },
};
const steps = ["E1", "E2", "E3", "E4", "E5"] as const;

test("a fully written call needs nothing more and renders with no gaps or brackets", () => {
  for (const step of steps) {
    assert.deepEqual(missingFor(step, lead, complete, settings, "", "A"), [], step);
    const email = renderShowUp({
      step,
      lead,
      booking: complete,
      settings,
      rescheduleFallback: "",
      videoVersion: "A",
      origin: "https://crm.monettic.com",
      sendAt: sast("2026-12-17T12:00:00"),
    });
    const visible = `${email.subject} ${email.preview} ${email.text}`;
    assert.ok(!/\[[^\]]*\]/.test(visible), `${step} has a bracket: ${visible.match(/\[[^\]]*\]/)?.[0]}`);
    assert.ok(!/undefined|null|NaN/.test(visible), `${step} printed a missing value`);
    assert.ok(!/manex|rebotech/i.test(email.html), `${step} names a client it must not`);
    assert.ok(email.html.includes("https://meet.google.com/abc-defg-hij"), `${step} has no join link`);
  }
});

test("subjects follow the plan", () => {
  const subject = (step: (typeof steps)[number], sendAt: Date) =>
    renderShowUp({ step, lead, booking: complete, settings, rescheduleFallback: "", videoVersion: "A", origin: "https://crm.monettic.com", sendAt }).subject;
  assert.match(subject("E1", sast("2026-12-14T10:00:00")), /^Booked: Thu.* 15:00\. We built something for Mokoena Builders$/);
  assert.equal(subject("E2", sast("2026-12-16T12:50:00")), "A few ideas for Mokoena Builders before tomorrow");
  assert.equal(subject("E3", sast("2026-12-16T15:30:00")), "Who you're speaking to tomorrow");
  assert.match(subject("E4", sast("2026-12-17T09:00:00")), /^Today at 15:00: what we put on the line for Mokoena Builders$/);
  assert.equal(subject("E5", sast("2026-12-17T12:00:00")), "In 3 hours: Missing from ChatGPT answers");
});

test("an email waits while a detail is missing or a bracket is left in", () => {
  const bare: ShowUpBooking = { ...complete, meetingUrl: "", showUp: { findingSentence: "Ranked #[N] on Google" } };
  const e1 = missingFor("E1", lead, bare, settings, "https://calendly.com/monettic/discovery");
  assert.ok(e1.includes("the Google Meet link"));
  assert.ok(e1.some((item) => item.includes("industry")));
  assert.ok(e1.some((item) => item.includes("bracket")));
  const noVideo = showUpSettings({ senderEmail: "tristan@monettic.com" });
  assert.ok(missingFor("E2", lead, complete, noVideo, "").some((item) => item.includes("videos")));
  assert.ok(missingFor("E3", { ...lead, email: null }, complete, settings, "").includes("the lead's email address"));
});
