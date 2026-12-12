import { z } from "zod";
import { controlDb, db } from "@/lib/db";
import { HttpError } from "@/lib/auth";
import { withDatabaseRequest } from "@/lib/tenancy";
import { callerAccess } from "@/platform/calling/access";
import { bookingScopeFor } from "@/platform/calling/desk";
import { planShowUp, showUpSteps } from "@/platform/calling/show-up/schedule";
import { showUpSettings, type VideoVersion } from "@/platform/calling/show-up/content";
import { renderShowUp } from "@/platform/calling/show-up/render";
import { showUpOrigin } from "@/platform/calling/show-up/deliver";

type Context = { params: Promise<{ workspaceId: string }> };
const query = z.object({
  booking: z.string().min(1).max(40),
  step: z.enum(showUpSteps),
  version: z.enum(["A", "B", "C"]).optional(),
});
const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const page = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });

/** The email a lead would get for this call, as it stands now. Gaps show as [missing: …]. */
export async function GET(request: Request, { params }: Context) {
  try {
    return await withDatabaseRequest(() => preview(request, params));
  } catch (problem) {
    const status = problem instanceof HttpError ? problem.status : problem instanceof z.ZodError ? 400 : 500;
    if (status === 500) console.error("Show-up preview failed", problem);
    const message =
      problem instanceof HttpError
        ? problem.message
        : status === 400
          ? "That preview link is not valid."
          : "The preview could not be built.";
    return page(status, `<p style="font:15px Arial,sans-serif;padding:24px">${escape(message)}</p>`);
  }
}

async function preview(request: Request, params: Context["params"]) {
  const { workspaceId } = await params;
  const { user } = await callerAccess(workspaceId);
  const input = query.parse(Object.fromEntries(new URL(request.url).searchParams));
  const booking = await db.platformBooking.findFirst({
    where: { workspaceId, id: input.booking, ...bookingScopeFor(user) },
    include: {
      lead: { select: { name: true, company: true, email: true } },
      showUpSends: {
        where: { kind: "LEAD" },
        select: { step: true, callStartAt: true, dueAt: true, videoVersion: true },
      },
    },
  });
  if (!booking) throw new HttpError(404, "That call was not found on your desk.");
  const config = await controlDb.platformProspectingConfig.findUnique({
    where: { businessId: workspaceId },
    select: { showUp: true, calendlyUrl: true },
  });
  const settings = showUpSettings(config?.showUp);
  const current = booking.showUpSends.filter((send) => send.callStartAt.getTime() === booking.startAt.getTime());
  const version =
    (input.version as VideoVersion | undefined) ??
    (current.find((send) => send.step === "E2")?.videoVersion as VideoVersion | undefined) ??
    (["A", "B", "C"] as const).find((item) => settings.videos[item].url) ??
    "A";
  // Shown as it reads when it goes: "In 3 hours", "Morning", "tomorrow".
  const now = new Date();
  const planned = planShowUp(booking.startAt, booking.createdAt, now).find((item) => item.step === input.step);
  const sendAt =
    current.find((send) => send.step === input.step)?.dueAt ?? (planned && "dueAt" in planned ? planned.dueAt : now);
  const email = renderShowUp({
    step: input.step,
    lead: booking.lead,
    booking,
    settings,
    rescheduleFallback: config?.calendlyUrl ?? "",
    videoVersion: version,
    origin: showUpOrigin(),
    sendAt,
    preview: true,
  });
  const when = sendAt.toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const banner = `<div style="font:13px/1.5 Arial,sans-serif;background:#0A1F2C;color:#DCE7EE;padding:12px 20px;border-bottom:1px solid #16384D"><b>Preview · ${input.step}</b> as it reads on ${escape(when)} · Subject: ${escape(email.subject)} · Preview text: ${escape(email.preview)}${
    input.step === "E2" ? ` · Video version ${version}` : ""
  }</div>`;
  return page(200, email.html.replace(/<body([^>]*)>/, `<body$1>${banner}`));
}
