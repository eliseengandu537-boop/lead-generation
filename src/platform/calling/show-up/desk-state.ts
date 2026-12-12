// What the call desk shows about show-up emails: each upcoming call's sequence and what is still
// missing, the settings (never the App Password) and the results per email and per video version.
import { controlDb } from "@/lib/db";
import { showUpSteps, type ShowUpStep } from "./schedule";
import {
  assetTypes,
  findingStarters,
  gapStarters,
  hooks,
  industries,
  missingFor,
  showUpDetails,
  showUpSettings,
  videoVersions,
  type VideoVersion,
} from "./content";
import { showUpSender } from "./deliver";

type Config = {
  showUp: unknown;
  encryptedShowUpSender: string | null;
  calendlyUrl: string;
} | null;

/** The show-up state of the desk's upcoming calls, keyed by booking id. */
export async function showUpForBookings(workspaceId: string, bookingIds: string[], config: Config) {
  const settings = showUpSettings(config?.showUp);
  const enabledAt = settings.enabledAt ? new Date(settings.enabledAt) : null;
  if (!bookingIds.length) return {};
  const bookings = await controlDb.platformBooking.findMany({
    where: { workspaceId, id: { in: bookingIds } },
    select: {
      id: true,
      startAt: true,
      endAt: true,
      createdAt: true,
      meetingUrl: true,
      rescheduleUrl: true,
      source: true,
      showUp: true,
      lead: { select: { name: true, company: true, email: true } },
      showUpSends: {
        orderBy: [{ createdAt: "desc" }],
        select: {
          id: true,
          step: true,
          kind: true,
          callStartAt: true,
          status: true,
          reason: true,
          dueAt: true,
          sentAt: true,
          openedAt: true,
          clickedAt: true,
          videoVersion: true,
          toEmail: true,
        },
      },
    },
  });
  const result: Record<string, unknown> = {};
  for (const booking of bookings) {
    const details = showUpDetails(booking.showUp);
    const current = booking.showUpSends.filter(
      (send) => send.kind === "LEAD" && send.callStartAt.getTime() === booking.startAt.getTime(),
    );
    const sends = showUpSteps.map((step) => current.find((send) => send.step === step) ?? null);
    const lead = { name: booking.lead.name, company: booking.lead.company, email: booking.lead.email };
    // What each email that has not gone yet still needs (so the caller can fill it in early).
    const missing = Object.fromEntries(
      showUpSteps
        .filter((step, index) => !sends[index] || ["SCHEDULED", "WAITING"].includes(sends[index]!.status))
        .map((step) => [
          step,
          missingFor(step, lead, booking, settings, config?.calendlyUrl ?? "", (sends[1]?.videoVersion as VideoVersion | null) ?? null).filter(
            (item) => !item.includes("Show-up settings"),
          ),
        ]),
    );
    result[booking.id] = {
      details,
      meetingUrl: booking.meetingUrl,
      rescheduleUrl: booking.rescheduleUrl,
      // Calls booked before the emails were switched on only get them when someone starts them.
      waitingToStart: Boolean(enabledAt && booking.createdAt < enabledAt && !details.started && !current.length),
      sends: sends.map((send, index) =>
        send
          ? { ...send, step: showUpSteps[index] }
          : { step: showUpSteps[index], status: settings.enabled ? "PLANNING" : "OFF" },
      ),
      tests: booking.showUpSends.filter((send) => send.kind === "TEST").slice(0, 5),
      missing,
    };
  }
  return result;
}

/** Opens, clicks and show rate per email and per E2 video version, over the last 120 days. */
export async function showUpStats(workspaceId: string, now = new Date()) {
  const sent = await controlDb.platformShowUpSend.findMany({
    where: { workspaceId, kind: "LEAD", status: "SENT", sentAt: { gte: new Date(now.getTime() - 120 * 86_400_000) } },
    select: { step: true, videoVersion: true, openedAt: true, clickedAt: true, bookingId: true, booking: { select: { status: true } } },
  });
  const summarise = (rows: typeof sent) => {
    const decided = rows.filter((row) => ["COMPLETED", "NO_SHOW"].includes(row.booking.status));
    const showed = decided.filter((row) => row.booking.status === "COMPLETED").length;
    return {
      sent: rows.length,
      opened: rows.filter((row) => row.openedAt).length,
      clicked: rows.filter((row) => row.clickedAt).length,
      decided: decided.length,
      showed,
      showRate: decided.length ? Math.round((showed / decided.length) * 100) : null,
    };
  };
  const [waiting, upcoming] = await Promise.all([
    controlDb.platformShowUpSend.count({ where: { workspaceId, kind: "LEAD", status: "WAITING" } }),
    controlDb.platformShowUpSend.count({ where: { workspaceId, kind: "LEAD", status: "SCHEDULED" } }),
  ]);
  return {
    steps: showUpSteps.map((step) => ({ step, ...summarise(sent.filter((row) => row.step === step)) })),
    versions: (["A", "B", "C"] as const).map((version) => ({
      version,
      title: videoVersions[version].title,
      ...summarise(sent.filter((row) => row.step === "E2" && row.videoVersion === version)),
    })),
    waiting,
    upcoming,
  };
}

/** Settings for the desk: everything except the App Password. */
export function showUpSettingsView(config: Config, canEdit: boolean) {
  const settings = showUpSettings(config?.showUp);
  const sender = showUpSender(config?.encryptedShowUpSender);
  return {
    ...settings,
    senderConnected: Boolean(sender),
    senderEmail: sender?.email || settings.senderEmail,
    canEdit,
    options: {
      assetTypes: Object.entries(assetTypes).map(([value, item]) => ({ value, label: item.label, pain: item.pain })),
      industries: Object.entries(industries).map(([value, item]) => ({ value, label: item.label })),
      hooks: Object.entries(hooks).map(([value, line]) => ({ value, line })),
      gapStarters,
      findingStarters,
      videoVersions: Object.entries(videoVersions).map(([value, item]) => ({ value, title: item.title })),
    },
  };
}

export type ShowUpStepName = ShowUpStep;
