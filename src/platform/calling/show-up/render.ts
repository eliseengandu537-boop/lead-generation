// The five show-up emails as real email HTML (tables and inline styles, so Gmail, Outlook and
// phone mail apps show them like Tristan's templates) plus a plain-text copy.
import { hoursLeftLabel, type ShowUpStep } from "./schedule";
import {
  assetTypes,
  firstName,
  forBusiness,
  hooks,
  industries,
  showUpDetails,
  videoVersions,
  type ShowUpBooking,
  type ShowUpLead,
  type ShowUpSettings,
  type VideoVersion,
} from "./content";

export type LinkKind =
  | "asset"
  | "video"
  | "meet"
  | "reschedule"
  | "calendar"
  | "work"
  | "client"
  | "client-video"
  | "demo"
  | "site";

export type RenderInput = {
  step: ShowUpStep;
  lead: ShowUpLead;
  booking: ShowUpBooking;
  settings: ShowUpSettings;
  /** The booking page, used when the call has no reschedule link of its own. */
  rescheduleFallback: string;
  videoVersion?: VideoVersion | null;
  /** Public origin for images, e.g. https://crm.monettic.com */
  origin: string;
  /** When the email goes out (E5 says how many hours are left). */
  sendAt: Date;
  /** Wraps a link for click tracking; the preview passes links through unchanged. */
  link?: (kind: LinkKind, url: string) => string;
  /** The open-tracking image, when sending for real. */
  pixelUrl?: string;
  /** Shows "[missing: …]" in place of anything not filled in yet (preview only). */
  preview?: boolean;
};

const c = {
  page: "#061722",
  card: "#04283C",
  line: "#12405A",
  tile: "#073450",
  tileLine: "#15486A",
  gap: "#0B3A57",
  gapLine: "#1B5677",
  accent: "#8DEAFA",
  blue: "#419CDC",
  white: "#FFFFFF",
  body: "#B9CCD8",
  soft: "#DCE7EE",
  subtle: "#7F9AAB",
  ink: "#061722",
};
const fonts = {
  head: "Manrope,'Segoe UI',Arial,sans-serif",
  body: "'DM Sans','Segoe UI',Arial,sans-serif",
  mono: "'JetBrains Mono',Consolas,'Courier New',monospace",
};

const esc = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ]!,
  );
const sast = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    hourCycle: "h23",
    ...options,
  }).format(date);
/** "Thunder Brothers" → "TB", for a client without a logo image. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word))
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
const minutesText = (value: number) =>
  Number.isInteger(value) ? `${value}` : `${Math.floor(value)}½`;

/** A Google Calendar "add event" link for the call. */
function calendarLink(input: RenderInput, business: string) {
  const stamp = (date: Date) =>
    date
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const end = new Date(
    input.booking.startAt.getTime() + input.settings.callMinutes * 60_000,
  );
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${business}: call with ${input.settings.hostFirstName} (Monettic)`,
    dates: `${stamp(input.booking.startAt)}/${stamp(end)}`,
    details: `Join on Google Meet: ${input.booking.meetingUrl}`,
    location: input.booking.meetingUrl,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export function renderShowUp(input: RenderInput) {
  const { step, settings, booking } = input;
  const details = showUpDetails(booking.showUp);
  const missing = (what: string) => (input.preview ? `[missing: ${what}]` : "");
  const value = (actual: string | undefined, what: string) =>
    actual?.trim() || missing(what);
  const link = (kind: LinkKind, url: string) =>
    url ? (input.link ? input.link(kind, url) : url) : "#";
  const business = value(input.lead.company, "business name");
  const first = value(firstName(input.lead.name), "first name");
  const host = settings.hostFirstName;
  const day = sast(booking.startAt, { weekday: "long" });
  const date = sast(booking.startAt, { day: "numeric", month: "long" });
  const time = sast(booking.startAt, { hour: "2-digit", minute: "2-digit" });
  const minutes = settings.callMinutes;
  const meet = booking.meetingUrl || "";
  const reschedule = booking.rescheduleUrl || input.rescheduleFallback;
  const asset = details.assetType
    ? assetTypes[details.assetType].label
    : missing("asset type") || "asset";
  const version = input.videoVersion ?? null;

  // ---------- building blocks ----------
  const row = (inner: string, padding = "40px 40px 0") =>
    `<tr><td class="px" style="padding:${padding}">${inner}</td></tr>`;
  const label = (textValue: string, color = c.accent) =>
    `<div style="font-family:${fonts.mono};font-size:12px;letter-spacing:1.2px;color:${color};text-transform:uppercase;line-height:1.5">${esc(textValue)}</div>`;
  const h1 = (html: string) =>
    `<h1 class="h1" style="margin:14px 0 0;font-family:${fonts.head};font-weight:800;font-size:38px;line-height:1.12;letter-spacing:-0.5px;color:${c.white}">${html}</h1>`;
  const h2 = (html: string) =>
    `<h2 style="margin:6px 0 0;font-family:${fonts.head};font-weight:800;font-size:26px;line-height:1.2;color:${c.white}">${html}</h2>`;
  const para = (html: string, color = c.body, size = 17) =>
    `<p style="margin:16px 0 0;font-family:${fonts.body};font-size:${size}px;line-height:1.6;color:${color}">${html}</p>`;
  const accent = (html: string) =>
    `<span style="color:${c.accent}">${html}</span>`;
  const button = (
    kind: LinkKind,
    url: string,
    labelText: string,
    primary = true,
  ) =>
    `<a href="${esc(link(kind, url))}" style="display:inline-block;padding:${primary ? "14px 24px" : "13px 22px"};border-radius:999px;${
      primary
        ? `background:${c.white};color:${c.ink};font-weight:700`
        : `background:#0B1C26;border:1px solid #55636B;color:${c.white};font-weight:500`
    };font-family:${fonts.body};font-size:15px;text-decoration:none">${esc(labelText)}</a>`;
  const image = (kind: LinkKind, url: string, src: string, alt: string) =>
    `<a href="${esc(link(kind, url))}" style="text-decoration:none"><img src="${esc(src)}" width="520" alt="${esc(alt)}" style="display:block;width:100%;max-width:520px;height:auto;border:1px solid ${c.tileLine};border-radius:12px"></a>`;
  const icon = (
    name: string,
    size: number,
    style = "display:inline-block;vertical-align:middle",
  ) =>
    `<img src="${esc(`${input.origin}/email/icons/${name}.png`)}" width="${size}" height="${size}" alt="" style="${style};border:0">`;
  /** The picture slot when there is no screenshot or thumbnail: the template's panel, clickable. */
  const panel = (
    kind: LinkKind,
    url: string,
    iconName: string,
    title: string,
    line: string,
  ) =>
    `<a href="${esc(link(kind, url))}" style="display:block;text-decoration:none"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0D3348;border:1px solid ${c.gapLine};border-radius:12px"><tr><td align="center" style="padding:46px 20px 44px">${icon(
      iconName,
      iconName === "play" ? 60 : 40,
    )}<div style="margin-top:14px;font-family:${fonts.mono};font-size:12px;letter-spacing:1.2px;color:${c.accent};text-transform:uppercase">${esc(title)}</div><div style="margin-top:8px;font-family:${fonts.body};font-size:14px;line-height:1.5;color:${c.soft}">${esc(
      line,
    )}</div></td></tr></table></a>`;
  const box = (
    inner: string,
    background = c.tile,
    border = c.tileLine,
    padding = "20px",
  ) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${background};border:1px solid ${border};border-radius:12px"><tr><td style="padding:${padding}">${inner}</td></tr></table>`;
  const grid = (cells: string[]) => {
    const rows: string[] = [];
    for (let i = 0; i < cells.length; i += 2)
      rows.push(
        `<tr><td class="col" width="50%" valign="top" style="padding:0 6px 12px 0">${cells[i]}</td><td class="col" width="50%" valign="top" style="padding:0 0 12px 6px">${cells[i + 1] ?? ""}</td></tr>`,
      );
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join("")}</table>`;
  };
  /** Two tiles a row, the same height side by side and stacked on a phone. */
  const tiles = (cells: string[]) => {
    const cell = (inner: string) =>
      `<td class="tl" width="48.8%" valign="top" style="padding:18px;background:${c.tile};border:1px solid ${c.tileLine};border-radius:12px">${inner}</td>`;
    const rows: string[] = [];
    for (let i = 0; i < cells.length; i += 2)
      rows.push(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px"><tr>${cell(cells[i])}<td class="sp" width="2.4%" style="font-size:0;line-height:0">&nbsp;</td>${
          cells[i + 1]
            ? cell(cells[i + 1])
            : `<td class="sp" width="48.8%">&nbsp;</td>`
        }</tr></table>`,
      );
    return rows.join("");
  };
  const tile = (number: string, title: string, body: string) =>
    `<div style="font-family:${fonts.mono};font-size:11px;color:${c.blue}">${esc(number)}</div>` +
    `<div style="margin-top:8px;font-family:${fonts.head};font-weight:700;font-size:16px;line-height:1.35;color:${c.white}">${esc(title)}</div>` +
    `<div style="margin-top:6px;font-family:${fonts.body};font-size:14px;line-height:1.55;color:${c.body}">${esc(body)}</div>`;
  const numbered = (items: Array<[string, string?]>) =>
    items
      .map(
        ([title, body], index) =>
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${
            index < items.length - 1 ? `border-bottom:1px solid ${c.line};` : ""
          }"><tr><td width="34" valign="top" style="padding:16px 0 16px;font-family:${fonts.mono};font-size:13px;color:${c.blue}">0${index + 1}</td><td valign="top" style="padding:14px 0 16px">${
            body
              ? `<div style="font-family:${fonts.head};font-weight:700;font-size:17px;color:${c.white}">${esc(title)}</div><div style="margin-top:4px;font-family:${fonts.body};font-size:15px;line-height:1.55;color:${c.body}">${esc(body)}</div>`
              : `<div style="font-family:${fonts.body};font-size:16px;line-height:1.6;color:${c.soft}">${esc(title)}</div>`
          }</td></tr></table>`,
      )
      .join("");
  const callCard = (when: "tomorrow" | "today") =>
    box(
      label(when === "today" ? "Your call · today" : "Your call · tomorrow") +
        `<div style="margin-top:6px;font-family:${fonts.head};font-weight:800;font-size:24px;color:${c.white}">${esc(
          when === "today" ? `${time} SAST` : `${day} at ${time} SAST`,
        )}</div>` +
        `<div style="margin-top:6px;font-family:${fonts.body};font-size:15px;color:${c.body}">With ${esc(settings.hostName)} · Google Meet · ${minutes} min</div>` +
        `<div style="margin-top:18px">${button("meet", meet, "Join on Google Meet", when === "today")}<span class="brk">&nbsp;&nbsp;</span><span style="font-family:${fonts.body};font-size:14px;color:${c.body}">Can't make it? <a href="${esc(
          link("reschedule", reschedule),
        )}" style="color:${c.accent}">Reschedule</a></span></div>`,
      c.page,
      c.line,
      "24px 28px",
    );
  const signOff = (opening: string) =>
    (opening
      ? `<div style="font-family:${fonts.body};font-size:16px;color:${c.soft}">${esc(opening)}</div>`
      : "") +
    `<div style="margin-top:6px;font-family:${fonts.head};font-weight:800;font-size:22px;color:${c.white}">${esc(host)}</div>` +
    `<div style="margin-top:4px;font-family:${fonts.body};font-size:14px;color:${c.subtle}">${esc(settings.hostName)} · ${esc(settings.hostRole)}, Monettic</div>`;
  const footer = (kind: string) =>
    `<tr><td class="px" style="padding:24px 40px;background:${c.page};border-top:1px solid ${c.line};border-radius:0 0 13px 13px;font-family:${fonts.body};font-size:12px;line-height:1.5;color:${c.subtle}"><a href="${esc(
      link("site", "https://monettic.com"),
    )}" style="color:${c.accent}">monettic.com</a> · Growth systems for South African construction, trades and industrial businesses<br>You're getting this because you booked a call with Monettic. This is an automated ${kind}.</td></tr>`;
  const pill = (textValue: string, solid = false, before = "") =>
    `<span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${solid ? c.accent : "#0E3B52"};color:${
      solid ? c.card : c.accent
    };font-family:${fonts.mono};font-size:11px;letter-spacing:1px">${before}${esc(textValue)}</span>`;
  const header = (pillHtml: string) =>
    `<tr><td class="px" style="padding:24px 40px;border-bottom:1px solid ${c.line}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle"><img src="${esc(
      `${input.origin}/email/monettic-mark.png`,
    )}" width="34" height="28" alt="" style="display:inline-block;vertical-align:middle;border:0"><span style="vertical-align:middle;margin-left:10px;font-family:${fonts.head};font-weight:800;font-size:20px;letter-spacing:-0.4px;color:${c.white}">monettic</span></td><td align="right" valign="middle">${pillHtml}</td></tr></table></td></tr>`;

  // ---------- the five emails ----------
  let subject = "";
  let previewText = "";
  let body = "";
  let footerKind = "message";
  const text: string[] = [];
  const workList = details.industry ? industries[details.industry].work : [];
  const assetUrl = details.assetUrl || "";

  if (step === "E1") {
    subject = `Booked: ${day} at ${time}. We built something for ${business}`;
    previewText = `Two quick steps before your call with ${host}.`;
    footerKind = "confirmation";
    const calendly = booking.source === "CALENDLY";
    const stepCard = (number: string, title: string, bodyText: string) =>
      box(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="top" style="padding-right:16px"><div style="width:44px;padding:6px 0;border-radius:6px;background:${c.accent};color:${c.card};text-align:center;font-family:${fonts.mono};font-size:11px;line-height:1.3">STEP<br>${number}</div></td><td valign="top"><div style="font-family:${fonts.head};font-weight:700;font-size:18px;color:${c.white}">${esc(
          title,
        )}</div><div style="margin-top:4px;font-family:${fonts.body};font-size:15px;line-height:1.55;color:${c.body}">${esc(bodyText)}</div></td></tr></table>`,
      );
    const gap = value(
      details.hiddenGap ? forBusiness(details.hiddenGap, business) : "",
      "the one thing we spotted",
    );
    body =
      header(pill("✓ CALL BOOKED")) +
      row(
        label(`Important · before ${day} at ${time}`) +
          h1(`Your call is booked. Two steps to ${accent("lock it in.")}`) +
          para(
            `Hi ${esc(first)}, thanks for booking time with ${esc(host)}. We're excited to see how we can help ${esc(business)} win more work. Before you speak, take two minutes for this:`,
          ),
        "48px 40px 0",
      ) +
      row(
        stepCard(
          "01",
          "Open what we built for you",
          `A free ${asset} made for ${business}, ready before the call.`,
        ) +
          `<div style="height:12px"></div>` +
          stepCard(
            "02",
            calendly
              ? "Accept your calendar invite"
              : "Save the time in your calendar",
            calendly
              ? `It's in your inbox from Google Calendar. Accepting it holds your slot with ${host}.`
              : `Add the call to your calendar so the time is held for you and ${host}.`,
          ),
        "24px 40px 0",
      ) +
      row(
        label(`Step 01 · built for ${business}`) +
          `<div style="height:16px"></div>` +
          (details.assetImageUrl
            ? image(
                "asset",
                assetUrl,
                details.assetImageUrl,
                `Your free ${asset} for ${business}`,
              )
            : panel(
                "asset",
                assetUrl,
                "monitor",
                `Your free ${asset}`,
                `Made for ${business}. Open it before the call.`,
              )) +
          `<div style="height:16px"></div>` +
          button("asset", assetUrl, `Open your free ${asset} →`),
      ) +
      row(
        box(
          label("One thing we spotted") +
            `<h3 style="margin:14px 0 0;font-family:${fonts.head};font-weight:700;font-size:22px;line-height:1.3;color:${c.white}">${esc(gap)}</h3>` +
            para(
              `There's more behind this. ${esc(host)} will take you through it on the call.`,
              c.body,
              15,
            ) +
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;background:#052f45;border-radius:10px"><tr><td width="18" style="padding:14px 0 14px 16px">${icon("lock", 18, "display:block")}</td><td class="hide" width="165" style="padding:14px 0 14px 14px"><div style="width:165px;height:6px;border-radius:3px;background:#2A5E7C;font-size:0;line-height:0">&nbsp;</div><div style="width:125px;height:6px;margin-top:6px;border-radius:3px;background:#2A5E7C;font-size:0;line-height:0">&nbsp;</div></td><td class="wrap" align="right" style="padding:14px 14px 14px 8px;white-space:nowrap;font-family:${fonts.mono};font-size:11px;letter-spacing:1px;color:${c.soft}">FULL BREAKDOWN ON THE CALL</td></tr></table>`,
          c.gap,
          c.gapLine,
          "28px",
        ),
      ) +
      row(
        box(
          label("Step 02 · your call") +
            `<div style="margin-top:6px;font-family:${fonts.head};font-weight:800;font-size:28px;color:${c.white}">${esc(`${day}, ${date} at ${time} SAST`)}</div>` +
            `<div style="height:16px"></div>` +
            grid(
              [
                ["With", `${settings.hostName}, ${settings.hostRole}`],
                ["Where", "Google Meet"],
                ["Length", `${minutes} minutes`],
                ["For", business],
              ].map(
                ([name, detail]) =>
                  `<div style="font-family:${fonts.mono};font-size:11px;color:${c.subtle}">${esc(name.toUpperCase())}</div><div style="margin-top:2px;font-family:${fonts.body};font-size:15px;color:${c.white}">${esc(detail)}</div>`,
              ),
            ) +
            `<div style="margin-top:6px">${button("calendar", calendarLink(input, business), "Add to calendar")}<span class="brk">&nbsp;&nbsp;</span>${button("meet", meet, "Join on Google Meet", false)}</div>` +
            `<div style="margin-top:16px;font-family:${fonts.body};font-size:14px;color:${c.body}">Need a different time? <a href="${esc(link("reschedule", reschedule))}" style="color:${c.accent}">Reschedule here</a></div>`,
          c.page,
          c.line,
          "28px",
        ),
      ) +
      row(
        h2("Before your call") +
          `<div style="height:8px"></div>` +
          numbered([
            ["Join from a laptop in a quiet spot, camera on."],
            [
              "Have a rough idea of your numbers: where new work comes from, how many quotes you send a month and how many you win. Don't track them yet? Say so. That tells us a lot.",
            ],
            ["Bring whoever handles your quotes or sales, if you can."],
          ]),
        "48px 40px 0",
      ) +
      row(
        label("Questions") +
          h2(`Questions before ${accent("your call")}`) +
          `<div style="height:18px"></div>` +
          tiles([
            tile(
              "Q.01",
              "What happens on the call?",
              `${host} asks where your work comes from today and what's getting in the way. He'll also take you through what we built for ${business}. If we can help, he'll tell you how. If we can't, he'll tell you that too.`,
            ),
            tile(
              "Q.02",
              "Who will I speak to?",
              `${settings.hostName}, Monettic's ${settings.hostRole.toLowerCase()}. Not a call centre.`,
            ),
            ...settings.questions.map((item, index) =>
              tile(`Q.0${index + 3}`, item.q, forBusiness(item.a, business)),
            ),
          ]),
        "48px 40px 0",
      ) +
      row(
        label("Our work") +
          h2(`Work you can ${accent("check yourself")}`) +
          para(
            "Live sites we've built. Click through one before the call.",
            c.body,
            15,
          ) +
          `<div style="height:12px;border-bottom:1px solid ${c.line}"></div>` +
          (workList.length
            ? workList
                .map(
                  (project) =>
                    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px solid ${c.line}"><tr><td style="padding:16px 0"><a href="${esc(
                      link("work", project.url),
                    )}" style="text-decoration:none;color:${c.white}"><span style="font-family:${fonts.body};font-weight:700;font-size:16px;color:${c.white}">${esc(project.name)}</span><br><span style="font-family:${fonts.mono};font-size:11px;color:${c.subtle}">${esc(
                      project.industry.toUpperCase(),
                    )}</span></a></td><td align="right" style="padding:16px 0"><a href="${esc(link("work", project.url))}" style="font-family:${fonts.body};font-size:14px;color:${c.accent};text-decoration:none">Visit site →</a></td></tr></table>`,
                )
                .join("")
            : para(esc(missing("the lead's industry")), c.body, 15)),
        "48px 40px 0",
      ) +
      row(signOff(`Speak on ${day},`), "48px 40px 40px");
    text.push(
      `Hi ${first}, thanks for booking time with ${host}. We're excited to see how we can help ${business} win more work. Before you speak, take two minutes for this:`,
      ``,
      `STEP 01: Open what we built for you. A free ${asset} made for ${business}, ready before the call:`,
      link("asset", assetUrl),
      ``,
      `STEP 02: ${calendly ? `Accept your calendar invite. It's in your inbox from Google Calendar.` : `Save the time in your calendar:`}`,
      calendly ? "" : link("calendar", calendarLink(input, business)),
      ``,
      `ONE THING WE SPOTTED: ${gap}`,
      `There's more behind this. ${host} will take you through it on the call.`,
      ``,
      `YOUR CALL: ${day}, ${date} at ${time} SAST, ${minutes} minutes on Google Meet with ${settings.hostName}.`,
      `Join: ${link("meet", meet)}`,
      `Need a different time? ${link("reschedule", reschedule)}`,
      ``,
      `Work you can check yourself:`,
      ...workList.map(
        (project) =>
          `- ${project.name} (${project.industry}): ${link("work", project.url)}`,
      ),
      ``,
      `Speak on ${day},`,
    );
  }

  if (step === "E2") {
    const video = version ? settings.videos[version] : null;
    const videoMinutes = minutesText(video?.minutes ?? 2);
    const ideas = version ? videoVersions[version].ideas : [];
    subject = `A few ideas for ${business} before tomorrow`;
    previewText = `A short video from ${host}. Watch it over lunch.`;
    body =
      header(pill(`TOMORROW · ${time}`)) +
      row(
        label(`A short video from ${host}`) +
          h1(`We've been thinking about ${accent(`${esc(business)}.`)}`) +
          para(
            `Hi ${esc(first)}, ahead of tomorrow, ${esc(host)} recorded a short video on a few new ways we'd approach growth for a business like yours. It's ${videoMinutes} minutes. Watch it over lunch.`,
          ),
        "48px 40px 0",
      ) +
      row(
        (video?.thumbnailUrl
          ? image(
              "video",
              video.url,
              video.thumbnailUrl,
              `Watch ${host}'s video`,
            )
          : panel(
              "video",
              video?.url || "",
              "play",
              `A video from ${host}`,
              `${videoMinutes} minutes, made for businesses like ${business}.`,
            )) +
          `<div style="height:16px"></div>` +
          button(
            "video",
            video?.url || "",
            `Watch the video (${videoMinutes} min) →`,
          ),
        "32px 40px 0",
      ) +
      row(
        label("In the video") +
          h2(`What ${esc(host)} covers`) +
          `<div style="height:8px"></div>` +
          (ideas.length
            ? numbered(
                ideas.map(
                  ([title, line]) =>
                    [title, forBusiness(line, business)] as [string, string],
                ),
              )
            : para(esc(missing("E2 video version")), c.body, 15)),
        "48px 40px 0",
      ) +
      row(callCard("tomorrow")) +
      row(signOff("See you tomorrow,"), "48px 40px 40px");
    text.push(
      `Hi ${first}, ahead of tomorrow, ${host} recorded a short video on a few new ways we'd approach growth for a business like yours. It's ${videoMinutes} minutes. Watch it over lunch:`,
      link("video", video?.url || ""),
      ``,
      `What ${host} covers:`,
      ...ideas.map(
        ([title, line], index) =>
          `0${index + 1} ${title}. ${forBusiness(line, business)}`,
      ),
      ``,
      `YOUR CALL TOMORROW: ${day} at ${time} SAST, with ${settings.hostName} on Google Meet, ${minutes} min.`,
      `Join: ${link("meet", meet)}`,
      `Can't make it? ${link("reschedule", reschedule)}`,
      ``,
      `See you tomorrow,`,
    );
  }

  if (step === "E3") {
    subject = "Who you're speaking to tomorrow";
    previewText = "Who we've worked with, and what we did for them.";
    const offer: Array<[string, string]> = [
      [
        "We find your buyers",
        "The businesses that buy from you, and reach out with permission-first email and LinkedIn.",
      ],
      ["We get you found", "On Google, and named in AI answers like ChatGPT."],
      [
        "We catch every enquiry",
        "A free website that catches every call, WhatsApp and quote request.",
      ],
      [
        "One dashboard",
        "Tells your team who to call today, why, and what to say.",
      ],
    ];
    const clientVideo = settings.clientVideo;
    const demo = settings.demo;
    body =
      header(pill(`TOMORROW · ${time}`)) +
      row(
        label("About Monettic") +
          h1(`Who you're ${accent("speaking to")} tomorrow.`) +
          para(
            `Hi ${esc(first)}, before you give us your time, here's who we are, who we've done this for, and what it looks like.`,
          ),
        "48px 40px 0",
      ) +
      row(
        tiles(
          offer.map(([title, line], index) =>
            tile(`0${index + 1}`, title, line),
          ),
        ),
        "32px 40px 0",
      ) +
      (clientVideo.url
        ? row(
            label("In their words") +
              h2(`Hear it from ${accent("a client")}`) +
              `<div style="height:16px"></div>` +
              (clientVideo.thumbnailUrl
                ? image(
                    "client-video",
                    clientVideo.url,
                    clientVideo.thumbnailUrl,
                    "Watch the client video",
                  )
                : panel(
                    "client-video",
                    clientVideo.url,
                    "play",
                    "A client, on video",
                    "What changed for their business.",
                  )) +
              `<div style="height:12px"></div>` +
              (clientVideo.caption
                ? para(esc(clientVideo.caption), c.body, 15) +
                  `<div style="height:12px"></div>`
                : "") +
              button("client-video", clientVideo.url, "Watch the video →"),
          )
        : "") +
      row(
        label("Who we've worked with") +
          `<div style="height:12px"></div>` +
          settings.clients
            .map(
              (client) =>
                box(
                  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${
                    client.logoUrl
                      ? `<td width="68" valign="top"><img src="${esc(client.logoUrl)}" width="52" height="52" alt="" style="display:block;border-radius:10px;border:0"></td>`
                      : `<td width="68" valign="top"><div style="width:50px;height:50px;border:1px solid ${c.gapLine};border-radius:10px;text-align:center;font-family:${fonts.mono};font-size:14px;line-height:50px;color:${c.accent}">${esc(initials(client.name))}</div></td>`
                  }<td valign="top"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="stack" style="font-family:${fonts.head};font-weight:700;font-size:17px;color:${c.white}">${esc(
                    client.name,
                  )}</td><td class="stack" align="right" style="font-family:${fonts.mono};font-size:11px;color:${c.subtle}">${esc(client.industry.toUpperCase())}</td></tr></table>` +
                    `<div style="margin-top:6px;font-family:${fonts.body};font-size:14px;line-height:1.55;color:${c.body}"><span style="color:${c.white}">What we did:</span> ${esc(client.did)}</div>` +
                    `<div style="margin-top:4px;font-family:${fonts.body};font-size:14px;line-height:1.55;color:${c.body}"><span style="color:${c.white}">Result:</span> ${
                      client.url
                        ? `<a href="${esc(link("client", client.url))}" style="color:${c.accent}">${esc(client.result)}</a>`
                        : esc(client.result)
                    }</div></td></tr></table>`,
                ) + `<div style="height:12px"></div>`,
            )
            .join(""),
      ) +
      (demo.url
        ? row(
            label("Quick demo") +
              h2("See what it looks like") +
              `<div style="height:16px"></div>` +
              (demo.thumbnailUrl
                ? image(
                    "demo",
                    demo.url,
                    demo.thumbnailUrl,
                    "The Monettic dashboard",
                  )
                : panel(
                    "demo",
                    demo.url,
                    "dashboard",
                    "The lead dashboard",
                    "Who to call today, why, and what to say.",
                  )) +
              `<div style="height:16px"></div>` +
              button(
                "demo",
                demo.url,
                `Watch the ${demo.seconds}-second demo →`,
              ),
            "36px 40px 0",
          )
        : "") +
      row(callCard("tomorrow")) +
      row(signOff("See you tomorrow,"), "48px 40px 40px");
    text.push(
      `Hi ${first}, before you give us your time, here's who we are, who we've done this for, and what it looks like.`,
      ``,
      ...offer.map(([title, line], index) => `0${index + 1} ${title}: ${line}`),
      ``,
      ...(clientVideo.url
        ? [
            `Hear it from a client: ${link("client-video", clientVideo.url)}`,
            ``,
          ]
        : []),
      `Who we've worked with:`,
      ...settings.clients.map(
        (client) =>
          `- ${client.name} (${client.industry}). What we did: ${client.did}. Result: ${client.result}${client.url ? ` ${link("client", client.url)}` : ""}`,
      ),
      ``,
      ...(demo.url
        ? [
            `See what it looks like (${demo.seconds}-second demo): ${link("demo", demo.url)}`,
            ``,
          ]
        : []),
      `YOUR CALL TOMORROW: ${day} at ${time} SAST, with ${settings.hostName} on Google Meet, ${minutes} min.`,
      `Join: ${link("meet", meet)}`,
      `Can't make it? ${link("reschedule", reschedule)}`,
      ``,
      `See you tomorrow,`,
    );
  }

  if (step === "E4") {
    const hook = forBusiness(hooks[details.hook ?? "DEFAULT"], business);
    const morning = Number(sast(input.sendAt, { hour: "2-digit" })) < 12;
    const hookHtml = esc(hook).replace(esc(business), accent(esc(business)));
    subject = `Today at ${time}: what we put on the line for ${business}`;
    previewText = `Our guarantee, and the ${asset} we built for you.`;
    body =
      header(pill(`TODAY · ${time}`, true)) +
      row(
        label(`Your call is today at ${time}`) +
          h1(hookHtml) +
          para(
            `${morning ? "Morning" : "Hi"} ${esc(first)}. Before you speak to ${esc(host)} today, here's what we do, and what we put on the line when we do it.`,
          ),
        "48px 40px 0",
      ) +
      row(
        label("What you get") +
          h2(
            `Conversations with buyers. ${accent("The website comes free.")}`,
          ) +
          `<div style="height:8px"></div>` +
          numbered([
            [
              "We find the businesses that buy from you",
              "And reach out to them with permission-first email and LinkedIn messages.",
            ],
            [
              "We get you found",
              "On Google, and named in AI answers like ChatGPT.",
            ],
            [
              "Every lead lands in one dashboard",
              "It tells your team who to call today, why, and what to say. Every week we report what turned into quotes and won jobs.",
            ],
          ]),
        "36px 40px 0",
      ) +
      row(
        box(
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-right:8px">${icon("shield", 18, "display:block")}</td><td>${label("Our guarantee", "#1F7FC4")}</td></tr></table>` +
            `<div style="margin-top:10px;font-family:${fonts.head};font-weight:800;font-size:24px;line-height:1.25;color:${c.ink}">${esc(settings.guaranteeLine)}</div>` +
            `<p style="margin:12px 0 0;font-family:${fonts.body};font-size:15px;line-height:1.6;color:#3C5566">${esc(settings.guaranteeTerms)}</p>`,
          c.white,
          c.white,
          "26px 28px",
        ),
      ) +
      row(
        label("Already built for you") +
          `<div style="height:14px"></div>` +
          box(
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="thumb" width="168" valign="top" style="width:168px;padding-right:18px">${
              details.assetImageUrl
                ? image(
                    "asset",
                    assetUrl,
                    details.assetImageUrl,
                    `Your free ${asset}`,
                  )
                : `<a href="${esc(link("asset", assetUrl))}" style="display:block;text-decoration:none"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0D3348;border:1px solid ${c.gapLine};border-radius:10px"><tr><td align="center" style="padding:30px 10px">${icon("monitor", 40)}</td></tr></table></a>`
            }</td><td class="stack" valign="top">` +
              `<div style="font-family:${fonts.head};font-weight:700;font-size:18px;color:${c.white}">Your free ${esc(asset)}</div>` +
              `<div style="margin-top:6px;font-family:${fonts.body};font-size:14px;line-height:1.55;color:${c.body}">Built for ${esc(business)} before the call. ${esc(host)} takes you through it today.</div>` +
              `<div style="margin-top:10px"><a href="${esc(link("asset", assetUrl))}" style="font-family:${fonts.body};font-size:15px;color:${c.accent}">Open it again →</a></div></td></tr></table>`,
          ),
      ) +
      row(callCard("today")) +
      row(signOff(`See you at ${time},`), "48px 40px 40px");
    text.push(
      hook,
      ``,
      `${morning ? "Morning" : "Hi"} ${first}. Before you speak to ${host} today, here's what we do, and what we put on the line when we do it.`,
      ``,
      `What you get: conversations with buyers. The website comes free.`,
      `01 We find the businesses that buy from you, and reach out to them with permission-first email and LinkedIn messages.`,
      `02 We get you found on Google, and named in AI answers like ChatGPT.`,
      `03 Every lead lands in one dashboard. Every week we report what turned into quotes and won jobs.`,
      ``,
      `OUR GUARANTEE: ${settings.guaranteeLine}`,
      settings.guaranteeTerms,
      ``,
      `Your free ${asset}, built for ${business}: ${link("asset", assetUrl)}`,
      ``,
      `YOUR CALL TODAY: ${time} SAST, with ${settings.hostName} on Google Meet, ${minutes} min.`,
      `Join: ${link("meet", meet)}`,
      `Can't make it? ${link("reschedule", reschedule)}`,
      ``,
      `See you at ${time},`,
    );
  }

  if (step === "E5") {
    const left = hoursLeftLabel(booking.startAt, input.sendAt);
    const big = value(details.findingBig, "big number");
    const sentence = value(
      details.findingSentence
        ? forBusiness(details.findingSentence, business)
        : "",
      "finding sentence",
    );
    footerKind = "reminder";
    subject = `In ${left}: ${value(details.findingSubject, "E5 subject reason")}`;
    previewText = `Your link for ${time} is inside.`;
    const info = (name: string, detail: string) =>
      `<td class="colp" valign="top" style="padding:16px 20px"><div style="font-family:${fonts.mono};font-size:11px;color:${c.subtle}">${esc(name)}</div><div style="margin-top:2px;font-family:${fonts.body};font-size:15px;color:${c.white}">${esc(detail)}</div></td>`;
    body =
      header(
        pill(
          `IN ${left.toUpperCase()}`,
          true,
          icon(
            "clock",
            14,
            "display:inline-block;vertical-align:-3px;margin-right:7px",
          ),
        ),
      ) +
      row(
        label(`Today · ${time} SAST`) +
          h1(
            `${esc(first)}, your call with ${esc(host)} is in ${accent(`${esc(left)}.`)}`,
          ),
        "48px 40px 0",
      ) +
      row(
        box(
          label(`What we found for ${business}`) +
            `<div style="margin-top:8px;font-family:${fonts.head};font-weight:800;font-size:64px;line-height:1.05;letter-spacing:-1px;color:${c.accent}">${esc(big)}</div>` +
            `<div style="margin-top:10px;font-family:${fonts.head};font-weight:700;font-size:21px;line-height:1.4;color:${c.white}">${esc(sentence)}</div>`,
          c.gap,
          c.gapLine,
          "28px 30px",
        ),
        "32px 40px 0",
      ) +
      row(
        `<a href="${esc(link("meet", meet))}" style="display:block;padding:18px 24px;border-radius:999px;background:${c.white};color:${c.ink};text-align:center;font-family:${fonts.head};font-weight:700;font-size:18px;text-decoration:none">${icon("camera", 22, "display:inline-block;vertical-align:-5px")}&nbsp;&nbsp;Join the call at ${esc(time)}</a>` +
          `<div style="margin-top:12px;text-align:center;font-family:${fonts.body};font-size:14px;color:${c.body}">Or paste this link: <span style="font-family:${fonts.mono};color:${c.white}">${esc(meet.replace(/^https:\/\//, ""))}</span></div>`,
        "28px 40px 0",
      ) +
      row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.page};border:1px solid ${c.line};border-radius:12px"><tr>${info("WITH", settings.hostName)}${info("TIME", `${time} SAST`)}${info("LENGTH", `${minutes} min`)}</tr></table>` +
          para(
            `Something came up? <a href="${esc(link("reschedule", reschedule))}" style="color:${c.accent}">Pick a new time here</a> and we'll keep the walkthrough ready for you.`,
            c.body,
            15,
          ),
        "28px 40px 0",
      ) +
      row(signOff(""), "36px 40px 40px");
    text.push(
      `${first}, your call with ${host} is in ${left}.`,
      ``,
      `What we found for ${business}: ${big}. ${sentence}`,
      ``,
      `Join the call at ${time}: ${link("meet", meet)}`,
      `With ${settings.hostName} · ${time} SAST · ${minutes} min`,
      ``,
      `Something came up? Pick a new time here and we'll keep the walkthrough ready for you: ${link("reschedule", reschedule)}`,
      ``,
    );
  }

  text.push(
    host,
    `${settings.hostName} · ${settings.hostRole}, Monettic`,
    ``,
    `monettic.com · Growth systems for South African construction, trades and industrial businesses`,
    `You're getting this because you booked a call with Monettic. This is an automated ${footerKind}.`,
  );

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title><link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&amp;family=JetBrains+Mono:wght@400;500&amp;family=Manrope:wght@600;700;800&amp;display=swap" rel="stylesheet"><style>body{margin:0;padding:0;background:${c.page}}a{color:${c.accent}}@media (max-width:620px){.card{width:100%!important}.px{padding-left:22px!important;padding-right:22px!important}.h1{font-size:30px!important}.col{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important}.tl,.stack{display:block!important;width:auto!important;text-align:left!important}.sp{display:block!important;width:100%!important;height:12px!important}.thumb{display:block!important;width:100%!important;max-width:220px;padding:0 0 14px!important}.hide{display:none!important}.wrap{white-space:normal!important}.brk{display:block!important;height:12px!important;font-size:0!important;line-height:0!important}.colp{display:block!important;width:auto!important;padding:10px 20px!important}}</style></head><body style="margin:0;padding:0;background:${c.page}"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${c.page}">${esc(previewText)}${"&#847;&zwnj;&nbsp;".repeat(40)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.page}"><tr><td align="center" style="padding:28px 12px"><table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${c.card};border:1px solid ${c.line};border-radius:14px">${body}${footer(footerKind)}</table>${
    input.pixelUrl
      ? `<img src="${esc(input.pixelUrl)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`
      : ""
  }</td></tr></table></body></html>`;
  return {
    subject: subject.replace(/[\r\n]+/g, " ").trim(),
    preview: previewText,
    html,
    text: text
      .filter((line, index, all) => !(line === "" && all[index - 1] === ""))
      .join("\n"),
  };
}
