"use client";
// Show-up emails on the call desk: each upcoming call's E1–E5 strip, the per-call details the
// caller writes, the administrator's settings and the results per email and per video version.
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  LoaderCircle,
  MailCheck,
  Play,
  Send,
  Settings2,
  Wand2,
  X,
} from "lucide-react";
import { number, object, rows, text, type RecordValue } from "./data";
import { Panel } from "./admin-ui";

export const showUpStepNames: Record<string, string> = {
  E1: "On booking",
  E2: "Day before · ideas",
  E3: "Day before · who you meet",
  E4: "Morning · guarantee",
  E5: "3 hours before",
};

const sast = (value: unknown, options: Intl.DateTimeFormatOptions) =>
  new Date(String(value)).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", ...options });
const shortWhen = (value: unknown) =>
  sast(value, { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The word and colour for one email's state. */
function chip(send: RecordValue): [string, string, string] {
  const status = text(send.status, "");
  const reason = text(send.reason, "");
  if (status === "SENT") {
    const when = send.sentAt ? `Sent ${shortWhen(send.sentAt)}` : "Sent";
    if (send.clickedAt) return ["Clicked", "is-clicked", `${when}. Opened and clicked.`];
    if (send.openedAt) return ["Opened", "is-opened", `${when}. Opened.`];
    return ["Sent", "is-sent", `${when}. Not opened yet (some inboxes hide opens).`];
  }
  if (status === "SCHEDULED") return [shortWhen(send.dueAt), "is-scheduled", `Goes ${shortWhen(send.dueAt)}.`];
  if (status === "WAITING") return ["Waiting", "is-waiting", reason || "Waiting for details."];
  if (status === "SENDING") return ["Sending", "is-scheduled", "Sending now."];
  if (status === "SKIPPED") return ["Skipped", "is-skipped", reason || "Skipped."];
  if (status === "CANCELED") return ["Stopped", "is-skipped", reason || "Stopped: the call moved or was cancelled."];
  if (status === "FAILED") return ["Failed", "is-failed", reason || "Could not send."];
  if (status === "PLANNING") return ["Planning", "is-quiet", "Planned within a minute."];
  return ["Off", "is-quiet", "Show-up emails are switched off."];
}

/** Everything the emails still need for this call, without repeats. */
function stillNeeded(state: RecordValue) {
  const missing = object(state.missing);
  return [...new Set(Object.values(missing).flatMap((items) => (Array.isArray(items) ? items.map(String) : [])))];
}

export function ShowUpStrip({
  state,
  enabled,
  onDetails,
  onStart,
}: {
  state: RecordValue;
  enabled: boolean;
  onDetails: () => void;
  onStart: () => void;
}) {
  const sends = rows(state.sends);
  const needed = stillNeeded(state);
  const waiting = Boolean(state.waitingToStart);
  const live = enabled && !waiting;
  return (
    <div className="showup-strip">
      <div className="showup-head">
        <span className="showup-title">
          <MailCheck size={13} aria-hidden="true" /> Show-up emails
        </span>
        <div className="showup-buttons">
          {waiting && (
            <button type="button" className="showup-start" onClick={onStart}>
              <Play size={13} /> Start emails
            </button>
          )}
          <button type="button" onClick={onDetails}>
            <Wand2 size={13} /> {needed.length ? "Add details" : "Details"}
          </button>
        </div>
      </div>
      <ol className="showup-chips" aria-label="Show-up emails for this call">
        {sends.map((send) => {
          const step = text(send.step);
          const [word, tone, title] = waiting
            ? ["Not started", "is-quiet", "Booked before the emails were switched on. Start them to send."]
            : chip(send);
          return (
            <li key={step} className={`showup-chip ${tone}`} title={`${step} · ${showUpStepNames[step] ?? ""}. ${title}`}>
              <b>{step}</b>
              <small>{word}</small>
            </li>
          );
        })}
      </ol>
      {live && needed.length > 0 && (
        <p className="showup-missing">
          <AlertCircle size={13} aria-hidden="true" />
          <span>
            Still needed: {needed.slice(0, 4).join(", ")}
            {needed.length > 4 ? ` and ${needed.length - 4} more` : ""}.
          </span>
        </p>
      )}
      {!enabled && (
        <p className="showup-off">Off until an administrator switches them on. You can fill in the details now.</p>
      )}
    </div>
  );
}

/** A dialog shell with the desk's dialog look, focus trap and Escape to close. */
function Modal({
  title,
  eyebrow,
  detail,
  close,
  busy,
  error,
  submitLabel,
  onSubmit,
  wide,
  children,
}: {
  title: string;
  eyebrow: string;
  detail?: ReactNode;
  close: () => void;
  busy: boolean;
  error: string;
  submitLabel: string;
  onSubmit: () => Promise<void>;
  wide?: boolean;
  /** Only shown by the inline layout. */
  actions?: ReactNode;
  notice?: string;
  children: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    container.current?.querySelector<HTMLElement>("input, textarea, select")?.focus();
    function key(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) closeRef.current();
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        container.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]",
        ) || [],
      );
      if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault();
        focusable.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
        event.preventDefault();
        focusable[0]?.focus();
      }
    }
    document.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [busy]);
  return (
    <div className="dialog-backdrop">
      <div className={`dialog showup-dialog ${wide ? "is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={container}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2>{title}</h2>
          </div>
          <button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={close}>
            <X size={20} />
          </button>
        </div>
        {detail && <div className="dialog-detail">{detail}</div>}
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void onSubmit();
          }}
        >
          <div className="showup-form">{children}</div>
          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}
          <div className="dialog-actions">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={16} /> : null}
              {busy ? "Saving…" : submitLabel}
              <ArrowRight size={16} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** On the Settings page the email content folds away, so the inbox, the switch and Save sit together. */
function FoldOut({ children }: { children?: ReactNode }) {
  return (
    <details className="showup-more">
      <summary>
        <strong>What the emails say</strong>
        <span>Host, E2 videos, proof, questions and the guarantee</span>
      </summary>
      <div className="showup-form">{children}</div>
    </details>
  );
}

/** The same form laid out on a page (Administration → Settings) instead of in a dialog. */
function InlineForm({
  busy,
  error,
  submitLabel,
  onSubmit,
  actions,
  notice,
  children,
}: Parameters<typeof Modal>[0]) {
  return (
    <form
      className="showup-inline"
      onInvalidCapture={(event) => {
        // A wrong value inside the closed fold-out would stop the save without a word: open it.
        (event.target as HTMLElement).closest("details")?.setAttribute("open", "");
      }}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <div className="showup-form">{children}</div>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {notice && !error && (
        <div className="alert success" role="status">
          {notice}
        </div>
      )}
      <div className="showup-inline-actions">
        {actions}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={16} /> : null}
          {busy ? "Saving…" : submitLabel}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}

function Input({
  label,
  value,
  onChange,
  hint,
  type = "text",
  placeholder,
  max,
  optional,
  min,
  step,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  hint?: ReactNode;
  type?: string;
  placeholder?: string;
  max?: number;
  optional?: boolean;
  min?: number;
  step?: number;
}) {
  return (
    <label>
      <span>
        {label}
        {optional && <small>Optional</small>}
      </span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        maxLength={type === "number" ? undefined : max}
        max={type === "number" ? max : undefined}
        min={min}
        step={step}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <em>{hint}</em>}
    </label>
  );
}

function Area({
  label,
  value,
  onChange,
  hint,
  max,
  rows: lines = 3,
  placeholder,
  optional,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  max: number;
  rows?: number;
  placeholder?: string;
  optional?: boolean;
}) {
  return (
    <label className="is-full">
      <span>
        {label}
        {optional && <small>Optional</small>}
      </span>
      <textarea rows={lines} maxLength={max} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      {hint && <em>{hint}</em>}
    </label>
  );
}

function Choice({
  label,
  value,
  onChange,
  options,
  hint,
  empty = "Choose…",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  hint?: ReactNode;
  empty?: string;
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && <em>{hint}</em>}
    </label>
  );
}

const fill = (line: string, business: string) => line.replaceAll("{business}", business || "[business]");
const words = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;

/** What the caller writes for one call: the asset, the hidden gap, the hook and the E5 finding. */
export function ShowUpDetailsDialog({
  booking,
  settings,
  workspace,
  act,
  close,
}: {
  booking: RecordValue;
  settings: RecordValue;
  workspace: string;
  act: (input: RecordValue) => Promise<unknown>;
  close: () => void;
}) {
  const state = object(booking.showUp);
  const saved = object(state.details);
  const lead = object(booking.lead);
  const business = text(lead.company, "");
  const options = object(settings.options);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    industry: text(saved.industry, ""),
    assetType: text(saved.assetType, ""),
    assetUrl: text(saved.assetUrl, ""),
    assetImageUrl: text(saved.assetImageUrl, ""),
    hiddenGap: text(saved.hiddenGap, ""),
    hook: text(saved.hook, ""),
    findingBig: text(saved.findingBig, ""),
    findingSentence: text(saved.findingSentence, ""),
    findingSubject: text(saved.findingSubject, ""),
    meetingUrl: text(state.meetingUrl, "") || text(booking.meetingUrl, ""),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const set = (name: string) => (value: string) => setValues((current) => ({ ...current, [name]: value }));
  const asset = rows(options.assetTypes).find((item) => item.value === values.assetType);
  const sends = rows(state.sends);
  const tests = rows(state.tests);
  const previewHref = (step: string) =>
    `/api/platform/${workspace}/caller/show-up?booking=${encodeURIComponent(text(booking.id))}&step=${step}`;

  async function save() {
    setBusy(true);
    setError("");
    try {
      const { meetingUrl, ...details } = values;
      if (words(details.findingSubject) > 6) throw new Error("Keep the E5 subject reason to 6 words or fewer.");
      await act({
        action: "show-up-details",
        bookingId: booking.id,
        details: Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.trim()])),
        ...(meetingUrl.trim() ? { meetingUrl: meetingUrl.trim() } : {}),
      });
      close();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function test(step: string) {
    setError("");
    setSent("");
    try {
      await act({ action: "show-up-test", bookingId: booking.id, step });
      setSent(step);
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  return (
    <Modal
      title={`Show-up details · ${business || "this call"}`}
      eyebrow="SHOW-UP EMAILS"
      detail={
        <>
          Write these after the booking. Each email waits until what it needs is filled in, and never sends a gap or a
          bracket. Never invent a number: only write what you checked.
        </>
      }
      close={close}
      busy={busy}
      error={error}
      submitLabel="Save details"
      onSubmit={save}
      wide
    >
      <fieldset>
        <legend>The call</legend>
        <Input
          label="Google Meet link"
          type="url"
          value={values.meetingUrl}
          onChange={set("meetingUrl")}
          placeholder="https://meet.google.com/abc-defg-hij"
          max={500}
          hint="Every email has a Join button. Calendly bookings fill this in by themselves."
        />
        <div className="showup-readonly">
          <span>Reschedule link</span>
          <b>{text(state.rescheduleUrl, "") ? "From Calendly (this booking's own link)" : "Your desk's Calendly page"}</b>
        </div>
      </fieldset>

      <fieldset>
        <legend>E1 · What we built for them</legend>
        <Choice
          label="Their industry"
          value={values.industry}
          onChange={set("industry")}
          options={rows(options.industries).map((item) => ({ value: text(item.value), label: text(item.label) }))}
          hint="Picks the 3 projects E1 shows as our work."
        />
        <Choice
          label="What we built"
          value={values.assetType}
          onChange={set("assetType")}
          options={rows(options.assetTypes).map((item) => ({ value: text(item.value), label: `A ${text(item.label)}` }))}
          hint={asset ? `Fits when: ${text(asset.pain)}` : "Match it to the pain they told you about."}
        />
        <Input label="Link to it" type="url" value={values.assetUrl} onChange={set("assetUrl")} placeholder="https://…" max={500} />
        <Input
          label="Screenshot of it"
          type="url"
          value={values.assetImageUrl}
          onChange={set("assetImageUrl")}
          placeholder="https://… .png or .jpg"
          max={500}
          optional
          hint="Shown as the picture in E1 and E4. Without it, E1 shows a button."
        />
        <Area
          label="The hidden gap"
          value={values.hiddenGap}
          onChange={set("hiddenGap")}
          max={240}
          placeholder="One thing true about their business that they probably don't know."
          hint="Replace every [bracket] with what you found. A bracket left in stops the email."
        />
        <div className="showup-presets is-full">
          <span>Start from</span>
          {(Array.isArray(options.gapStarters) ? options.gapStarters.map(String) : []).map((line) => (
            <button type="button" key={line} title={fill(line, business)} onClick={() => set("hiddenGap")(fill(line, business))}>
              {fill(line, business).slice(0, 44)}…
            </button>
          ))}
        </div>
        <Choice
          label="Headline"
          value={values.hook}
          onChange={set("hook")}
          empty="Standard headline"
          options={rows(options.hooks).map((item) => ({ value: text(item.value), label: fill(text(item.line), business) }))}
          hint="Referral suits a business that lives off word of mouth; the last one suits enquiries going cold."
        />
      </fieldset>

      <fieldset>
        <legend>E5 · The finding (3 hours before)</legend>
        <p className="showup-legend-note">
          One thing you checked about them before the call. Pick a starting point, then put in the real number.
        </p>
        <div className="showup-presets is-full">
          <span>Start from</span>
          {rows(options.findingStarters).map((item) => (
            <button
              type="button"
              key={text(item.subject)}
              onClick={() =>
                setValues((current) => ({
                  ...current,
                  findingBig: text(item.big, ""),
                  findingSentence: fill(text(item.sentence, ""), business),
                  findingSubject: text(item.subject, ""),
                }))
              }
            >
              {text(item.subject)}
            </button>
          ))}
        </div>
        <Input label="The big number" value={values.findingBig} onChange={set("findingBig")} placeholder="0 of 5" max={16} />
        <Input
          label="Subject reason"
          value={values.findingSubject}
          onChange={set("findingSubject")}
          placeholder="Missing from ChatGPT answers"
          max={60}
          hint={`Subject: "In 3 hours: ${values.findingSubject || "…"}" · ${words(values.findingSubject)} of 6 words`}
        />
        <Area label="The sentence" value={values.findingSentence} onChange={set("findingSentence")} max={260} rows={2} />
      </fieldset>

      <fieldset>
        <legend>Preview and test</legend>
        <p className="showup-legend-note">
          Previews and tests use what is saved. Save first, then look. Tests go to{" "}
          {text(settings.testEmail, "") || "your own email"}.
        </p>
        <ul className="showup-preview-list">
          {["E1", "E2", "E3", "E4", "E5"].map((step) => {
            const send = sends.find((item) => item.step === step) ?? {};
            const [word, tone] = chip(send);
            const lastTest = tests.find((item) => item.step === step);
            return (
              <li key={step}>
                <span className={`showup-chip ${tone}`}>
                  <b>{step}</b>
                  <small>{word}</small>
                </span>
                <span className="showup-preview-name">{showUpStepNames[step]}</span>
                <a className="button" href={previewHref(step)} target="_blank" rel="noopener noreferrer">
                  <Eye size={14} /> Preview
                </a>
                <button type="button" disabled={!settings.senderConnected} onClick={() => void test(step)}>
                  <Send size={14} /> {sent === step ? "Test queued" : "Send test"}
                </button>
                {lastTest && (
                  <small className="showup-test-state">
                    Last test {text(lastTest.status).toLowerCase()}
                    {lastTest.sentAt ? ` ${shortWhen(lastTest.sentAt)}` : ""}
                  </small>
                )}
              </li>
            );
          })}
        </ul>
        {!settings.senderConnected && (
          <p className="showup-off">Tests send once an administrator connects the sending inbox in Show-up settings.</p>
        )}
      </fieldset>
    </Modal>
  );
}

type Video = { url: string; thumbnailUrl: string; minutes: number | string };
type Client = { name: string; industry: string; did: string; result: string; url: string; logoUrl: string };
const blankClient: Client = { name: "", industry: "", did: "", result: "", url: "", logoUrl: "" };

/** The administrator's settings: the sending inbox, the switch, videos, proof and the guarantee.
 * `inline` lays it out on the Settings page, with `actions` beside the save button. */
export function ShowUpSettingsDialog({
  settings,
  act,
  close,
  inline,
  actions,
  notice = "",
  failure = "",
}: {
  settings: RecordValue;
  act: (input: RecordValue) => Promise<unknown>;
  close: () => void;
  inline?: boolean;
  actions?: ReactNode;
  /** What another button beside Save just did; replaces an older error from saving. */
  notice?: string;
  failure?: string;
}) {
  const Shell = inline ? InlineForm : Modal;
  const Content = inline ? FoldOut : Fragment;
  const videos = object(settings.videos);
  const options = object(settings.options);
  const [enabled, setEnabled] = useState(Boolean(settings.enabled));
  const [sender, setSender] = useState({ email: text(settings.senderEmail, ""), appPassword: "" });
  const [basics, setBasics] = useState({
    senderName: text(settings.senderName, ""),
    hostName: text(settings.hostName, ""),
    hostFirstName: text(settings.hostFirstName, ""),
    hostRole: text(settings.hostRole, ""),
    testEmail: text(settings.testEmail, ""),
    callMinutes: String(number(settings.callMinutes) || 25),
  });
  const [videoValues, setVideoValues] = useState<Record<string, Video>>(() =>
    Object.fromEntries(
      ["A", "B", "C"].map((version) => {
        const video = object(videos[version]);
        return [version, { url: text(video.url, ""), thumbnailUrl: text(video.thumbnailUrl, ""), minutes: number(video.minutes) || 2 }];
      }),
    ),
  );
  const [clientVideo, setClientVideo] = useState(() => {
    const value = object(settings.clientVideo);
    return { url: text(value.url, ""), thumbnailUrl: text(value.thumbnailUrl, ""), caption: text(value.caption, "") };
  });
  const [demo, setDemo] = useState(() => {
    const value = object(settings.demo);
    return { url: text(value.url, ""), thumbnailUrl: text(value.thumbnailUrl, ""), seconds: String(number(value.seconds) || 60) };
  });
  const [clients, setClients] = useState<Client[]>(() => {
    const list = rows(settings.clients).map((item) => ({
      name: text(item.name, ""),
      industry: text(item.industry, ""),
      did: text(item.did, ""),
      result: text(item.result, ""),
      url: text(item.url, ""),
      logoUrl: text(item.logoUrl, ""),
    }));
    return [...list, ...Array(Math.max(0, 3 - list.length)).fill(blankClient)].slice(0, 3);
  });
  const [guarantee, setGuarantee] = useState({ line: text(settings.guaranteeLine, ""), terms: text(settings.guaranteeTerms, "") });
  const [questions, setQuestions] = useState(() => {
    const list = rows(settings.questions).map((item) => ({ q: text(item.q, ""), a: text(item.a, "") }));
    return [...list, ...Array(Math.max(0, 2 - list.length)).fill({ q: "", a: "" })].slice(0, 2) as { q: string; a: string }[];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (notice || failure) setError("");
  }, [notice, failure]);
  const savedEmail = text(settings.senderEmail, "");
  const connected = Boolean(settings.senderConnected);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const email = sender.email.trim().toLowerCase();
      const password = sender.appPassword.replace(/\s+/g, "");
      if (password && !email) throw new Error("Enter the Gmail or Google Workspace address the App Password belongs to.");
      if (email && email !== savedEmail.toLowerCase() && !password)
        throw new Error("Enter the App Password for the new sending address.");
      if (enabled && !connected && !password) throw new Error("Connect the sending inbox before switching the emails on.");
      await act({
        action: "show-up-settings",
        ...(password ? { sender: { email, appPassword: password } } : {}),
        settings: {
          enabled,
          senderName: basics.senderName.trim(),
          hostName: basics.hostName.trim(),
          hostFirstName: basics.hostFirstName.trim(),
          hostRole: basics.hostRole.trim(),
          testEmail: basics.testEmail.trim(),
          callMinutes: Math.round(Number(basics.callMinutes) || 25),
          videos: Object.fromEntries(
            Object.entries(videoValues).map(([version, video]) => [
              version,
              { url: video.url.trim(), thumbnailUrl: video.thumbnailUrl.trim(), minutes: Number(video.minutes) || 2 },
            ]),
          ),
          clientVideo: { url: clientVideo.url.trim(), thumbnailUrl: clientVideo.thumbnailUrl.trim(), caption: clientVideo.caption.trim() },
          demo: { url: demo.url.trim(), thumbnailUrl: demo.thumbnailUrl.trim(), seconds: Math.round(Number(demo.seconds) || 60) },
          clients: clients
            .map((client) => Object.fromEntries(Object.entries(client).map(([key, value]) => [key, value.trim()])))
            .filter((client) => client.name),
          guaranteeLine: guarantee.line.trim(),
          guaranteeTerms: guarantee.terms.trim(),
          questions: questions.map((item) => ({ q: item.q.trim(), a: item.a.trim() })).filter((item) => item.q && item.a),
        },
      });
      setSender((saved) => ({ ...saved, appPassword: "" }));
      close();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const setVideo = (version: string, key: keyof Video) => (value: string) =>
    setVideoValues((current) => ({ ...current, [version]: { ...current[version], [key]: value } }));
  const setClient = (index: number, key: keyof Client) => (value: string) =>
    setClients((current) => current.map((client, i) => (i === index ? { ...client, [key]: value } : client)));
  const setQuestion = (index: number, key: "q" | "a") => (value: string) =>
    setQuestions((current) => current.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  const versionTitle = (version: string) =>
    text(rows(options.videoVersions).find((item) => item.value === version)?.title, `Version ${version}`);

  return (
    <Shell
      title="Show-up email settings"
      eyebrow="ADMINISTRATOR"
      detail="Five emails before every discovery call, from booking to 3 hours before. Lead emails go out 07:30 to 18:00 South African time; test copies go any time."
      close={close}
      busy={busy}
      error={error || failure}
      submitLabel={inline ? "Save show-up emails" : "Save settings"}
      onSubmit={save}
      actions={actions}
      notice={notice}
      wide
    >
      <fieldset>
        <legend>Sending</legend>
        <label className="checkbox-label is-full showup-switch">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <span>
            Send show-up emails to booked leads
            <small>
              {enabled
                ? "On. New bookings get E1 within minutes. Calls booked before switch-on wait for Start emails on the desk."
                : "Off. Nothing goes to leads. Test copies still work."}
            </small>
          </span>
        </label>
        <Input
          label="Sending address"
          type="email"
          value={sender.email}
          onChange={(value) => setSender((current) => ({ ...current, email: value }))}
          placeholder="tristan@monettic.com"
          max={200}
          hint={connected ? `Connected: ${savedEmail}` : "A Gmail or Google Workspace inbox."}
        />
        <Input
          label="App Password"
          type="password"
          value={sender.appPassword}
          onChange={(value) => setSender((current) => ({ ...current, appPassword: value }))}
          placeholder={connected ? "Leave blank to keep the current one" : "abcd efgh ijkl mnop"}
          max={40}
          optional={connected}
          hint={
            <>
              Google Account → Security → 2-Step Verification → App passwords, signed in as the sending address. Checked
              with Gmail when you save, then stored encrypted.
            </>
          }
        />
        <Input label="From name" value={basics.senderName} onChange={(value) => setBasics((c) => ({ ...c, senderName: value }))} max={80} />
        <Input
          label="Test copies go to"
          type="email"
          value={basics.testEmail}
          onChange={(value) => setBasics((c) => ({ ...c, testEmail: value }))}
          placeholder="Your own email when blank"
          max={200}
          optional
        />
        <Input
          label="Call length (minutes)"
          type="number"
          min={10}
          max={120}
          value={basics.callMinutes}
          onChange={(value) => setBasics((c) => ({ ...c, callMinutes: value }))}
          hint="Shown in E1, E3 and E5."
        />
      </fieldset>

      <Content>
      <fieldset>
        <legend>Who they meet (E3)</legend>
        <Input label="Host full name" value={basics.hostName} onChange={(value) => setBasics((c) => ({ ...c, hostName: value }))} max={80} />
        <Input label="Host first name" value={basics.hostFirstName} onChange={(value) => setBasics((c) => ({ ...c, hostFirstName: value }))} max={40} />
        <Input label="Host role" value={basics.hostRole} onChange={(value) => setBasics((c) => ({ ...c, hostRole: value }))} max={60} />
      </fieldset>

      <fieldset>
        <legend>E2 videos · one version per call, rotated A, B, C</legend>
        <p className="showup-legend-note">
          A version is only used once its link is in. The results show which version gets the most people to the call.
        </p>
        {["A", "B", "C"].map((version) => (
          <div className="showup-group" key={version}>
            <h4>
              {version} · {versionTitle(version)}
            </h4>
            <Input label="Video link" type="url" value={videoValues[version].url} onChange={setVideo(version, "url")} placeholder="https://www.loom.com/share/…" max={500} />
            <Input
              label="Thumbnail image"
              type="url"
              value={videoValues[version].thumbnailUrl}
              onChange={setVideo(version, "thumbnailUrl")}
              placeholder="https://… .jpg"
              max={500}
              optional
            />
            <Input
              label="Length (minutes)"
              type="number"
              min={0.5}
              max={10}
              step={0.5}
              value={videoValues[version].minutes}
              onChange={setVideo(version, "minutes")}
            />
          </div>
        ))}
      </fieldset>

      <fieldset>
        <legend>E3 proof · client video, demo and three results</legend>
        <p className="showup-legend-note">
          Only real results with permission. Do not name a client under NDA, and leave out any client without a result yet.
          Sections with no link are left out of the email.
        </p>
        <div className="showup-group">
          <h4>Client video</h4>
          <Input label="Video link" type="url" value={clientVideo.url} onChange={(value) => setClientVideo((c) => ({ ...c, url: value }))} max={500} optional />
          <Input
            label="Thumbnail image"
            type="url"
            value={clientVideo.thumbnailUrl}
            onChange={(value) => setClientVideo((c) => ({ ...c, thumbnailUrl: value }))}
            max={500}
            optional
          />
          <Input label="Caption" value={clientVideo.caption} onChange={(value) => setClientVideo((c) => ({ ...c, caption: value }))} max={160} optional />
        </div>
        <div className="showup-group">
          <h4>Product demo</h4>
          <Input label="Demo link" type="url" value={demo.url} onChange={(value) => setDemo((c) => ({ ...c, url: value }))} max={500} optional />
          <Input
            label="Thumbnail image"
            type="url"
            value={demo.thumbnailUrl}
            onChange={(value) => setDemo((c) => ({ ...c, thumbnailUrl: value }))}
            max={500}
            optional
          />
          <Input
            label="Length (seconds)"
            type="number"
            min={10}
            max={600}
            value={demo.seconds}
            onChange={(value) => setDemo((c) => ({ ...c, seconds: value }))}
          />
        </div>
        {clients.map((client, index) => (
          <div className="showup-group" key={index}>
            <h4>Result {index + 1}</h4>
            <Input label="Client name" value={client.name} onChange={setClient(index, "name")} max={80} placeholder="Leave blank to drop this tile" />
            <Input label="Industry" value={client.industry} onChange={setClient(index, "industry")} max={60} />
            <Input label="What we did" value={client.did} onChange={setClient(index, "did")} max={160} />
            <Area label="The result" value={client.result} onChange={setClient(index, "result")} max={220} rows={2} />
            <Input label="Link" type="url" value={client.url} onChange={setClient(index, "url")} max={500} optional />
            <Input label="Logo image" type="url" value={client.logoUrl} onChange={setClient(index, "logoUrl")} max={500} optional />
          </div>
        ))}
      </fieldset>

      <fieldset>
        <legend>E3 questions</legend>
        {questions.map((item, index) => (
          <div className="showup-group" key={index}>
            <Input label={`Question ${index + 1}`} value={item.q} onChange={setQuestion(index, "q")} max={90} />
            <Area label="Answer" value={item.a} onChange={setQuestion(index, "a")} max={320} rows={2} />
          </div>
        ))}
      </fieldset>

      <fieldset>
        <legend>E4 guarantee</legend>
        <Input label="The guarantee in one line" value={guarantee.line} onChange={(value) => setGuarantee((c) => ({ ...c, line: value }))} max={200} />
        <Area label="The terms" value={guarantee.terms} onChange={(value) => setGuarantee((c) => ({ ...c, terms: value }))} max={900} rows={4} />
      </fieldset>
      </Content>
    </Shell>
  );
}

/** Results for the KPIs tab: opens, clicks and show rate per email and per E2 video version. */
export function ShowUpResults({
  stats,
  settings,
  canEdit,
  onSettings,
}: {
  stats: RecordValue;
  settings: RecordValue;
  canEdit: boolean;
  onSettings: () => void;
}) {
  const steps = rows(stats.steps);
  const versions = rows(stats.versions);
  const pct = (part: unknown, whole: unknown) => (number(whole) ? `${Math.round((number(part) / number(whole)) * 100)}%` : "—");
  const rate = (row: RecordValue) =>
    row.showRate === null || row.showRate === undefined ? (
      <span className="muted">—</span>
    ) : (
      <span className={`desk-rate ${number(row.showRate) >= 70 ? "is-good" : number(row.showRate) >= 50 ? "is-warn" : "is-bad"}`}>
        {number(row.showRate)}%
      </span>
    );
  const best = versions
    .filter((row) => number(row.decided) >= 5 && row.showRate !== null)
    .sort((a, b) => number(b.showRate) - number(a.showRate))[0];
  const status = settings.enabled
    ? `On · sending from ${text(settings.senderEmail, "the connected inbox")}`
    : settings.senderConnected
      ? "Off · inbox connected"
      : "Off · no sending inbox yet";
  return (
    <Panel
      title="Show-up emails"
      detail="The last 120 days. Show rate = calls held ÷ calls with an outcome, for leads who got that email."
      className="showup-results"
      action={
        <div className="showup-results-head">
          <span className={`desk-count ${settings.enabled ? "is-good" : "is-warn"}`}>{status}</span>
          {canEdit && (
            <button type="button" onClick={onSettings}>
              <Settings2 size={15} /> Settings
            </button>
          )}
        </div>
      }
    >
      <p className="caller-panel-note">
        {number(stats.upcoming)} emails scheduled · {number(stats.waiting)} waiting for details
      </p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Email</th>
              <th>Sent</th>
              <th>Opened</th>
              <th>Clicked</th>
              <th>Show rate</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((row) => (
              <tr key={text(row.step)}>
                <td>
                  <b>{text(row.step)}</b>
                  <small>{showUpStepNames[text(row.step)]}</small>
                </td>
                <td>{number(row.sent)}</td>
                <td>{pct(row.opened, row.sent)}</td>
                <td>{pct(row.clicked, row.sent)}</td>
                <td>
                  {rate(row)}
                  {number(row.decided) > 0 && <small>{number(row.showed)} of {number(row.decided)}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="showup-subhead">E2 video versions</h3>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Version</th>
              <th>Sent</th>
              <th>Opened</th>
              <th>Clicked</th>
              <th>Show rate</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((row) => (
              <tr key={text(row.version)} className={best && best.version === row.version ? "is-current" : ""}>
                <td>
                  <b>{text(row.version)}</b>
                  <small>{text(row.title)}</small>
                </td>
                <td>{number(row.sent)}</td>
                <td>{pct(row.opened, row.sent)}</td>
                <td>{pct(row.clicked, row.sent)}</td>
                <td>
                  {rate(row)}
                  {number(row.decided) > 0 && <small>{number(row.showed)} of {number(row.decided)}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="caller-panel-note">
        {best
          ? `Version ${text(best.version)} has the best show rate so far.`
          : "A version needs 5 calls with an outcome before it is compared. Opens are a guide only: some inboxes hide them."}
      </p>
    </Panel>
  );
}
