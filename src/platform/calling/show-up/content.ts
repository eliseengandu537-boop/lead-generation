// What goes into the show-up emails: the desk's settings, the details written per lead, and the
// fixed copy from Tristan's templates and Cristiano's content notes (week of 7 Dec 2026).
// Nothing here may be invented: results, quotes and numbers come from the notes or from the team.
import { z } from "zod";
import type { ShowUpStep } from "./schedule";

const text = (max: number) => z.string().trim().max(max).default("");
const link = z
  .string()
  .trim()
  .max(500)
  .refine((value) => !value || /^https:\/\/[^\s<>"']+$/i.test(value), "Use a full https:// link")
  .default("");

const videoSchema = z.object({ url: link, thumbnailUrl: link, minutes: z.number().min(0.5).max(10).default(2) });
const clientSchema = z.object({
  name: text(80),
  industry: text(60),
  did: text(160),
  result: text(220),
  url: link,
  logoUrl: link,
});

export const showUpSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  /** Calls booked before this moment only get emails when someone starts them by hand. */
  enabledAt: z.string().nullable().default(null),
  senderEmail: z.string().trim().max(200).default(""),
  senderName: text(80).transform((value) => value || "Tristan from Monettic"),
  hostName: text(80).transform((value) => value || "Tristan De Araujo"),
  hostFirstName: text(40).transform((value) => value || "Tristan"),
  hostRole: text(60).transform((value) => value || "Founder"),
  /** The discovery call is 20 to 30 minutes; the notes use 25 until Tristan confirms. */
  callMinutes: z.number().int().min(10).max(120).default(25),
  testEmail: z.string().trim().max(200).default(""),
  videos: z
    .object({ A: videoSchema.prefault({}), B: videoSchema.prefault({}), C: videoSchema.prefault({}) })
    .prefault({}),
  clientVideo: z.object({ url: link, thumbnailUrl: link, caption: text(160) }).prefault({}),
  demo: z.object({ url: link, thumbnailUrl: link, seconds: z.number().int().min(10).max(600).default(60) }).prefault({}),
  clients: z.array(clientSchema).max(3).default([]),
  guaranteeLine: text(200),
  guaranteeTerms: text(900),
  questions: z.array(z.object({ q: text(90), a: text(320) })).max(2).default([]),
});
export type ShowUpSettings = z.infer<typeof showUpSettingsSchema>;

/** The proof, guarantee and questions from the content notes, used until the team edits them. */
export const showUpDefaults = {
  clients: [
    {
      name: "Auto parts supplier",
      industry: "Automotive parts",
      did: "SEO and AEO so buyers could find them on Google and ChatGPT",
      result: "About 2 weeks in, 8 buyers made contact through the website form in roughly 10 days, and 6 placed orders",
      url: "",
      logoUrl: "",
    },
    {
      name: "Thunder Brothers",
      industry: "Car care and detailing",
      did: "Built their website",
      result: "Live site you can visit.",
      url: "https://thunderbrothers.co.za/",
      logoUrl: "",
    },
    {
      name: "Ngenzeni Enterprise",
      industry: "Construction and renovations",
      did: "Built their website",
      result: "Live site you can visit.",
      url: "https://www.ngenzeni.co.za/",
      logoUrl: "",
    },
  ],
  guaranteeLine: "Qualified buyers contact you every month, or we keep working at no charge until they do.",
  guaranteeTerms:
    "Month one is setup. From month two, if a month ends with fewer qualified enquiries than we agreed, we keep working at no extra charge until we reach it. A qualified enquiry is a call, WhatsApp or website form from someone who buys what you sell and can place an order. We promise enquiries, not rankings or sales. Your team closes them, and we show you the numbers every week.",
  questions: [
    {
      q: "Is this a sales pitch?",
      a: "No. It's a conversation about your business. We'll tell you straight whether outreach will work for you, even if the answer is no.",
    },
    {
      q: "What does it cost?",
      a: "We don't publish a price list, because it depends on what your business needs. Tristan only talks price once he understands your numbers, and he gives one clear price, not a menu.",
    },
  ],
};

/** Stored settings with the content notes filled in where the team has not written its own. */
export function showUpSettings(stored: unknown): ShowUpSettings {
  const parsed = showUpSettingsSchema.safeParse(stored ?? {});
  const settings = parsed.success ? parsed.data : showUpSettingsSchema.parse({});
  return {
    ...settings,
    clients: settings.clients.length ? settings.clients : showUpDefaults.clients,
    guaranteeLine: settings.guaranteeLine || showUpDefaults.guaranteeLine,
    guaranteeTerms: settings.guaranteeTerms || showUpDefaults.guaranteeTerms,
    questions: settings.questions.length ? settings.questions : showUpDefaults.questions,
  };
}

export const assetTypes = {
  AUDIT: { label: "audit", pain: "Unsure: Google and ChatGPT visibility check" },
  WEBSITE: { label: "website", pain: "No website, or an old one: website mock-up" },
  CRM: { label: "CRM", pain: "Enquiries go cold, or everything lives in WhatsApp and Excel: dashboard or CRM screenshot" },
  LEADGEN: { label: "lead-gen visual", pain: "Work is quiet, or they live off referrals: scored list of their buyers" },
} as const;
export type AssetType = keyof typeof assetTypes;

export const hooks = {
  DEFAULT: "Qualified buyers contacting {business} every month, or we keep working free.",
  REFERRAL: "Stop living off referrals. Get buyers contacting {business} every month.",
  COLD: "Every enquiry answered, followed up, and tracked to a won job.",
} as const;
export type Hook = keyof typeof hooks;

const projects = {
  ngenzeni: { name: "Ngenzeni Enterprise", industry: "Construction & renovations", url: "https://www.ngenzeni.co.za/" },
  dg: { name: "DG Property", industry: "Commercial property", url: "https://dg-property.co.za/" },
  micro: { name: "MicroLogistics", industry: "Logistics & delivery", url: "https://micrologistics.co.za/" },
  dcb: { name: "DCB Spares", industry: "Automotive parts", url: "https://www.dcbspares.co.za/" },
  fedpump: { name: "Fedpump CC", industry: "Pumps & engineering", url: "https://www.fedpump.com/" },
  thunder: { name: "Thunder Brothers", industry: "Car care & detailing", url: "https://thunderbrothers.co.za/" },
};
/** The three closest projects from monettic.com/work, by the lead's industry. */
export const industries = {
  CONSTRUCTION: { label: "Construction, renovations", work: [projects.ngenzeni, projects.dg, projects.micro] },
  PARTS: { label: "Parts or trade suppliers", work: [projects.dcb, projects.fedpump, projects.thunder] },
  INDUSTRIAL: { label: "Industrial, pumps, mining services", work: [projects.fedpump, projects.micro, projects.dcb] },
  PROPERTY: { label: "Property", work: [projects.dg, projects.ngenzeni, projects.dcb] },
} as const;
export type Industry = keyof typeof industries;

/** E2's three video versions: the ideas listed must match the video the lead receives. */
export const videoVersions = {
  A: {
    title: "Be the business buyers find",
    ideas: [
      ["Show up when buyers search", "When someone searches for what {business} sells in your area, you could be one of the names they see."],
      ["Get named in AI answers", "Buyers now ask ChatGPT who to call. We'd work on getting {business} named there."],
      ["Turn your real jobs into proof", "Your finished work becomes the content that shows buyers you're the real thing."],
    ],
  },
  B: {
    title: "Go to your buyers",
    ideas: [
      ["A list of businesses that already buy what you sell", "We research the buyers in your area and score them for fit."],
      ["Permission-first outreach", "Personal emails and LinkedIn messages. You approve every message, and a \"no\" ends it."],
      ["Warm replies straight to your team", "Interested replies arrive sorted, with context, so {business} can pick up the phone."],
    ],
  },
  C: {
    title: "Stop enquiries going cold",
    ideas: [
      ["Call back within 15 minutes", "Website forms and replies go cold fast, so we set {business} up to answer while they're warm."],
      ["One screen: who to call today", "A dashboard that shows who, why, and what to say."],
      ["Track every enquiry to a won job", "A weekly report shows which enquiries became quotes and won work."],
    ],
  },
} as const;
export type VideoVersion = keyof typeof videoVersions;

/** Hidden-gap lines and E5 findings the team can start from. The [brackets] must be replaced. */
export const gapStarters = [
  "When we searched “[service] in [area]” on Google, {business} wasn't on the first page.",
  "When we asked ChatGPT who to call for [service] in [area], {business} wasn't named.",
  "On a phone, it takes [N] taps to get from your homepage to a way of contacting you.",
  "Your site has no WhatsApp button, so a buyer on a phone has to hunt for how to reach you.",
];
export const findingStarters = [
  { big: "0 of 5", sentence: "{business} was named in 0 of 5 AI answers for [service] in [area]. We've prepared a walkthrough of how we'd change that.", subject: "Missing from ChatGPT answers" },
  { big: "#[N]", sentence: "{business} ranks #[N] on Google for “[search]”. We've prepared a walkthrough of how we'd move that.", subject: "Where you rank on Google" },
  { big: "[N] taps", sentence: "It takes [N] taps to reach you on a phone. We've prepared a walkthrough of how we'd fix it.", subject: "Enquiries lost on mobile" },
  { big: "[N] of [M]", sentence: "[N] of your top [M] competitors show up for “[search]” and you don't. We've prepared a walkthrough of how we'd fix that.", subject: "Your competitors are showing up" },
];

export const showUpDetailsSchema = z.object({
  /** Set when someone starts the emails for a call booked before they were switched on. */
  started: z.boolean().optional(),
  industry: z.enum(Object.keys(industries) as [Industry, ...Industry[]]).optional(),
  assetType: z.enum(Object.keys(assetTypes) as [AssetType, ...AssetType[]]).optional(),
  assetUrl: link.optional(),
  assetImageUrl: link.optional(),
  hiddenGap: z.string().trim().max(240).optional(),
  hook: z.enum(Object.keys(hooks) as [Hook, ...Hook[]]).optional(),
  findingBig: z.string().trim().max(16).optional(),
  findingSentence: z.string().trim().max(260).optional(),
  findingSubject: z
    .string()
    .trim()
    .max(60)
    .refine((value) => value.split(/\s+/).filter(Boolean).length <= 6, "The E5 subject reason is 6 words or fewer")
    .optional(),
});
export type ShowUpDetails = z.infer<typeof showUpDetailsSchema>;
export function showUpDetails(stored: unknown): ShowUpDetails {
  const parsed = showUpDetailsSchema.safeParse(stored ?? {});
  return parsed.success ? parsed.data : {};
}

export type ShowUpLead = { name: string; company: string; email: string | null };
export type ShowUpBooking = {
  startAt: Date;
  endAt: Date;
  meetingUrl: string;
  rescheduleUrl: string;
  source: string;
  showUp: unknown;
};

export function firstName(name: string) {
  const first = name.trim().split(/\s+/)[0] || "";
  return first.length > 1 ? first[0].toUpperCase() + first.slice(1) : first;
}
const emailPattern = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i;

/**
 * What still has to be filled in before this email may go. An empty list means it can send.
 * `rescheduleFallback` is the desk's booking page, used when the call has no reschedule link.
 */
export function missingFor(
  step: ShowUpStep,
  lead: ShowUpLead,
  booking: ShowUpBooking,
  settings: ShowUpSettings,
  rescheduleFallback: string,
  videoVersion?: VideoVersion | null,
) {
  const details = showUpDetails(booking.showUp);
  const missing: string[] = [];
  if (!emailPattern.test((lead.email || "").trim())) missing.push("the lead's email address");
  if (!firstName(lead.name)) missing.push("the contact's first name");
  if (!lead.company.trim()) missing.push("the business name");
  if (!/^https:\/\//i.test(booking.meetingUrl)) missing.push("the Google Meet link");
  if (!/^https:\/\//i.test(booking.rescheduleUrl || rescheduleFallback)) missing.push("a reschedule link (the desk's Calendly page)");
  if (step === "E1") {
    if (!details.industry) missing.push("the lead's industry (picks the 3 work links)");
    if (!details.assetType || !details.assetUrl) missing.push("the free asset and its link");
    if (!details.hiddenGap) missing.push("the “one thing we spotted” line");
  }
  if (step === "E2") {
    const versions = (["A", "B", "C"] as const).filter((version) => settings.videos[version].url);
    if (videoVersion ? !settings.videos[videoVersion].url : !versions.length)
      missing.push("Tristan's E2 videos (Show-up settings)");
  }
  if (step === "E4") {
    if (!details.assetType || !details.assetUrl) missing.push("the free asset and its link");
    if (!settings.guaranteeLine || !settings.guaranteeTerms) missing.push("the guarantee (Show-up settings)");
  }
  if (step === "E5") {
    if (!details.findingBig || !details.findingSentence || !details.findingSubject)
      missing.push("today's E5 finding: big number, sentence and subject");
  }
  const written = [details.hiddenGap, details.findingBig, details.findingSentence, details.findingSubject]
    .filter(Boolean)
    .join(" ");
  if (/\[[^\]]*\]/.test(written)) missing.push("a [bracket] that still needs the real value");
  if (!settings.senderEmail) missing.push("the sending inbox (Show-up settings)");
  return missing;
}

/** Fill {business} in fixed copy. */
export const forBusiness = (value: string, business: string) => value.replaceAll("{business}", business);
