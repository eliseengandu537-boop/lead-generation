"use client";
// Administration → Settings → Call desk: each business's Calendly connection and show-up emails,
// saved here directly. The call desk's own settings button opens the same show-up form.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  LoaderCircle,
  MailCheck,
  RefreshCw,
  Unplug,
} from "lucide-react";
import {
  api,
  date,
  number,
  object,
  rows,
  text,
  type RecordValue,
} from "./data";
import { Panel } from "./admin-ui";
import { ShowUpSettingsDialog } from "./caller-show-up";
import { ShowUpPreview } from "./show-up-preview";

type Run = (input: RecordValue, label: string) => Promise<boolean>;
/** What the last button did, shown in the block it belongs to. */
type Feedback = {
  block: "calendly" | "show-up";
  ok: boolean;
  message: string;
} | null;

function CalendlyForm({
  business,
  hosts,
  busy,
  feedback,
  run,
}: {
  business: RecordValue;
  hosts: RecordValue[];
  busy: string;
  feedback: Feedback;
  run: Run;
}) {
  const calendly = object(business.calendly);
  const connected = Boolean(calendly.connected);
  const [url, setUrl] = useState(text(calendly.url, ""));
  const [token, setToken] = useState("");
  const [hostId, setHostId] = useState(text(calendly.meetingHostId, ""));
  const [notify, setNotify] = useState(calendly.notifyAdminEmail !== false);
  const workspaceId = text(business.workspaceId);
  const status = connected
    ? calendly.error
      ? { tone: "is-bad", word: "Needs attention", line: text(calendly.error) }
      : {
          tone: "is-good",
          word: "Connected",
          line: `${number(business.upcomingCalls)} call${number(business.upcomingCalls) === 1 ? "" : "s"} coming up${
            calendly.syncedAt
              ? ` · last read ${date(calendly.syncedAt, true)}`
              : ""
          }`,
        }
    : calendly.url
      ? {
          tone: "is-warn",
          word: "Token needed",
          line: "The booking link is saved. Add the access token so booked calls reach the desk.",
        }
      : {
          tone: "is-warn",
          word: "Not connected",
          line: "Booked calls only reach the call desk once Calendly is connected.",
        };

  async function save(event: FormEvent) {
    event.preventDefault();
    const ok = await run(
      {
        action: "save-calendly",
        workspaceId,
        calendlyUrl: url.trim(),
        calendlyToken: token.trim(),
        meetingHostId: hostId,
        notifyAdminEmail: notify,
      },
      "calendly",
    );
    if (ok) setToken("");
  }

  return (
    <form className="desk-settings-block" onSubmit={save}>
      <div className="desk-settings-status">
        <span
          className={`desk-settings-dot ${status.tone}`}
          aria-hidden="true"
        />
        <div>
          <strong>Calendly · {status.word}</strong>
          <p>{status.line}</p>
        </div>
      </div>
      <div className="showup-form">
        <fieldset>
          <legend>Booked calls from Calendly</legend>
          <label>
            <span>Calendly booking link</span>
            <input
              type="url"
              value={url}
              placeholder="https://calendly.com/your-name/30min"
              maxLength={300}
              onChange={(event) => setUrl(event.target.value)}
            />
            <em>
              The event leads book. Only calls on this event come to the desk.
            </em>
          </label>
          <label>
            <span>
              Calendly access token
              {connected && <small>Optional</small>}
            </span>
            <input
              type="password"
              value={token}
              autoComplete="off"
              placeholder={
                connected
                  ? "Connected · leave blank to keep it"
                  : "Paste the personal access token"
              }
              maxLength={2000}
              onChange={(event) => setToken(event.target.value)}
            />
            <em>
              Calendly → Integrations → API and webhooks → Personal access
              tokens → Generate new token.
            </em>
          </label>
          <label>
            <span>Meeting host</span>
            <select
              value={hostId}
              onChange={(event) => setHostId(event.target.value)}
            >
              <option value="">First administrator</option>
              {hosts.map((host) => (
                <option key={text(host.id)} value={text(host.id)}>
                  {text(host.name, text(host.email))} · {text(host.email)}
                </option>
              ))}
            </select>
            <em>Who the booked calls belong to in Monettic.</em>
          </label>
          <label className="checkbox-label desk-settings-check">
            <input
              type="checkbox"
              checked={notify}
              onChange={(event) => setNotify(event.target.checked)}
            />
            <span>Email administrators when a call is booked or moved</span>
          </label>
        </fieldset>
      </div>
      {feedback?.block === "calendly" && (
        <div
          className={`alert ${feedback.ok ? "success" : "error"}`}
          role={feedback.ok ? "status" : "alert"}
        >
          {feedback.message}
        </div>
      )}
      <div className="showup-inline-actions">
        {connected && (
          <>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Disconnect Calendly? New bookings stop coming to the desk until it is connected again.",
                  )
                )
                  void run(
                    { action: "disconnect-calendly", workspaceId },
                    "disconnect",
                  );
              }}
            >
              {busy === "disconnect" ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <Unplug size={15} />
              )}
              Disconnect
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                void run({ action: "sync-calendly", workspaceId }, "sync")
              }
            >
              {busy === "sync" ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <RefreshCw size={15} />
              )}
              Read bookings now
            </button>
          </>
        )}
        <button type="submit" className="primary" disabled={!!busy}>
          {busy === "calendly" ? (
            <LoaderCircle className="spin" size={16} />
          ) : null}
          {busy === "calendly" ? "Checking with Calendly…" : "Save Calendly"}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}

export default function CallDeskSettings() {
  const [data, setData] = useState<RecordValue | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState("");
  const [saves, setSaves] = useState(0);

  const load = useCallback(async () => {
    const result = await api("/api/platform/admin/call-desk");
    setData(result);
    setWorkspace(
      (current) => current || text(rows(result.businesses)[0]?.workspaceId, ""),
    );
    return result;
  }, []);
  useEffect(() => {
    load().catch((problem) => setError((problem as Error).message));
  }, [load]);

  const businesses = rows(data?.businesses);
  const business =
    businesses.find((row) => row.workspaceId === workspace) ?? businesses[0];
  const showUp = object(business?.showUp);

  const run: Run = async (input, name) => {
    const block = name === "sender" ? "show-up" : "calendly";
    setBusy(name);
    setFeedback(null);
    try {
      const result = await api("/api/platform/admin/call-desk", "POST", input);
      if (name !== "sender") await load();
      setFeedback({ block, ok: true, message: text(result.message, "Saved.") });
      return true;
    } catch (problem) {
      setFeedback({ block, ok: false, message: (problem as Error).message });
      if (name === "sync") await load().catch(() => undefined);
      return false;
    } finally {
      setBusy("");
    }
  };

  async function saveShowUp(input: RecordValue) {
    setFeedback(null);
    const result = await api(
      `/api/platform/${text(business?.workspaceId)}/caller`,
      "POST",
      {
        ...input,
        requestId: crypto.randomUUID(),
      },
    );
    await load();
    setSaves((count) => count + 1);
    setFeedback({
      block: "show-up",
      ok: true,
      message: text(result.message, "Saved."),
    });
    return result;
  }

  return (
    <Panel
      title="Call desk"
      detail="Calendly brings booked discovery calls onto the call desk. Show-up emails then go to every booked lead, from booking to 3 hours before the call."
      className="desk-settings"
      id="call-desk"
      action={
        businesses.length > 1 ? (
          <label className="desk-settings-business">
            <span>Business</span>
            <select
              value={text(business?.workspaceId, "")}
              disabled={!!busy}
              onChange={(event) => {
                setFeedback(null);
                setWorkspace(event.target.value);
              }}
            >
              {businesses.map((row) => (
                <option
                  key={text(row.workspaceId)}
                  value={text(row.workspaceId)}
                >
                  {text(row.name)}
                </option>
              ))}
            </select>
          </label>
        ) : undefined
      }
    >
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {!data && !error && (
        <p className="muted">
          <LoaderCircle className="spin" size={15} /> Loading the call desk
          settings…
        </p>
      )}
      {data && !business && (
        <p className="muted">No active business yet. Add a client first.</p>
      )}
      {business && (
        <>
          <CalendlyForm
            key={text(business.workspaceId)}
            business={business}
            hosts={rows(data?.hosts)}
            busy={busy}
            feedback={feedback}
            run={run}
          />
          <div className="desk-settings-block">
            <div className="desk-settings-status">
              <span
                className={`desk-settings-dot ${showUp.enabled ? "is-good" : showUp.senderConnected ? "is-warn" : "is-quiet"}`}
                aria-hidden="true"
              />
              <div>
                <strong>
                  Show-up emails · {showUp.enabled ? "On" : "Off"}
                </strong>
                <p>
                  {showUp.senderConnected
                    ? `Sending from ${text(showUp.senderEmail)}.`
                    : "No sending inbox yet. Add its address and App Password below, tick the switch and save."}
                  {showUp.enabled ? " New bookings get E1 within minutes." : ""}
                </p>
              </div>
            </div>
            <ShowUpSettingsDialog
              key={text(business.workspaceId)}
              inline
              settings={showUp}
              act={saveShowUp}
              close={() => undefined}
              notice={
                feedback?.block === "show-up" && feedback.ok
                  ? feedback.message
                  : ""
              }
              failure={
                feedback?.block === "show-up" && !feedback.ok
                  ? feedback.message
                  : ""
              }
              actions={
                showUp.senderConnected ? (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() =>
                      void run(
                        {
                          action: "check-sender",
                          workspaceId: text(business.workspaceId),
                        },
                        "sender",
                      )
                    }
                  >
                    {busy === "sender" ? (
                      <LoaderCircle className="spin" size={15} />
                    ) : (
                      <MailCheck size={15} />
                    )}
                    Check inbox connection
                  </button>
                ) : undefined
              }
            />
          </div>
          <ShowUpPreview
            workspaceId={text(business.workspaceId)}
            saved={String(saves)}
          />
        </>
      )}
    </Panel>
  );
}
