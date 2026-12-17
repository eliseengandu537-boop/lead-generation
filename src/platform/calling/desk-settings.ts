// Administration → Settings → Call desk: each business's Calendly connection and show-up email
// sender in one place. Show-up content itself is saved through the desk's own show-up action.
import { z } from "zod";
import { controlDb } from "@/lib/db";
import { currentUser, HttpError, rateLimit } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/security";
import { calendlySchedulingUrl } from "./prospecting";
import { syncCalendly, verifyCalendlyToken } from "./calendly-sync";
import { showUpSettingsView } from "./show-up/desk-state";
import {
  showUpOrigin,
  showUpSender,
  verifyShowUpSender,
} from "./show-up/deliver";
import { showUpSettings } from "./show-up/content";
import { renderShowUp } from "./show-up/render";
import { planShowUp, showUpSteps } from "./show-up/schedule";

const business = z.string().min(1).max(100);
const writeInput = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("save-calendly"),
      workspaceId: business,
      calendlyUrl: z.union([z.literal(""), calendlySchedulingUrl]),
      /** Blank keeps the saved token. */
      calendlyToken: z.string().trim().max(2000).default(""),
      meetingHostId: z.string().max(100).default(""),
      notifyAdminEmail: z.boolean(),
    })
    .strict(),
  z
    .object({ action: z.literal("disconnect-calendly"), workspaceId: business })
    .strict(),
  z
    .object({ action: z.literal("sync-calendly"), workspaceId: business })
    .strict(),
  z
    .object({ action: z.literal("check-sender"), workspaceId: business })
    .strict(),
]);

async function admin() {
  const user = await currentUser();
  if (!user.agencyAdmin)
    throw new HttpError(403, "Platform administrator required.");
  return user;
}

async function activeBusiness(workspaceId: string) {
  const found = await controlDb.platformOrganization.findFirst({
    where: {
      workspaceId,
      onboardingStatus: { not: "DEMO" },
      workspace: { status: "ACTIVE" },
    },
    select: { workspaceId: true, workspace: { select: { name: true } } },
  });
  if (!found) throw new HttpError(400, "Choose an active business.");
  return found;
}

/** Waits for a Calendly read for a few seconds; the worker finishes it otherwise. */
async function syncSoon(workspaceId: string) {
  const run = syncCalendly(workspaceId).catch(() => undefined);
  return Promise.race([
    run,
    new Promise<undefined>((resolve) =>
      setTimeout(() => resolve(undefined), 12000),
    ),
  ]);
}

function syncNote(result: Awaited<ReturnType<typeof syncSoon>>) {
  if (!result)
    return " Booked calls are being read now and show on the desk within a few minutes.";
  if (result.status === "FAILED")
    return ` Reading the bookings failed: ${result.error}`;
  if (result.status !== "SYNCED") return "";
  const found = result.created + result.updated + result.unchanged;
  return found
    ? ` ${found} booked call${found === 1 ? "" : "s"} read from Calendly (${result.created} new).`
    : " No calls booked on that Calendly event yet. New bookings show on the desk within a few minutes.";
}

export async function deskSettingsRead() {
  await admin();
  const [businesses, configs, hosts, upcoming] = await Promise.all([
    controlDb.platformOrganization.findMany({
      where: {
        onboardingStatus: { not: "DEMO" },
        workspace: { status: "ACTIVE" },
      },
      select: {
        workspaceId: true,
        onboardingStatus: true,
        workspace: { select: { name: true } },
      },
    }),
    controlDb.platformProspectingConfig.findMany({
      select: {
        businessId: true,
        calendlyUrl: true,
        encryptedCalendlyToken: true,
        calendlyError: true,
        calendlySyncedAt: true,
        meetingHostId: true,
        notifyAdminEmail: true,
        showUp: true,
        encryptedShowUpSender: true,
      },
    }),
    controlDb.user.findMany({
      where: { agencyAdmin: true, disabledAt: null },
      select: { id: true, name: true, email: true },
      orderBy: { email: "asc" },
    }),
    controlDb.platformBooking.groupBy({
      by: ["workspaceId"],
      where: { status: "SCHEDULED", startAt: { gt: new Date() } },
      _count: { _all: true },
    }),
  ]);
  return {
    hosts,
    businesses: businesses
      .map((row) => {
        const config =
          configs.find((item) => item.businessId === row.workspaceId) ?? null;
        return {
          workspaceId: row.workspaceId,
          name: row.workspace.name,
          agency: row.onboardingStatus === "AGENCY",
          upcomingCalls:
            upcoming.find((item) => item.workspaceId === row.workspaceId)
              ?._count._all ?? 0,
          calendly: {
            url: config?.calendlyUrl ?? "",
            connected: Boolean(config?.encryptedCalendlyToken),
            error: config?.calendlyError ?? null,
            syncedAt: config?.calendlySyncedAt ?? null,
            meetingHostId: config?.meetingHostId ?? "",
            notifyAdminEmail: config?.notifyAdminEmail ?? true,
          },
          showUp: showUpSettingsView(config, true),
        };
      })
      .sort(
        (a, b) =>
          Number(b.agency) - Number(a.agency) || a.name.localeCompare(b.name),
      ),
  };
}

export async function deskSettingsWrite(raw: unknown) {
  const user = await admin();
  await rateLimit(`desk-settings:${user.id}`, 60, 60);
  const input = writeInput.parse(raw);
  const { workspace } = await activeBusiness(input.workspaceId);
  const where = { businessId: input.workspaceId };

  if (input.action === "save-calendly") {
    if (
      input.meetingHostId &&
      !(await controlDb.user.findFirst({
        where: { id: input.meetingHostId, agencyAdmin: true, disabledAt: null },
        select: { id: true },
      }))
    )
      throw new HttpError(
        400,
        "Choose an active administrator as the meeting host.",
      );
    const current = await controlDb.platformProspectingConfig.findUnique({
      where,
      select: { calendlyUrl: true, encryptedCalendlyToken: true },
    });
    if (input.calendlyToken && !input.calendlyUrl)
      throw new HttpError(
        400,
        "Add the Calendly booking link together with its access token.",
      );
    // A new link is checked against the saved token too, so the desk never reads the wrong event.
    const token =
      input.calendlyToken ||
      (input.calendlyUrl &&
      current?.encryptedCalendlyToken &&
      input.calendlyUrl !== current.calendlyUrl
        ? decrypt(current.encryptedCalendlyToken)
        : "");
    const account = token
      ? await verifyCalendlyToken(token, input.calendlyUrl)
      : null;
    const calendly = input.calendlyToken
      ? {
          encryptedCalendlyToken: encrypt(input.calendlyToken),
          calendlyError: null,
          calendlySyncedAt: null,
        }
      : !input.calendlyUrl
        ? {
            encryptedCalendlyToken: null,
            calendlyError: null,
            calendlySyncedAt: null,
          }
        : {};
    const data = {
      calendlyUrl: input.calendlyUrl,
      meetingHostId: input.meetingHostId || null,
      notifyAdminEmail: input.notifyAdminEmail,
      ...calendly,
      updatedBy: user.id,
    };
    await controlDb.platformProspectingConfig.upsert({
      where,
      create: { businessId: input.workspaceId, ...data },
      update: data,
      select: { businessId: true },
    });
    const connected = Boolean(
      input.calendlyToken ||
      (input.calendlyUrl && current?.encryptedCalendlyToken),
    );
    return {
      message: !input.calendlyUrl
        ? `Calendly removed from ${workspace.name}.`
        : connected
          ? `Calendly saved for ${workspace.name}${account ? ` (${account})` : ""}.${syncNote(await syncSoon(input.workspaceId))}`
          : `Booking link saved for ${workspace.name}. Add the access token so booked calls show on the desk.`,
    };
  }

  if (input.action === "disconnect-calendly") {
    await controlDb.platformProspectingConfig.updateMany({
      where,
      data: {
        encryptedCalendlyToken: null,
        calendlyError: null,
        calendlySyncedAt: null,
        updatedBy: user.id,
      },
    });
    return {
      message: `Calendly disconnected from ${workspace.name}. Calls already on the desk stay there.`,
    };
  }

  if (input.action === "sync-calendly") {
    // A manual read skips the two-minute pause between automatic reads.
    const claimed = await controlDb.platformProspectingConfig.updateMany({
      where: { ...where, encryptedCalendlyToken: { not: null } },
      data: { calendlySyncedAt: null },
    });
    if (!claimed.count) throw new HttpError(400, "Connect Calendly first.");
    const result = await syncSoon(input.workspaceId);
    if (result?.status === "FAILED") throw new HttpError(400, result.error);
    return {
      message:
        syncNote(result).trim() || `Calendly read for ${workspace.name}.`,
    };
  }

  const config = await controlDb.platformProspectingConfig.findUnique({
    where,
    select: { encryptedShowUpSender: true },
  });
  const sender = showUpSender(config?.encryptedShowUpSender);
  if (!sender)
    throw new HttpError(
      400,
      "Connect the sending inbox first: add its address and App Password, then save.",
    );
  const check = await verifyShowUpSender(sender);
  if (check.ok)
    return {
      message: `${sender.email} is connected. Gmail accepted the App Password just now.`,
    };
  throw new HttpError(
    400,
    check.refused
      ? `Gmail refused ${sender.email} and its App Password. Create a new App Password signed in as ${sender.email} and save it.`
      : "Gmail could not be reached from the server just now. Try again in a minute.",
  );
}

const sastParts = (date: Date) => new Date(date.getTime() + 2 * 3600000);
/** A weekday at 15:00 South African time, far enough ahead for all five emails. */
function sampleCall(now: Date) {
  const day = sastParts(now);
  day.setUTCDate(day.getUTCDate() + 4);
  while ([0, 1, 6].includes(day.getUTCDay()))
    day.setUTCDate(day.getUTCDate() + 1);
  return new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 13),
  );
}

/** The five emails as a booked client gets them, with this business's saved settings and a made-up client. */
export async function deskEmailPreview(query: URLSearchParams) {
  await admin();
  const workspaceId = business.parse(query.get("workspaceId") ?? "");
  await activeBusiness(workspaceId);
  const config = await controlDb.platformProspectingConfig.findUnique({
    where: { businessId: workspaceId },
    select: { showUp: true, calendlyUrl: true, encryptedShowUpSender: true },
  });
  const settings = showUpSettings(config?.showUp);
  const startAt = sampleCall(new Date());
  // Booked three days before the call, at 10:00.
  const bookedAt = new Date(startAt.getTime() - 3 * 86400000 - 5 * 3600000);
  const plan = planShowUp(startAt, bookedAt, bookedAt);
  const company = "Mokoena Builders";
  const version = (["A", "B", "C"] as const).find(
    (item) => settings.videos[item].url,
  );
  const notes: Record<string, string> = {
    E1: "For a real client, the caller adds the free asset, its screenshot and the “one thing we spotted” line.",
    E2: version
      ? `This is video version ${version}. Each client gets one version.`
      : "Skipped for now: it goes out once a video link is saved above. This shows version A.",
    E3:
      settings.clientVideo.url && settings.demo.url
        ? ""
        : `${[!settings.clientVideo.url && "client video", !settings.demo.url && "product demo"].filter(Boolean).join(" and ")} section${
            settings.clientVideo.url || settings.demo.url ? "" : "s"
          } left out until the link is saved above.`.replace(/^./, (letter) =>
            letter.toUpperCase(),
          ),
    E4: "The headline is picked for each client. The guarantee comes from the settings above.",
    E5: "For a real client, the caller writes one true finding about the business on the day.",
  };
  return {
    company,
    from: `${settings.senderName} <${showUpSender(config?.encryptedShowUpSender)?.email || settings.senderEmail || "your sending address"}>`,
    emails: showUpSteps.map((step) => {
      const planned = plan.find((item) => item.step === step);
      const sendAt = planned && "dueAt" in planned ? planned.dueAt : bookedAt;
      const email = renderShowUp({
        step,
        lead: { name: "Thandi Mokoena", company, email: "thandi@example.com" },
        booking: {
          startAt,
          endAt: new Date(startAt.getTime() + settings.callMinutes * 60000),
          meetingUrl: "https://meet.google.com/abc-defg-hij",
          rescheduleUrl: "",
          source: "CALENDLY",
          showUp: {
            industry: "CONSTRUCTION",
            assetType: "WEBSITE",
            assetUrl: "https://monettic.com/",
            hiddenGap:
              "When we searched “builders in Midrand” on Google, {business} wasn't on the first page.",
            hook: "REFERRAL",
            findingBig: "0 of 5",
            findingSentence:
              "{business} was named in 0 of 5 AI answers for builders in Midrand. We've prepared a walkthrough of how we'd change that.",
            findingSubject: "Missing from ChatGPT answers",
          },
        },
        settings,
        rescheduleFallback: config?.calendlyUrl ?? "",
        videoVersion: version ?? "A",
        origin: showUpOrigin(),
        sendAt,
        preview: true,
      });
      return {
        step,
        when:
          step === "E1"
            ? "Straight after booking"
            : sendAt.toLocaleString("en-ZA", {
                timeZone: "Africa/Johannesburg",
                weekday: "long",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
              }),
        subject: email.subject,
        preview: email.preview,
        html: email.html,
        note: notes[step],
      };
    }),
    callAt: startAt,
  };
}
