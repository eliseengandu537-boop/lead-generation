"use client";
import { useState } from "react";
import {
  ArrowRight,
  CalendarCheck2,
  CalendarDays,
  Check,
  Clock3,
  Inbox,
  Mail,
  MessageCircle,
  Phone,
  PhoneMissed,
  Settings2,
  Sparkles,
  Undo2,
  UserCheck,
  UserX,
} from "lucide-react";
import { number, object, rows, text, type RecordValue } from "./data";
import { Empty } from "./primitives";
import { Panel } from "./admin-ui";
import { ShowUpStrip } from "./caller-show-up";

const zone = { timeZone: "Africa/Johannesburg" } as const;
const at = (value: unknown, options: Intl.DateTimeFormatOptions) =>
  new Date(String(value)).toLocaleString("en-ZA", { ...zone, ...options });
const time = (value: unknown) => at(value, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayLabel = (value: unknown) => {
  const key = (date: Date) => date.toLocaleDateString("en-CA", zone);
  const when = new Date(String(value));
  const today = new Date();
  if (key(when) === key(today)) return "Today";
  if (key(when) === key(new Date(today.getTime() + 86400000))) return "Tomorrow";
  if (key(when) === key(new Date(today.getTime() - 86400000))) return "Yesterday";
  return at(value, { weekday: "short", day: "numeric", month: "short" });
};
/** "in 3 h", "in 25 min", "2 h ago": how close a call is. */
function relative(value: unknown) {
  const minutes = Math.round((new Date(String(value)).getTime() - Date.now()) / 60000);
  const size = Math.abs(minutes);
  const span =
    size < 60 ? `${Math.max(1, size)} min` : size < 48 * 60 ? `${Math.round(size / 60)} h` : `${Math.round(size / 1440)} days`;
  return minutes >= 0 ? `in ${span}` : `${span} ago`;
}
const waitedDays = (value: unknown) => {
  const days = Math.floor((Date.now() - new Date(String(value)).getTime()) / 86400000);
  return days <= 0 ? "Today" : days === 1 ? "1 day" : `${days} days`;
};
/** A South African number in the digits-only form WhatsApp links need. */
function whatsappNumber(phone: unknown) {
  let digits = text(phone, "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) digits = "27" + digits.slice(1);
  if (digits.startsWith("00")) digits = digits.slice(2);
  return digits.length >= 9 ? digits : "";
}
const firstName = (value: unknown) => text(value, "").trim().split(/\s+/)[0] || "";

const reasons: Record<string, [string, string]> = {
  INTERESTED: ["Said yes · not booked", "is-interested"],
  REPLIED: ["Replied", "is-replied"],
  NEW: ["New lead · not called", "is-new"],
};

export function CallerToday({
  desk,
  callerName,
  calling,
  canCall,
  onCall,
  onBook,
  onConfirm,
  onHeld,
  onNoShow,
  onCallbacks,
  onFindLeads,
  isAdmin,
  showUpEnabled,
  onShowUpDetails,
  onShowUpStart,
  onShowUpSettings,
}: {
  desk: RecordValue;
  callerName: string;
  calling: boolean;
  canCall: (lead: RecordValue) => boolean;
  onCall: (lead: RecordValue) => void;
  onBook: (lead: RecordValue) => void;
  onConfirm: (booking: RecordValue, confirmed: boolean) => void;
  onHeld: (booking: RecordValue) => void;
  onNoShow: (booking: RecordValue) => void;
  onCallbacks: () => void;
  onFindLeads: () => void;
  isAdmin: boolean;
  showUpEnabled: boolean;
  onShowUpDetails: (booking: RecordValue) => void;
  onShowUpStart: (booking: RecordValue) => void;
  onShowUpSettings: () => void;
}) {
  const today = object(desk.today),
    targets = object(desk.targets),
    calendly = object(desk.calendly);
  const toConfirm = rows(desk.toConfirm),
    needsOutcome = rows(desk.needsOutcome),
    rebook = rows(desk.rebook),
    queue = rows(desk.queue),
    weekly = rows(desk.weekly);
  const unconfirmed = toConfirm.filter((row) => !row.confirmedAt).length;
  const [allNoShows, setAllNoShows] = useState(false);
  const shownRebook = allNoShows ? rebook : rebook.slice(0, 8);
  const me = firstName(callerName) || "the Monettic team";

  const tracker: [string, number, string, number | null, string?][] = [
    ["Dials", number(today.dials), "Calls you placed", number(targets.dialsPerDay) || null],
    ["Booked", number(today.booked), "Discovery calls booked", null],
    ["Conversations held", number(today.held), "Discovery calls that happened", null, "good"],
    ["No shows", number(today.noShows), "Booked but did not join", null, number(today.noShows) ? "bad" : undefined],
    ["Confirmed", number(today.confirmed), "Calls confirmed today", null],
    ["Spoke to", number(today.spokeTo), "Reached a person", number(targets.spokeToPerDay) || null],
    ["Callbacks set", number(today.callbacks), "Asked to call back", null],
  ];

  const contactLine = (lead: RecordValue) =>
    [text(lead.name, ""), text(lead.phone, ""), text(lead.email, "")].filter(Boolean).join(" · ");

  const messageLinks = (booking: RecordValue) => {
    const lead = object(booking.lead);
    const when = `${dayLabel(booking.startAt).toLowerCase() === "today" ? "today" : dayLabel(booking.startAt).toLowerCase() === "tomorrow" ? "tomorrow" : `on ${dayLabel(booking.startAt)}`} at ${time(booking.startAt)}`;
    const greeting = firstName(lead.name) ? `Hi ${firstName(lead.name)}` : "Hi";
    const note = `${greeting}, it's ${me} from Monettic. Just confirming our call ${when}. Does that still work for you?`;
    const phone = whatsappNumber(lead.phone);
    return (
      <>
        {phone && (
          <a
            className="button desk-icon-button"
            href={`https://wa.me/${phone}?text=${encodeURIComponent(note)}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Send a WhatsApp confirmation"
            aria-label={`WhatsApp ${text(lead.company)}`}
          >
            <MessageCircle size={16} />
          </a>
        )}
        {!!text(lead.phone, "") && (
          <a
            className="button desk-icon-button"
            href={`tel:${text(lead.phone).replace(/[^\d+]/g, "")}`}
            title="Phone to confirm"
            aria-label={`Phone ${text(lead.company)}`}
          >
            <Phone size={16} />
          </a>
        )}
        {!!text(lead.email, "") && (
          <a
            className="button desk-icon-button"
            href={`mailto:${text(lead.email)}?subject=${encodeURIComponent(`Confirming our call ${when}`)}&body=${encodeURIComponent(note)}`}
            title="Email a confirmation"
            aria-label={`Email ${text(lead.company)}`}
          >
            <Mail size={16} />
          </a>
        )}
      </>
    );
  };

  const calendlyNote =
    calendly.configured && !calendly.connected ? (
      <p className="desk-note is-warn">
        <CalendarDays size={14} aria-hidden="true" />
        {isAdmin
          ? "Calls booked in Calendly can't show here until Calendly is connected: Administration → Call centre → Automatic leads → Calendly access token."
          : "Calls booked in Calendly show here once your administrator connects Calendly to Monettic."}
      </p>
    ) : calendly.connected && calendly.error ? (
      <p className="desk-note is-warn">
        <CalendarDays size={14} aria-hidden="true" />
        {text(calendly.error)}
      </p>
    ) : null;

  return (
    <div className="desk-today">
      <Panel
        title="Daily tracker"
        detail="Today in South African time. It starts again at midnight."
        className="desk-tracker"
      >
        <ul className="desk-tracker-grid">
          {tracker.map(([name, value, hint, target, tone]) => (
            <li key={name} className={tone ? `is-${tone}` : ""}>
              <span>{name}</span>
              <strong>
                {value}
                {target ? <small> / {target}</small> : null}
              </strong>
              {target ? (
                <span
                  className="caller-progress"
                  role="progressbar"
                  aria-label={`${name} against today's target`}
                  aria-valuemin={0}
                  aria-valuemax={target}
                  aria-valuenow={Math.min(value, target)}
                >
                  <i style={{ width: `${Math.min(100, (value / target) * 100)}%` }} />
                </span>
              ) : (
                <small>{hint}</small>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <div className="desk-today-grid">
        <Panel
          title="To message · calls to confirm"
          detail="Discovery calls coming up. Message or phone each one, then mark it confirmed."
          action={
            <div className="desk-queue-head">
              {unconfirmed > 0 ? (
                <span className="desk-count is-warn">{unconfirmed} to confirm</span>
              ) : toConfirm.length ? (
                <span className="desk-count is-good">
                  <Check size={13} /> All confirmed
                </span>
              ) : null}
              {isAdmin && (
                <button
                  className="button desk-icon-button"
                  onClick={onShowUpSettings}
                  title="Show-up email settings"
                  aria-label="Show-up email settings"
                >
                  <Settings2 size={16} />
                </button>
              )}
            </div>
          }
          className="desk-confirm"
        >
          {calendlyNote}
          {toConfirm.length ? (
            <ul className="desk-bookings">
              {toConfirm.map((booking) => {
                const lead = object(booking.lead);
                const note = text(booking.notes, "") || text(lead.salesQualificationNotes, "") || text(lead.notes, "");
                return (
                  <li key={text(booking.id)} className={booking.confirmedAt ? "is-confirmed" : ""}>
                    <span className="desk-when">
                      <small>{dayLabel(booking.startAt)}</small>
                      <b>{time(booking.startAt)}</b>
                      <small>{relative(booking.startAt)}</small>
                    </span>
                    <div className="desk-booking-body">
                      <h3>{text(lead.company)}</h3>
                      <p className="desk-contact">{contactLine(lead) || "No contact details yet"}</p>
                      {!!note && <p className="desk-booking-note">{note}</p>}
                      <p className="desk-meta">
                        {booking.source === "CALENDLY" ? "Calendly" : "Booked on the desk"}
                        {text(booking.bookedBy, "") ? ` · by ${text(booking.bookedBy)}` : ""}
                        {booking.confirmedAt
                          ? ` · confirmed${text(booking.confirmedBy, "") ? ` by ${text(booking.confirmedBy)}` : ""}`
                          : ""}
                      </p>
                    </div>
                    <div className="desk-booking-actions">
                      {messageLinks(booking)}
                      {booking.confirmedAt ? (
                        <button
                          className="desk-confirmed"
                          title="Undo the confirmation"
                          onClick={() => onConfirm(booking, false)}
                        >
                          <Check size={15} /> Confirmed
                          <Undo2 size={13} className="desk-undo" aria-hidden="true" />
                        </button>
                      ) : (
                        <button className="primary" onClick={() => onConfirm(booking, true)}>
                          <CalendarCheck2 size={15} /> Mark confirmed
                        </button>
                      )}
                    </div>
                    {!!booking.showUp && (
                      <ShowUpStrip
                        state={object(booking.showUp)}
                        enabled={showUpEnabled}
                        onDetails={() => onShowUpDetails(booking)}
                        onStart={() => onShowUpStart(booking)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty
              icon={<CalendarDays size={24} strokeWidth={1.5} />}
              title="No discovery calls coming up"
              detail="Booked calls appear here with the prospect’s details, ready to confirm."
            />
          )}
          {needsOutcome.length > 0 && (
            <div className="desk-outcomes">
              <h3>Did they show?</h3>
              <ul>
                {needsOutcome.map((booking) => {
                  const lead = object(booking.lead);
                  return (
                    <li key={text(booking.id)}>
                      <div>
                        <b>{text(lead.company)}</b>
                        <p>
                          <Clock3 size={12} aria-hidden="true" />
                          {dayLabel(booking.startAt)} {time(booking.startAt)} · {relative(booking.startAt)}
                          {text(lead.name, "") ? ` · ${text(lead.name)}` : ""}
                        </p>
                      </div>
                      <div className="desk-outcome-buttons">
                        <button onClick={() => onHeld(booking)}>
                          <UserCheck size={15} /> Held
                        </button>
                        <button onClick={() => onNoShow(booking)}>
                          <UserX size={15} /> No show
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </Panel>

        <Panel
          title="No shows to rebook"
          detail="Booked in the last 30 days but didn’t join. Call or message them and find a new time."
          action={rebook.length ? <span className="desk-count is-bad">{rebook.length}</span> : null}
          className="desk-rebook"
        >
          {rebook.length ? (
            <ul className="desk-rebook-list">
              {shownRebook.map((booking) => {
                const lead = object(booking.lead);
                const phone = whatsappNumber(lead.phone);
                return (
                  <li key={text(booking.id)}>
                    <div>
                      <b>{text(lead.company)}</b>
                      <p>
                        <PhoneMissed size={12} aria-hidden="true" />
                        Missed {dayLabel(booking.startAt)} {time(booking.startAt)}
                        {text(lead.name, "") ? ` · ${text(lead.name)}` : ""}
                      </p>
                      {!!text(lead.phone, "") && <p className="desk-contact">{text(lead.phone)}</p>}
                    </div>
                    <div className="desk-rebook-actions">
                      {phone && (
                        <a
                          className="button desk-icon-button"
                          href={`https://wa.me/${phone}?text=${encodeURIComponent(
                            `${firstName(lead.name) ? `Hi ${firstName(lead.name)}` : "Hi"}, it's ${me} from Monettic. Sorry we missed each other on our call. Can we find a new time that suits you?`,
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="WhatsApp to rebook"
                          aria-label={`WhatsApp ${text(lead.company)}`}
                        >
                          <MessageCircle size={16} />
                        </a>
                      )}
                      <button disabled={calling || !canCall(lead)} onClick={() => onCall(lead)}>
                        <Phone size={15} /> Call
                      </button>
                      <button className="primary" onClick={() => onBook(lead)}>
                        <CalendarDays size={15} /> Rebook
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty
              icon={<UserCheck size={24} strokeWidth={1.5} />}
              title="Nobody to rebook"
              detail="Every no-show from the last 30 days has a new time or has been closed."
            />
          )}
          {rebook.length > 8 && (
            <button className="text-button desk-show-all" onClick={() => setAllNoShows(!allNoShows)}>
              {allNoShows ? "Show the 8 most recent" : `Show all ${rebook.length}`}
            </button>
          )}
        </Panel>
      </div>

      <Panel
        title="Call queue"
        detail="Interested leads with no meeting yet, and every new lead that came in. Oldest first, so nobody slips through."
        action={
          <div className="desk-queue-head">
            {number(desk.queueTotal) > 0 && (
              <span className="desk-count is-warn">{number(desk.queueTotal)} waiting</span>
            )}
            {number(desk.callbacksDue) > 0 && (
              <button className="text-button" onClick={onCallbacks}>
                {number(desk.callbacksDue)} callbacks due <ArrowRight size={14} />
              </button>
            )}
          </div>
        }
        className="desk-queue"
      >
        {queue.length ? (
          <ul className="desk-queue-list">
            {queue.map((lead) => {
              const [reason, tone] = reasons[text(lead.reason)] || ["Waiting", ""];
              const note = text(lead.salesQualificationNotes, "") || text(lead.notes, "");
              return (
                <li key={text(lead.id)}>
                  <span className={`desk-reason ${tone}`}>{reason}</span>
                  <div className="desk-queue-body">
                    <b>{text(lead.company)}</b>
                    <p className="desk-contact">
                      {[text(lead.name, ""), text(lead.phone, "No phone yet"), text(lead.location, "")]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {!!note && <p className="desk-booking-note">{note}</p>}
                  </div>
                  <span className="desk-waiting" title="Waiting since">
                    <small>Waiting</small>
                    <b>{waitedDays(lead.since)}</b>
                  </span>
                  <div className="desk-queue-actions">
                    <button disabled={calling || !canCall(lead)} onClick={() => onCall(lead)}>
                      <Phone size={15} /> Call now
                    </button>
                    <button className="primary" onClick={() => onBook(lead)}>
                      <CalendarDays size={15} /> Book
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty
            icon={<Inbox size={24} strokeWidth={1.5} />}
            title="Nothing waiting"
            detail="Every interested lead has a meeting and every new lead has been called."
            action={
              <button onClick={onFindLeads}>
                <Sparkles size={15} /> Find new leads
              </button>
            }
          />
        )}
        {number(desk.queueTotal) > queue.length && (
          <p className="caller-panel-note">
            Showing the {queue.length} that have waited longest of {number(desk.queueTotal)}.
          </p>
        )}
      </Panel>

      <Panel
        title="Weekly"
        detail="Discovery calls by the week they were due (Monday to Sunday)."
        className="desk-weekly"
      >
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Week</th>
                <th>Booked</th>
                <th>Held</th>
                <th>No shows</th>
                <th>Show rate</th>
                <th>Billable</th>
              </tr>
            </thead>
            <tbody>
              {weekly.map((week, index) => {
                const start = new Date(String(week.weekStart));
                const end = new Date(start.getTime() + 6 * 86400000);
                const rate = week.showRate === null || week.showRate === undefined ? null : number(week.showRate);
                const goal = number(targets.showRatePercent) || 70;
                return (
                  <tr key={text(week.weekStart)} className={index === 0 ? "is-current" : ""}>
                    <td>
                      <b>{index === 0 ? "This week" : index === 1 ? "Last week" : `Week of ${at(start, { day: "numeric", month: "short" })}`}</b>
                      <small>
                        {at(start, { day: "numeric", month: "short" })} – {at(end, { day: "numeric", month: "short" })}
                        {number(week.awaiting) > 0 ? ` · ${number(week.awaiting)} need an outcome` : ""}
                      </small>
                    </td>
                    <td>{number(week.booked)}</td>
                    <td>{number(week.held)}</td>
                    <td>{number(week.noShows)}</td>
                    <td>
                      {rate === null ? (
                        <span className="muted">—</span>
                      ) : (
                        <span className={`desk-rate ${rate >= goal ? "is-good" : rate >= goal * 0.75 ? "is-warn" : "is-bad"}`}>
                          {rate}%
                        </span>
                      )}
                    </td>
                    <td>{number(week.billable)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="caller-panel-note">
          Show rate = held ÷ (held + no shows). Billable = held calls marked billable when you record them as held.
        </p>
      </Panel>
    </div>
  );
}
