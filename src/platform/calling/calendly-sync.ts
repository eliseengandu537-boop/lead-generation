import { Prisma } from "@prisma/client";
import { controlDb } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { decrypt, hash } from "@/lib/security";
import { normalizedCalendlyPage } from "./calendly-options";
import { meetingHost } from "./bookings";

// Reads the discovery calls booked on the desk's Calendly event into Monettic bookings, so the
// call desk can confirm them, track shows and no-shows, and count them in its KPIs. Read-only
// towards Calendly: nothing is booked, changed or canceled there.

const API = "https://api.calendly.com";
const DAY = 86400000;

type CalendlyEvent = {
  uri: string;
  name: string;
  status: "active" | "canceled";
  start_time: string;
  end_time: string;
  event_type: string;
  location?: { type?: string; location?: string; join_url?: string } | null;
};
type CalendlyInvitee = {
  uri: string;
  name: string;
  email: string;
  status: "active" | "canceled";
  created_at: string;
  rescheduled?: boolean;
  reschedule_url?: string | null;
  text_reminder_number?: string | null;
  questions_and_answers?: { question: string; answer: string }[];
  tracking?: { utm_source?: string | null; utm_medium?: string | null } | null;
  no_show?: { uri: string } | null;
};

class CalendlyProblem extends Error {}

const eventPattern = /^https:\/\/api\.calendly\.com\/scheduled_events\/[a-zA-Z0-9-]+$/;

async function calendly<T>(token: string, path: string): Promise<T> {
  const url = new URL(path, API);
  if (url.origin !== API) throw new CalendlyProblem("Unexpected Calendly address.");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
  } catch {
    throw new CalendlyProblem("Calendly could not be reached. Monettic will try again shortly.");
  }
  if (response.status === 401 || response.status === 403)
    throw new CalendlyProblem(
      "Calendly refused the access token. Create a new personal access token in Calendly and save it again.",
    );
  if (!response.ok)
    throw new CalendlyProblem(`Calendly answered ${response.status}. Monettic will try again shortly.`);
  return (await response.json()) as T;
}

/** Checks a personal access token before it is saved; returns the Calendly account's name. */
export async function verifyCalendlyToken(token: string, page: string) {
  try {
    const me = await calendly<{ resource: { uri: string; name: string } }>(token, "/users/me");
    await desiredEventType(token, me.resource.uri, page);
    return me.resource.name;
  } catch (problem) {
    if (problem instanceof CalendlyProblem) throw new HttpError(400, problem.message);
    throw problem;
  }
}

async function desiredEventType(token: string, userUri: string, page: string) {
  const wanted = normalizedCalendlyPage(page);
  const types = await calendly<{ collection: { uri: string; scheduling_url: string }[] }>(
    token,
    `/event_types?user=${encodeURIComponent(userUri)}&count=100`,
  );
  const type = types.collection.find((item) => normalizedCalendlyPage(item.scheduling_url) === wanted);
  if (!type)
    throw new CalendlyProblem(
      "The Calendly link saved for the desk is not an event type of this Calendly account. Check the link and the token belong to the same account.",
    );
  return type.uri;
}

const answer = (invitee: CalendlyInvitee, pattern: RegExp) =>
  (invitee.questions_and_answers || []).find((row) => pattern.test(row.question))?.answer?.trim() || "";

function answersText(invitee: CalendlyInvitee) {
  return (invitee.questions_and_answers || [])
    .filter((row) => row.answer?.trim())
    .map((row) => `${row.question.trim()}: ${row.answer.trim()}`)
    .join("\n")
    .slice(0, 2000);
}

async function importEvent(
  workspaceId: string,
  token: string,
  event: CalendlyEvent,
  hostId: string,
  bookedById?: string,
) {
  const existing = await controlDb.platformBooking.findFirst({
    where: { workspaceId, externalId: event.uri },
    select: { id: true, status: true, rescheduleUrl: true },
  });
  const startAt = new Date(event.start_time);
  // Settled meetings far in the past need no new reads.
  if (existing && startAt.getTime() < Date.now() - 3 * DAY) return "unchanged";
  const invitees = await calendly<{ collection: CalendlyInvitee[] }>(
    token,
    `${event.uri.replace(API, "")}/invitees?count=10`,
  );
  const invitee =
    invitees.collection.find((row) => row.status === "active") || invitees.collection[0];
  if (!invitee) return "unchanged";
  const canceled = event.status === "canceled";
  const nextStatus = canceled
    ? invitee.rescheduled
      ? "RESCHEDULED"
      : "CANCELED"
    : invitee.no_show
      ? "NO_SHOW"
      : "SCHEDULED";

  const rescheduleUrl = /^https:\/\/calendly\.com\//.test(invitee.reschedule_url || "")
    ? String(invitee.reschedule_url).slice(0, 500)
    : "";
  if (existing) {
    // People decide held / no show on the desk; Calendly only adds cancellations and no-shows.
    const status =
      existing.status === "SCHEDULED"
        ? nextStatus
        : canceled && existing.status !== "COMPLETED"
          ? nextStatus
          : existing.status;
    // The show-up emails need the invitee's own reschedule link; older imports lack it.
    const addLink = rescheduleUrl && existing.rescheduleUrl !== rescheduleUrl;
    if (status !== existing.status || addLink)
      await controlDb.platformBooking.update({
        where: { id: existing.id },
        data: {
          ...(status !== existing.status ? { status, version: { increment: 1 } } : {}),
          ...(addLink ? { rescheduleUrl } : {}),
        },
        select: { id: true },
      });
    return status !== existing.status ? "updated" : "unchanged";
  }

  const email = invitee.email.trim().toLowerCase();
  const phone = (invitee.text_reminder_number || answer(invitee, /phone|cell|mobile|whatsapp|number/i)).slice(0, 80);
  const company = answer(invitee, /company|business|organi[sz]ation|shop|brand/i).slice(0, 240);
  const details = answersText(invitee);
  let lead = await controlDb.platformLead.findFirst({
    where: { workspaceId, email: { equals: email, mode: "insensitive" } },
    select: { id: true, company: true, name: true, phone: true, ownerId: true, status: true },
  });
  if (!lead)
    lead = await controlDb.platformLead.create({
      data: {
        workspaceId,
        company: company || invitee.name.slice(0, 240) || email,
        name: invitee.name.slice(0, 160),
        email,
        phone,
        sourceKind: "CALENDLY",
        status: "MEETING_BOOKED",
        notes: details ? `Booked on Calendly.\n${details}` : "Booked on Calendly.",
      },
      select: { id: true, company: true, name: true, phone: true, ownerId: true, status: true },
    });
  else
    await controlDb.platformLead.update({
      where: { workspaceId_id: { workspaceId, id: lead.id } },
      data: {
        ...(!lead.name ? { name: invitee.name.slice(0, 160) } : {}),
        ...(!lead.phone && phone ? { phone } : {}),
        ...(["CONVERTED", "ARCHIVED", "MEETING_BOOKED"].includes(lead.status) ? {} : { status: "MEETING_BOOKED" }),
      },
      select: { id: true },
    });
  const location = event.location?.location || event.location?.type?.replaceAll("_", " ") || "";
  try {
    await controlDb.platformBooking.create({
      data: {
        workspaceId,
        leadId: lead.id,
        bookedById: bookedById || lead.ownerId || hostId,
        hostId,
        title: `${event.name} · ${lead.company}`.slice(0, 160),
        startAt,
        endAt: new Date(event.end_time),
        timezone: "Africa/Johannesburg",
        location: location.slice(0, 500),
        meetingUrl: (event.location?.join_url || "").slice(0, 500),
        rescheduleUrl,
        notes: details,
        status: nextStatus,
        source: "CALENDLY",
        externalId: event.uri,
        requestId: `calendly:${event.uri.split("/").pop()}`,
        requestHash: hash(event.uri),
        createdAt: new Date(invitee.created_at),
      },
      select: { id: true },
    });
  } catch (problem) {
    // Another sync imported the same event a moment earlier.
    if (problem instanceof Prisma.PrismaClientKnownRequestError && problem.code === "P2002") return "unchanged";
    throw problem;
  }
  await controlDb.platformActivity.create({
    data: {
      workspaceId,
      actorId: bookedById || null,
      kind: "CALENDLY_BOOKING_IMPORTED",
      detail: `Discovery call with ${lead.company} read from Calendly.`.slice(0, 1000),
    },
  });
  return "created";
}

/**
 * Reads recent and upcoming Calendly bookings of the desk's event type. Runs at most every
 * two minutes per desk unless one event is named (straight after a caller books it).
 */
export async function syncCalendly(
  workspaceId: string,
  options: { eventUri?: string; bookedById?: string } = {},
) {
  const config = await controlDb.platformProspectingConfig.findUnique({
    where: { businessId: workspaceId },
    select: { calendlyUrl: true, encryptedCalendlyToken: true },
  });
  if (!config?.calendlyUrl || !config.encryptedCalendlyToken) return { status: "NOT_CONNECTED" as const };
  if (options.eventUri && !eventPattern.test(options.eventUri))
    throw new HttpError(400, "That is not a Calendly booking.");
  if (!options.eventUri) {
    const claimed = await controlDb.platformProspectingConfig.updateMany({
      where: {
        businessId: workspaceId,
        OR: [{ calendlySyncedAt: null }, { calendlySyncedAt: { lt: new Date(Date.now() - 120000) } }],
      },
      data: { calendlySyncedAt: new Date() },
    });
    if (!claimed.count) return { status: "FRESH" as const };
  }
  const counts = { created: 0, updated: 0, unchanged: 0 };
  try {
    const token = decrypt(config.encryptedCalendlyToken);
    const me = await calendly<{ resource: { uri: string } }>(token, "/users/me");
    const eventType = await desiredEventType(token, me.resource.uri, config.calendlyUrl);
    let events: CalendlyEvent[] = [];
    if (options.eventUri) {
      events = [(await calendly<{ resource: CalendlyEvent }>(token, options.eventUri.replace(API, ""))).resource];
    } else {
      let next: string | null =
        `/scheduled_events?user=${encodeURIComponent(me.resource.uri)}` +
        `&min_start_time=${new Date(Date.now() - 60 * DAY).toISOString()}` +
        `&max_start_time=${new Date(Date.now() + 90 * DAY).toISOString()}&count=100&sort=start_time:asc`;
      for (let page = 0; next && page < 5; page++) {
        const result: { collection: CalendlyEvent[]; pagination?: { next_page?: string | null } } =
          await calendly(token, next);
        events.push(...result.collection);
        next = result.pagination?.next_page || null;
      }
    }
    const host = await meetingHost(workspaceId);
    for (const event of events.filter((item) => item.event_type === eventType))
      counts[await importEvent(workspaceId, token, event, host.id, options.bookedById)]++;
    await controlDb.platformProspectingConfig.update({
      where: { businessId: workspaceId },
      data: { calendlyError: null, ...(options.eventUri ? {} : { calendlySyncedAt: new Date() }) },
      select: { businessId: true },
    });
    return { status: "SYNCED" as const, ...counts };
  } catch (problem) {
    const message =
      problem instanceof CalendlyProblem || problem instanceof HttpError
        ? problem.message
        : "Calendly bookings could not be read. Monettic will try again shortly.";
    if (!(problem instanceof CalendlyProblem)) console.error("Calendly sync failed", problem);
    await controlDb.platformProspectingConfig
      .update({ where: { businessId: workspaceId }, data: { calendlyError: message.slice(0, 500) }, select: { businessId: true } })
      .catch(() => undefined);
    return { status: "FAILED" as const, error: message, ...counts };
  }
}

/** Sync before reading the desk, without holding the page up for more than a few seconds. */
export async function freshCalendly(workspaceId: string, waitMs = 4000) {
  const run = syncCalendly(workspaceId).catch(() => undefined);
  await Promise.race([run, new Promise((resolve) => setTimeout(resolve, waitMs))]);
}
