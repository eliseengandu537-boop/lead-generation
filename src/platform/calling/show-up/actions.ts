// Desk actions for show-up emails: settings (administrators), per-call details (the caller),
// and test copies sent to the team.
import { z } from "zod";
import { controlDb, db } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { encrypt } from "@/lib/security";
import { bookingScopeFor } from "../desk";
import { showUpSteps } from "./schedule";
import { showUpDetailsSchema, showUpSettings, showUpSettingsSchema } from "./content";
import { verifyShowUpSender } from "./deliver";

type User = { id: string; email: string; agencyAdmin: boolean };

const settingsInput = z
  .object({
    action: z.literal("show-up-settings"),
    settings: z.record(z.string(), z.unknown()).optional(),
    sender: z.object({ email: z.email().max(200), appPassword: z.string().max(40) }).optional(),
    requestId: z.uuid(),
  })
  .strict();
const detailsInput = z
  .object({
    action: z.literal("show-up-details"),
    bookingId: z.string().min(1).max(40),
    details: z.record(z.string(), z.unknown()),
    meetingUrl: z.string().trim().max(500).optional(),
    requestId: z.uuid(),
  })
  .strict();
const testInput = z
  .object({
    action: z.literal("show-up-test"),
    bookingId: z.string().min(1).max(40),
    step: z.enum(showUpSteps),
    requestId: z.uuid(),
  })
  .strict();

const firstIssue = (error: z.ZodError) => {
  const issue = error.issues[0];
  return `${issue.path.length ? `${issue.path.join(" › ")}: ` : ""}${issue.message}`;
};

async function scopedBooking(workspaceId: string, id: string, user: User) {
  const booking = await db.platformBooking.findFirst({
    where: { workspaceId, id, ...bookingScopeFor(user) },
    select: { id: true, showUp: true, status: true, lead: { select: { company: true } } },
  });
  if (!booking) throw new HttpError(404, "That call was not found on your desk.");
  return booking;
}

export async function showUpAction(workspaceId: string, user: User, raw: unknown) {
  const action = z.object({ action: z.string() }).parse(raw).action;

  if (action === "show-up-settings") {
    if (!user.agencyAdmin) throw new HttpError(403, "Only an administrator can change the show-up emails.");
    const input = settingsInput.parse(raw);
    // A business with no desk settings yet gets them here, with automatic prospecting left off.
    const config = await controlDb.platformProspectingConfig.upsert({
      where: { businessId: workspaceId },
      create: { businessId: workspaceId, updatedBy: user.id },
      update: {},
      select: { showUp: true, encryptedShowUpSender: true },
    });
    let encryptedShowUpSender = config.encryptedShowUpSender;
    let note = "";
    const stored = (config.showUp && typeof config.showUp === "object" ? config.showUp : {}) as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...stored, ...(input.settings ?? {}) };
    if (input.sender) {
      const email = input.sender.email.trim().toLowerCase();
      const appPassword = input.sender.appPassword.replace(/\s+/g, "");
      if (!/^[a-z]{16}$/i.test(appPassword))
        throw new HttpError(400, "An App Password is 16 letters, shown by Google like abcd efgh ijkl mnop.");
      const check = await verifyShowUpSender({ email, appPassword });
      if (!check.ok && check.refused)
        throw new HttpError(
          400,
          "Gmail refused that address and App Password. Check the address, and create the App Password while signed in to that Google account.",
        );
      encryptedShowUpSender = encrypt(JSON.stringify({ email, appPassword }));
      merged.senderEmail = email;
      note = check.ok
        ? ` ${email} is connected.`
        : ` ${email} is saved. Gmail could not be reached from the server just now, so the sender checks the App Password when it sends.`;
    }
    const wasOn = stored.enabled === true;
    if (merged.enabled === true && !encryptedShowUpSender)
      throw new HttpError(400, "Connect the sending inbox before switching the emails on.");
    // Calls booked before the switch-on only get emails when someone starts them on the desk.
    if (merged.enabled === true && !wasOn) merged.enabledAt = new Date().toISOString();
    const parsed = showUpSettingsSchema.safeParse(merged);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    await controlDb.platformProspectingConfig.update({
      where: { businessId: workspaceId },
      data: { showUp: parsed.data, encryptedShowUpSender, updatedBy: user.id },
      select: { businessId: true },
    });
    const switched = parsed.data.enabled !== wasOn ? (parsed.data.enabled ? " Show-up emails are on." : " Show-up emails are off.") : "";
    await db.platformActivity.create({
      data: { workspaceId, actorId: user.id, kind: "SHOW_UP_SETTINGS", detail: `Show-up email settings saved.${switched}`.trim() },
    });
    return { message: `Show-up settings saved.${note}${switched}` };
  }

  if (action === "show-up-details") {
    const input = detailsInput.parse(raw);
    const booking = await scopedBooking(workspaceId, input.bookingId, user);
    const current = (booking.showUp && typeof booking.showUp === "object" ? booking.showUp : {}) as Record<string, unknown>;
    const next: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries(input.details)) {
      // An empty field clears what was written before.
      if (value === "" || value === null) delete next[key];
      else next[key] = value;
    }
    const parsed = showUpDetailsSchema.safeParse(next);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const meetingUrl = input.meetingUrl;
    if (meetingUrl && !/^https:\/\/[^\s<>"']+$/i.test(meetingUrl))
      throw new HttpError(400, "Paste the full Google Meet link, starting with https://");
    await db.platformBooking.update({
      where: { workspaceId_id: { workspaceId, id: booking.id } },
      data: { showUp: parsed.data, ...(meetingUrl ? { meetingUrl } : {}) },
      select: { id: true },
    });
    const started = parsed.data.started && !current.started;
    return {
      message: started
        ? `Show-up emails started for ${booking.lead.company}. The first one goes within a minute or two, in business hours, once its details are in.`
        : `Show-up details saved for ${booking.lead.company}.`,
    };
  }

  if (action === "show-up-test") {
    const input = testInput.parse(raw);
    const booking = await scopedBooking(workspaceId, input.bookingId, user);
    const config = await controlDb.platformProspectingConfig.findUnique({
      where: { businessId: workspaceId },
      select: { showUp: true, encryptedShowUpSender: true },
    });
    if (!config?.encryptedShowUpSender)
      throw new HttpError(400, "An administrator connects the sending inbox in Show-up settings first.");
    const to = showUpSettings(config.showUp).testEmail || user.email;
    const recent = await controlDb.platformShowUpSend.count({
      where: { workspaceId, kind: "TEST", createdById: user.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
    });
    if (recent >= 15) throw new HttpError(429, "That is 15 test emails this hour. Try again later.");
    const now = new Date();
    await controlDb.platformShowUpSend.create({
      data: {
        workspaceId,
        bookingId: booking.id,
        step: input.step,
        kind: "TEST",
        callStartAt: now,
        dueAt: now,
        latestAt: new Date(now.getTime() + 3_600_000),
        toEmail: to,
        createdById: user.id,
      },
      select: { id: true },
    });
    return {
      message: `A test copy of ${input.step} for ${booking.lead.company} goes to ${to} within a minute. Anything not filled in yet shows as [missing: …].`,
    };
  }

  throw new HttpError(400, "Unknown show-up action.");
}
