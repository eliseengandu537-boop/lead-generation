// The show-up sender. Runs in the worker on the automation computer:
// 1. plans E1 to E5 for every upcoming call booked on the desk (any source: desk, Calendly),
// 2. cancels what is left when a call is cancelled, moved or already decided,
// 3. sends what is due, in business hours, only once every detail is filled in.
import nodemailer from "nodemailer";
import { z } from "zod";
import { controlDb } from "@/lib/db";
import { decrypt } from "@/lib/security";
import { HttpError } from "@/lib/auth";
import { checkAppPassword } from "@/platform/mail/app-password";
import { syncCalendly } from "../calendly-sync";
import { inBusinessHours, planShowUp, type ShowUpStep } from "./schedule";
import {
  missingFor,
  showUpDetails,
  showUpSettings,
  type ShowUpSettings,
  type VideoVersion,
} from "./content";
import { renderShowUp, type LinkKind } from "./render";
import { trackingToken } from "./tracking";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const senderSchema = z.object({
  email: z.email(),
  appPassword: z.string().min(16).max(32),
});
export type ShowUpSender = z.infer<typeof senderSchema>;

export function showUpSender(
  encrypted: string | null | undefined,
): ShowUpSender | null {
  if (!encrypted) return null;
  try {
    const parsed = senderSchema.safeParse(JSON.parse(decrypt(encrypted)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Public origin for links and images in the emails. */
export function showUpOrigin() {
  try {
    return new URL(process.env.NEXTAUTH_URL || "").origin;
  } catch {
    return "https://crm.monettic.com";
  }
}

// ---------- sending ----------
async function smtpSend(
  sender: ShowUpSender,
  fromName: string,
  message: {
    to: string;
    subject: string;
    html: string;
    text: string;
    messageId: string;
  },
) {
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: sender.email, pass: sender.appPassword },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 60000,
  });
  try {
    const info = await transport.sendMail({
      from: { name: fromName, address: sender.email },
      to: message.to,
      replyTo: sender.email,
      subject: message.subject,
      text: message.text,
      html: message.html,
      messageId: message.messageId,
    });
    if (!info.accepted?.length || info.rejected?.length)
      throw new Error("Gmail did not accept the recipient");
  } finally {
    transport.close();
  }
}
const authProblem = (error: unknown) =>
  /\b(535|534)\b|invalid login|username and password not accepted|application-specific password/i.test(
    String((error as Error)?.message || error),
  );

/**
 * Checks an App Password by logging in to Gmail (sends nothing, reads nothing). The web host may
 * block mail-sending ports, so when SMTP cannot be reached it signs in and out over IMAP instead.
 */
export async function verifyShowUpSender(sender: ShowUpSender) {
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: sender.email, pass: sender.appPassword },
    connectionTimeout: 7000,
    greetingTimeout: 7000,
    socketTimeout: 15000,
  });
  try {
    await transport.verify();
    return { ok: true as const };
  } catch (error) {
    const refused = {
      ok: false as const,
      refused: true,
      reason: "Gmail refused the address and App Password",
    };
    if (authProblem(error)) return refused;
    try {
      if ((await checkAppPassword(sender)).ok) return { ok: true as const };
    } catch (problem) {
      if (problem instanceof HttpError && problem.status === 400)
        return refused;
    }
    return {
      ok: false as const,
      refused: false,
      reason: "Gmail could not be reached from here",
    };
  } finally {
    transport.close();
  }
}

/** The E2 version this lead gets: the configured video sent least so far. */
async function pickVideoVersion(
  workspaceId: string,
  settings: ShowUpSettings,
): Promise<VideoVersion | null> {
  const ready = (["A", "B", "C"] as const).filter(
    (version) => settings.videos[version].url,
  );
  if (!ready.length) return null;
  const counts = await controlDb.platformShowUpSend.groupBy({
    by: ["videoVersion"],
    where: { workspaceId, kind: "LEAD", step: "E2", status: "SENT" },
    _count: { _all: true },
  });
  const used = (version: string) =>
    counts.find((row) => row.videoVersion === version)?._count._all ?? 0;
  return [...ready].sort((a, b) => used(a) - used(b))[0];
}

type Config = {
  businessId: string;
  showUp: unknown;
  encryptedShowUpSender: string | null;
  calendlyUrl: string;
  encryptedCalendlyToken: string | null;
};
const configSelect = {
  businessId: true,
  showUp: true,
  encryptedShowUpSender: true,
  calendlyUrl: true,
  encryptedCalendlyToken: true,
} as const;

/** Plans emails for newly booked calls and cancels what no longer applies. */
export async function planShowUpEmails(config: Config, now = new Date()) {
  const workspaceId = config.businessId;
  const settings = showUpSettings(config.showUp);
  const enabledAt = settings.enabledAt ? new Date(settings.enabledAt) : now;
  const bookings = await controlDb.platformBooking.findMany({
    where: {
      workspaceId,
      status: "SCHEDULED",
      startAt: { gt: now, lt: new Date(now.getTime() + 90 * DAY) },
    },
    select: {
      id: true,
      startAt: true,
      createdAt: true,
      showUp: true,
      showUpSends: { where: { kind: "LEAD" }, select: { callStartAt: true } },
    },
  });
  let planned = 0;
  for (const booking of bookings) {
    const started = showUpDetails(booking.showUp).started;
    if (booking.createdAt < enabledAt && !started) continue;
    if (
      booking.showUpSends.some(
        (send) => send.callStartAt.getTime() === booking.startAt.getTime(),
      )
    )
      continue;
    // A call booked before the emails were on is planned from the moment it is started.
    const bookedAt = booking.createdAt < enabledAt ? now : booking.createdAt;
    const plan = planShowUp(booking.startAt, bookedAt, now);
    const created = await controlDb.platformShowUpSend.createMany({
      data: plan.map((item) => ({
        workspaceId,
        bookingId: booking.id,
        step: item.step,
        kind: "LEAD",
        callStartAt: booking.startAt,
        dueAt: "dueAt" in item ? item.dueAt : now,
        latestAt: "latestAt" in item ? item.latestAt : now,
        status: "skipped" in item ? "SKIPPED" : "SCHEDULED",
        reason: "skipped" in item ? item.skipped : null,
      })),
      skipDuplicates: true,
    });
    planned += created.count;
  }
  // Calls that were cancelled, moved or already decided stop their pending emails.
  const pending = await controlDb.platformShowUpSend.findMany({
    where: {
      workspaceId,
      kind: "LEAD",
      status: { in: ["SCHEDULED", "WAITING"] },
    },
    select: {
      id: true,
      callStartAt: true,
      booking: { select: { status: true, startAt: true } },
    },
  });
  const why = (status: string) =>
    ({
      CANCELED: "the call was cancelled",
      RESCHEDULED: "the call moved to a new time",
      COMPLETED: "the call already happened",
      NO_SHOW: "the lead did not show",
    })[status] ?? `the call is ${status.toLowerCase().replaceAll("_", " ")}`;
  for (const send of pending) {
    const reason =
      send.booking.status !== "SCHEDULED"
        ? why(send.booking.status)
        : send.callStartAt.getTime() !== send.booking.startAt.getTime()
          ? "the call moved to a new time"
          : null;
    if (reason)
      await controlDb.platformShowUpSend.updateMany({
        where: { id: send.id, status: { in: ["SCHEDULED", "WAITING"] } },
        data: { status: "CANCELED", reason },
      });
  }
  return planned;
}

async function setState(
  id: string,
  status: string,
  reason: string | null,
  extra: Record<string, unknown> = {},
) {
  await controlDb.platformShowUpSend.update({
    where: { id },
    data: { status, reason, ...extra },
    select: { id: true },
  });
}

/** Sends what is due. Tests go any time; lead emails only in business hours. */
export async function deliverShowUpEmails(now = new Date()) {
  // A send that never finished (the computer slept or crashed) is not retried blindly.
  await controlDb.platformShowUpSend.updateMany({
    where: {
      status: "SENDING",
      claimedAt: { lt: new Date(now.getTime() - 10 * MINUTE) },
    },
    data: {
      status: "FAILED",
      reason:
        "Interrupted while sending. Check the Sent folder before sending it again.",
    },
  });
  const due = await controlDb.platformShowUpSend.findMany({
    where: {
      status: { in: ["SCHEDULED", "WAITING"] },
      dueAt: { lte: now },
      ...(inBusinessHours(now) ? {} : { kind: "TEST" }),
    },
    orderBy: { dueAt: "asc" },
    take: 15,
    include: {
      booking: {
        include: {
          lead: { select: { name: true, company: true, email: true } },
        },
      },
    },
  });
  const configs = new Map<string, Config | null>();
  let sent = 0;
  for (const send of due) {
    if (!configs.has(send.workspaceId))
      configs.set(
        send.workspaceId,
        await controlDb.platformProspectingConfig.findUnique({
          where: { businessId: send.workspaceId },
          select: configSelect,
        }),
      );
    const config = configs.get(send.workspaceId);
    if (!config) continue;
    const settings = showUpSettings(config.showUp);
    const test = send.kind === "TEST";
    const booking = send.booking;
    if (!test) {
      if (!settings.enabled) continue;
      if (now > send.latestAt) {
        await setState(
          send.id,
          "SKIPPED",
          send.status === "WAITING"
            ? `Missed: ${send.reason ?? "details were not filled in"}`
            : "Missed its sending time",
        );
        continue;
      }
      if (
        booking.status !== "SCHEDULED" ||
        booking.startAt.getTime() !== send.callStartAt.getTime()
      )
        continue;
    }
    const step = send.step as ShowUpStep;
    const videoVersion =
      step === "E2"
        ? ((send.videoVersion as VideoVersion | null) ??
          (await pickVideoVersion(send.workspaceId, settings)))
        : null;
    const lead = {
      name: booking.lead.name,
      company: booking.lead.company,
      email: booking.lead.email,
    };
    const missing = missingFor(
      step,
      lead,
      booking,
      settings,
      config.calendlyUrl,
      videoVersion,
    ).filter(
      // A test copy shows the gaps instead of waiting for them.
      (item) => !test || item === "the sending inbox (Show-up settings)",
    );
    const sender = showUpSender(config.encryptedShowUpSender);
    if (!sender && !missing.includes("the sending inbox (Show-up settings)"))
      missing.push("the sending inbox (Show-up settings)");
    if (process.env.LIVE_EMAIL_ENABLED !== "true")
      missing.push("live email switched on for the sending computer");
    if (missing.length) {
      const reason = `Waiting for ${missing.join("; ")}`.slice(0, 900);
      if (send.status !== "WAITING" || send.reason !== reason)
        await setState(send.id, "WAITING", reason);
      continue;
    }
    const claimed = await controlDb.platformShowUpSend.updateMany({
      where: { id: send.id, status: { in: ["SCHEDULED", "WAITING"] } },
      data: { status: "SENDING", claimedAt: now, attempts: { increment: 1 } },
    });
    if (!claimed.count) continue;
    const origin = showUpOrigin();
    const links: Array<{ kind: LinkKind; url: string }> = [];
    const email = renderShowUp({
      step,
      lead,
      booking,
      settings,
      rescheduleFallback: config.calendlyUrl,
      videoVersion,
      origin,
      sendAt: now,
      preview: test,
      link: (kind, url) => {
        let index = links.findIndex(
          (item) => item.url === url && item.kind === kind,
        );
        if (index < 0) index = links.push({ kind, url }) - 1;
        return `${origin}/api/show-up/c/${trackingToken(send.id, index)}`;
      },
      pixelUrl: `${origin}/api/show-up/o/${trackingToken(send.id, "o")}`,
    });
    const to = test ? send.toEmail || "" : (lead.email || "").trim();
    const subject = test ? `[TEST ${step}] ${email.subject}` : email.subject;
    const domain = sender!.email.split("@")[1];
    try {
      await smtpSend(sender!, settings.senderName, {
        to,
        subject,
        html: email.html,
        text: email.text,
        messageId: `<${send.id}.showup@${domain}>`,
      });
      await setState(send.id, "SENT", null, {
        sentAt: new Date(),
        toEmail: to,
        subject,
        links,
        videoVersion,
        rfcMessageId: `<${send.id}.showup@${domain}>`,
      });
      sent++;
      if (!test)
        await controlDb.platformActivity.create({
          data: {
            workspaceId: send.workspaceId,
            kind: "SHOW_UP_EMAIL_SENT",
            detail: `${step} sent to ${booking.lead.company}: ${subject}`.slice(
              0,
              1000,
            ),
          },
        });
    } catch (error) {
      const refused = authProblem(error);
      const tries = send.attempts + 1;
      const reason = refused
        ? "Gmail refused the sending inbox's App Password. Connect it again in Show-up settings."
        : `Sending failed: ${String((error as Error)?.message || error).slice(0, 300)}`;
      await setState(
        send.id,
        tries >= 3 || test ? "FAILED" : "WAITING",
        reason,
        {
          // Wait before trying again, so a bad password does not hammer Gmail.
          dueAt: new Date(now.getTime() + (refused ? 30 : 5) * MINUTE),
        },
      );
    }
  }
  return sent;
}

let lastPlan = 0;
let lastDelivery = 0;
/** One worker cycle: Calendly read-in and planning once a minute, delivery every 20 seconds. */
export async function showUpTick(now = new Date()) {
  if (now.getTime() - lastPlan >= MINUTE) {
    lastPlan = now.getTime();
    const configs = await controlDb.platformProspectingConfig.findMany({
      where: { showUp: { path: ["enabled"], equals: true } },
      select: configSelect,
    });
    for (const config of configs) {
      // Calendly bookings must reach the desk without anyone opening it, so E1 goes within minutes.
      if (config.encryptedCalendlyToken)
        await syncCalendly(config.businessId).catch(() => null);
      await planShowUpEmails(config, now);
    }
  }
  if (now.getTime() - lastDelivery >= 20_000) {
    lastDelivery = now.getTime();
    await deliverShowUpEmails(now);
  }
}
