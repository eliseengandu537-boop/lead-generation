import { randomUUID } from "node:crypto";
import { z } from "zod";
import { controlDb } from "@/lib/db";
import { currentUser, HttpError, rateLimit } from "@/lib/auth";
import { lanesOf, outreachSettings } from "../outreach-settings";
import { setupStatus } from "../setup";

// The call desk's Clients tab: every current client, what Monettic is doing for them now and
// what has been built for them. Callers see the work and the results, never contact addresses.

const workEntry = z.object({
  id: z.string(),
  kind: z.enum(["BUILT", "DOING"]),
  title: z.string(),
  detail: z.string().default(""),
  url: z.string().default(""),
  at: z.string(),
  by: z.string().default(""),
});
const workLog = (raw: unknown) => {
  const parsed = z.array(workEntry).safeParse(raw ?? []);
  return parsed.success ? parsed.data : [];
};
const workInput = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("add-work"),
      workspaceId: z.string().min(1).max(100),
      kind: z.enum(["BUILT", "DOING"]),
      title: z.string().trim().min(2).max(160),
      detail: z.string().trim().max(1000).default(""),
      url: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]).default(""),
    })
    .strict(),
  z
    .object({
      action: z.literal("remove-work"),
      workspaceId: z.string().min(1).max(100),
      id: z.string().min(1).max(100),
    })
    .strict(),
]);

const positive = ["INTERESTED", "MORE_INFORMATION", "PRICING", "MEETING_REQUESTED"];
/** Milestones worth showing; routine sends and inbox syncs are summed up in the numbers instead. */
const milestones: Record<string, string> = {
  ORGANIZATION_CREATED: "Client added",
  SUBSCRIPTION_UPDATED: "Plan updated",
  ANALYZE_WEBSITE: "Website analysed",
  LEADS_RESEARCHED: "Leads researched",
  TEMPLATE_SAVED: "Email written",
  CAMPAIGN_SAVED: "Campaign set up",
  OUTREACH_SAVE: "Outreach settings updated",
  OUTREACH_START: "Outreach started",
  OUTREACH_PAUSE: "Outreach paused",
  MAILBOX_CONNECTED: "Sending inbox connected",
  MAILBOX_CONFIGURE: "Sending inbox set up",
  MAILBOX_ENABLE: "Sending inbox switched on",
  SENDING_DOMAIN_ADDED: "Sending address approved",
  MAIL_REPLY: "A business replied",
  CLIENT_LOGIN_CREATED: "Client portal login created",
  WORK_LOGGED: "Work logged",
};

async function deskUser() {
  const user = await currentUser();
  if (!user.agencyAdmin && user.staffRole !== "CALLER")
    throw new HttpError(403, "A call desk account is required.");
  return user;
}

const shortDate = (value: Date | string) =>
  new Date(value).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    timeZone: "Africa/Johannesburg",
  });

export async function deskClients() {
  const user = await deskUser();
  const organizations = await controlDb.platformOrganization.findMany({
    where: {
      onboardingStatus: { notIn: ["AGENCY", "DEMO"] },
      workspace: { status: "ACTIVE" },
    },
    select: {
      workspaceId: true,
      websiteUrl: true,
      profile: true,
      outreach: true,
      workLog: true,
      profileApprovedAt: true,
      createdAt: true,
      workspace: { select: { name: true } },
      subscription: { select: { status: true, periodEnd: true, plan: { select: { name: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  const ids = organizations.map((row) => row.workspaceId);
  if (!ids.length) return { clients: [] };
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const [counts, laneSends, activity, setups] = await Promise.all([
    controlDb.$queryRaw<
      {
        workspaceId: string;
        leads: number;
        found: number;
        sent: number;
        sentWeek: number;
        lastSentAt: Date | null;
        replies: number;
        positive: number;
        mailboxes: number;
        liveMailboxes: number;
      }[]
    >`
      SELECT o."workspaceId",
       (SELECT count(*)::int FROM "PlatformLead" l WHERE l."workspaceId"=o."workspaceId" AND l.status<>'ARCHIVED') leads,
       (SELECT count(*)::int FROM "PlatformLead" l WHERE l."workspaceId"=o."workspaceId" AND l.status<>'ARCHIVED' AND l."sourceKind"<>'MANUAL') found,
       (SELECT count(*)::int FROM "PlatformMailMessage" m WHERE m."workspaceId"=o."workspaceId" AND m.direction='OUTBOUND' AND m.status='ACCEPTED') sent,
       (SELECT count(*)::int FROM "PlatformMailMessage" m WHERE m."workspaceId"=o."workspaceId" AND m.direction='OUTBOUND' AND m.status='ACCEPTED' AND m."createdAt">=${weekAgo}) "sentWeek",
       (SELECT max(m."createdAt") FROM "PlatformMailMessage" m WHERE m."workspaceId"=o."workspaceId" AND m.direction='OUTBOUND' AND m.status='ACCEPTED') "lastSentAt",
       (SELECT count(*)::int FROM "PlatformMailMessage" m WHERE m."workspaceId"=o."workspaceId" AND m.direction='INBOUND') replies,
       (SELECT count(*)::int FROM "PlatformMailMessage" m WHERE m."workspaceId"=o."workspaceId" AND m.direction='INBOUND' AND m.classification = ANY(${positive}::text[])) positive,
       (SELECT count(*)::int FROM "PlatformMailbox" b WHERE b."workspaceId"=o."workspaceId") mailboxes,
       (SELECT count(*)::int FROM "PlatformMailbox" b WHERE b."workspaceId"=o."workspaceId" AND b.status='LIVE_ENABLED') "liveMailboxes"
      FROM "PlatformOrganization" o WHERE o."workspaceId" = ANY(${ids}::text[])`,
    controlDb.platformMailMessage.groupBy({
      by: ["workspaceId", "campaignId"],
      where: { workspaceId: { in: ids }, direction: "OUTBOUND", status: "ACCEPTED" },
      _count: { _all: true },
    }),
    controlDb.platformActivity.findMany({
      where: { workspaceId: { in: ids }, kind: { in: Object.keys(milestones) } },
      select: { workspaceId: true, kind: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 400,
    }),
    Promise.all(ids.map((id) => setupStatus(id, controlDb))),
  ]);
  const now = new Date();
  return {
    clients: organizations.map((row, index) => {
      const profile = (row.profile && typeof row.profile === "object" ? row.profile : {}) as Record<string, unknown>;
      const said = (key: string) => (typeof profile[key] === "string" ? String(profile[key]).slice(0, 300) : "");
      const stats = counts.find((item) => item.workspaceId === row.workspaceId);
      const settings = outreachSettings(row.outreach);
      const lanes = lanesOf(settings);
      const setup = setups[index];
      const subscription = row.subscription;
      const planLive =
        !!subscription &&
        ["TRIAL", "ACTIVE"].includes(subscription.status) &&
        (!subscription.periodEnd || subscription.periodEnd > now);
      const reps = [...new Set(lanes.flatMap((lane) => (lane.replyTo.length ? lane.replyTo : settings.replyTo)))];
      const sending = settings.enabled && planLive && Number(stats?.liveMailboxes) > 0;
      const sentFor = (campaignId: string | null) =>
        campaignId
          ? laneSends.find((item) => item.workspaceId === row.workspaceId && item.campaignId === campaignId)?._count
              ._all || 0
          : 0;
      const doing: { title: string; detail: string; tone?: string }[] = [];
      if (sending) {
        for (const lane of lanes)
          doing.push({
            title: `Emailing ${lane.niches.length ? lane.niches.join(", ") : "their buyers"}`,
            detail: `${lane.areas.length ? lane.areas.join(", ") : "All of South Africa"} · ${sentFor(lane.campaignId)} sent so far · campaign “${lane.name}”`,
          });
        doing.push({
          title: "Finding new businesses to email",
          detail: settings.lastFind
            ? `Last search: ${settings.lastFind.niche} in ${settings.lastFind.area}, ${shortDate(settings.lastFind.at)} · ${settings.lastFind.added} added`
            : "The autopilot searches public business listings and checks every address.",
        });
        if (reps.length)
          doing.push({
            title: "Passing interested replies to their sales team",
            detail: user.agencyAdmin
              ? `Replies go to ${reps.join(", ")}.`
              : `Replies go straight to ${reps.length} of their sales ${reps.length === 1 ? "rep" : "reps"}.`,
          });
      } else if (settings.enabled && !planLive)
        doing.push({
          title: "Outreach is on hold",
          detail: subscription?.periodEnd
            ? `Their plan ended ${shortDate(subscription.periodEnd)}. Sending resumes once it is renewed.`
            : "Sending resumes once their plan is active.",
          tone: "warn",
        });
      else if (setup.done < setup.total) {
        const next = setup.steps.find((step) => !step.done);
        doing.push({
          title: `Setting up their outreach · step ${setup.done + 1} of ${setup.total}`,
          detail: `Next: ${next?.label ?? "start outreach"}.`,
        });
      } else
        doing.push({ title: "Outreach is paused", detail: "Everything is set up; sending is switched off for now.", tone: "warn" });

      const built: { title: string; detail: string; url?: string }[] = [];
      for (const lane of lanes.filter((item) => item.subject.trim() && item.body.trim()))
        built.push({
          title: `Cold email “${lane.subject}”`,
          detail: `Campaign “${lane.name}” for ${lane.niches.join(", ") || "their buyers"}.`,
        });
      if (Number(stats?.found) > 0)
        built.push({
          title: `Lead list of ${Number(stats?.found).toLocaleString("en-ZA")} businesses`,
          detail: "Found in public business listings and checked before anyone is emailed.",
        });
      if (Number(stats?.mailboxes) > 0)
        built.push({
          title: "Sending inbox connected",
          detail: `${stats?.liveMailboxes} of ${stats?.mailboxes} switched on, with a warm-up and a bounce safety stop.`,
        });
      if (row.profileApprovedAt)
        built.push({
          title: "Business profile researched",
          detail: [said("industry"), said("niche")].filter(Boolean).join(" · ") || "Who they sell to and what they offer.",
        });
      const log = workLog(row.workLog);
      return {
        workspaceId: row.workspaceId,
        name: row.workspace.name,
        websiteUrl: row.websiteUrl,
        industry: said("industry"),
        summary: said("niche") || said("products"),
        clientSince: row.createdAt,
        status: sending ? "SENDING" : settings.enabled && !planLive ? "ON_HOLD" : setup.done < setup.total ? "SETTING_UP" : "PAUSED",
        plan: subscription
          ? { name: subscription.plan.name, status: subscription.status, periodEnd: subscription.periodEnd, live: planLive }
          : null,
        setup: {
          done: setup.done,
          total: setup.total,
          steps: setup.steps.map((step) => ({ id: step.id, label: step.label, done: step.done })),
        },
        results: {
          leads: Number(stats?.leads || 0),
          sent: Number(stats?.sent || 0),
          sentWeek: Number(stats?.sentWeek || 0),
          lastSentAt: stats?.lastSentAt ?? null,
          replies: Number(stats?.replies || 0),
          interested: Number(stats?.positive || 0),
        },
        doing: [...doing, ...log.filter((entry) => entry.kind === "DOING").map((entry) => ({ ...entry, manual: true }))],
        built: [...built, ...log.filter((entry) => entry.kind === "BUILT").map((entry) => ({ ...entry, manual: true }))],
        activity: activity
          .filter((item) => item.workspaceId === row.workspaceId)
          .slice(0, 8)
          .map((item) => ({ label: milestones[item.kind], at: item.createdAt })),
      };
    }),
    canEdit: user.agencyAdmin,
  };
}

export async function deskClientWork(raw: unknown) {
  const user = await deskUser();
  if (!user.agencyAdmin) throw new HttpError(403, "Only an administrator can change a client's work log.");
  await rateLimit(`desk-client-work:${user.id}`, 60, 15);
  const input = workInput.parse(raw);
  await controlDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"work-log:" + input.workspaceId}))`;
    const organization = await tx.platformOrganization.findFirst({
      where: { workspaceId: input.workspaceId, onboardingStatus: { notIn: ["AGENCY", "DEMO"] } },
      select: { workLog: true },
    });
    if (!organization) throw new HttpError(404, "Client not found.");
    const log = workLog(organization.workLog);
    const next =
      input.action === "add-work"
        ? [
            ...log,
            {
              id: randomUUID(),
              kind: input.kind,
              title: input.title,
              detail: input.detail,
              url: input.url,
              at: new Date().toISOString(),
              by: user.name,
            },
          ].slice(-100)
        : log.filter((entry) => entry.id !== input.id);
    await tx.platformOrganization.update({
      where: { workspaceId: input.workspaceId },
      data: { workLog: next },
      select: { workspaceId: true },
    });
    if (input.action === "add-work")
      await tx.platformActivity.create({
        data: {
          workspaceId: input.workspaceId,
          actorId: user.id,
          kind: "WORK_LOGGED",
          detail: `${input.kind === "BUILT" ? "Built" : "Doing"}: ${input.title}`.slice(0, 1000),
        },
      });
  });
  return { message: input.action === "add-work" ? "Added to the client's work log." : "Removed from the work log." };
}
