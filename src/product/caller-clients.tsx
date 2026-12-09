"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Check,
  CircleDot,
  ExternalLink,
  Hammer,
  Plus,
  RefreshCw,
  Rocket,
  Trash2,
  Users,
} from "lucide-react";
import { api, number, object, rows, text, type RecordValue } from "./data";
import { ActionDialog, Empty, Loading, type Dialog } from "./primitives";
import { Panel } from "./admin-ui";

const statusWords: Record<string, [string, string]> = {
  SENDING: ["Outreach running", "is-good"],
  SETTING_UP: ["Setting up", "is-warn"],
  ON_HOLD: ["On hold", "is-bad"],
  PAUSED: ["Paused", "is-quiet"],
};
const shortDate = (value: unknown) =>
  new Date(String(value)).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  });
const site = (url: unknown) => text(url, "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const amount = (value: unknown) => number(value).toLocaleString("en-ZA");

export function CallerClients() {
  const [data, setData] = useState<RecordValue>({});
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api("/api/platform/caller/clients"));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const clients = rows(data.clients);
  const client = clients.find((row) => row.workspaceId === chosen) ?? clients[0];
  const canEdit = Boolean(data.canEdit);

  async function change(input: RecordValue) {
    await api("/api/platform/caller/clients", "POST", input);
    await load();
  }
  function addWork() {
    if (!client) return;
    setDialog({
      title: `Add work · ${text(client.name)}`,
      detail: "Record something we're doing or have built for this client. Callers see it on the Clients tab.",
      submitLabel: "Add to work log",
      fields: [
        {
          name: "kind",
          label: "Type",
          type: "select",
          required: true,
          value: "BUILT",
          options: [
            { value: "BUILT", label: "We built this" },
            { value: "DOING", label: "We're doing this now" },
          ],
        },
        { name: "title", label: "What", required: true, placeholder: "For example: new website on Vercel" },
        { name: "detail", label: "Details (optional)", type: "textarea" },
        { name: "url", label: "Link (optional)", type: "url", placeholder: "https://" },
      ],
      submit: (fields) =>
        change({
          action: "add-work",
          workspaceId: client.workspaceId,
          kind: fields.kind,
          title: fields.title,
          detail: text(fields.detail, ""),
          url: text(fields.url, ""),
        }),
    });
  }

  if (loading && !clients.length) return <Loading />;
  if (error && !clients.length)
    return (
      <Panel>
        <Empty
          title="Clients couldn’t load"
          detail={error}
          action={
            <button onClick={() => void load()}>
              <RefreshCw size={15} /> Try again
            </button>
          }
        />
      </Panel>
    );
  if (!clients.length)
    return (
      <Panel>
        <Empty
          icon={<Users size={24} strokeWidth={1.5} />}
          title="No clients yet"
          detail="Clients appear here as soon as they are added in administration."
        />
      </Panel>
    );

  const [statusWord, statusTone] = statusWords[text(client.status)] || ["", ""];
  const results = object(client.results);
  const plan = object(client.plan);
  const workItem = (item: RecordValue, index: number, icon: ReactNode) => (
    <li key={text(item.id, String(index))} className={item.tone ? `is-${text(item.tone)}` : ""}>
      <span className="desk-work-icon" aria-hidden="true">
        {icon}
      </span>
      <div>
        <b>
          {item.url ? (
            <a href={text(item.url)} target="_blank" rel="noopener noreferrer">
              {text(item.title)} <ExternalLink size={12} />
            </a>
          ) : (
            text(item.title)
          )}
        </b>
        {!!text(item.detail, "") && <p>{text(item.detail)}</p>}
        {Boolean(item.manual) && (
          <small>
            Logged {shortDate(item.at)}
            {text(item.by, "") ? ` by ${text(item.by)}` : ""}
          </small>
        )}
      </div>
      {canEdit && Boolean(item.manual) && (
        <button
          className="desk-icon-button desk-remove"
          aria-label={`Remove ${text(item.title)}`}
          title="Remove from the work log"
          onClick={() =>
            void change({ action: "remove-work", workspaceId: client.workspaceId, id: item.id }).catch((problem) =>
              setError((problem as Error).message),
            )
          }
        >
          <Trash2 size={14} />
        </button>
      )}
    </li>
  );

  return (
    <div className="desk-clients">
      <ul className="desk-client-list" aria-label="Clients">
        {clients.map((row, index) => {
          const [word, wordTone] = statusWords[text(row.status)] || ["", ""];
          const on = row.workspaceId === client.workspaceId;
          return (
            <li key={text(row.workspaceId)} style={{ animationDelay: `${Math.min(index, 10) * 45}ms` }}>
              <button className={`desk-client${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => setChosen(text(row.workspaceId))}>
                <span className="desk-client-tile">{text(row.name).slice(0, 1).toUpperCase()}</span>
                <span className="desk-client-text">
                  <b>{text(row.name)}</b>
                  <small>{text(row.industry, "") || site(row.websiteUrl) || "Client"}</small>
                  <span className={`desk-pill ${wordTone}`}>{word}</span>
                </span>
                <span className="desk-client-figures">
                  <b>{amount(object(row.results).sent)}</b>
                  <small>emails sent</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <section className="adm-panel desk-client-detail" key={text(client.workspaceId)}>
        <header className="desk-client-head">
          <span className="desk-client-tile is-large">{text(client.name).slice(0, 1).toUpperCase()}</span>
          <div>
            <p>
              Client since {shortDate(client.clientSince)}
              {plan.name ? ` · ${text(plan.name)}` : ""}
              {plan.periodEnd ? ` · ${plan.live ? "runs until" : "ended"} ${shortDate(plan.periodEnd)}` : ""}
            </p>
            <h2>
              {text(client.name)} <span className={`desk-pill ${statusTone}`}>{statusWord}</span>
            </h2>
            {site(client.websiteUrl) ? (
              <a href={text(client.websiteUrl)} target="_blank" rel="noopener noreferrer">
                {site(client.websiteUrl)} <ExternalLink size={12} />
              </a>
            ) : (
              <span className="muted">No website on file</span>
            )}
            {!!text(client.summary, "") && <p className="desk-client-summary">{text(client.summary)}</p>}
          </div>
          {canEdit && (
            <button className="primary desk-add-work" onClick={addWork}>
              <Plus size={15} /> Add work
            </button>
          )}
        </header>

        <ul className="desk-client-stats">
          <li>
            <span>Businesses found</span>
            <strong>{amount(results.leads)}</strong>
          </li>
          <li>
            <span>Emails sent</span>
            <strong>{amount(results.sent)}</strong>
            <small>{amount(results.sentWeek)} in the last 7 days</small>
          </li>
          <li>
            <span>Replies</span>
            <strong>{amount(results.replies)}</strong>
          </li>
          <li className={number(results.interested) ? "is-good" : ""}>
            <span>Interested</span>
            <strong>{amount(results.interested)}</strong>
            <small>Asked for prices, info or a meeting</small>
          </li>
        </ul>

        <div className="desk-work">
          <section>
            <h3>
              <Rocket size={16} aria-hidden="true" /> What we’re doing
            </h3>
            <ul className="desk-work-list">
              {rows(client.doing).map((item, index) => workItem(item, index, <CircleDot size={14} />))}
            </ul>
          </section>
          <section>
            <h3>
              <Hammer size={16} aria-hidden="true" /> What we’ve built
            </h3>
            {rows(client.built).length ? (
              <ul className="desk-work-list is-built">
                {rows(client.built).map((item, index) => workItem(item, index, <Check size={14} />))}
              </ul>
            ) : (
              <p className="caller-panel-note">Nothing recorded yet.{canEdit ? " Use Add work to log it." : ""}</p>
            )}
          </section>
        </div>

        <div className="desk-client-foot">
          <section>
            <h3>Setup</h3>
            <ol className="desk-setup">
              {rows(object(client.setup).steps).map((step) => (
                <li key={text(step.id)} className={step.done ? "is-done" : ""}>
                  <i aria-hidden="true">{step.done ? <Check size={11} /> : null}</i>
                  {text(step.label)}
                </li>
              ))}
            </ol>
          </section>
          <section>
            <h3>Recent milestones</h3>
            {rows(client.activity).length ? (
              <ol className="desk-timeline">
                {rows(client.activity).map((item, index) => (
                  <li key={index}>
                    <b>{text(item.label)}</b>
                    <small>{shortDate(item.at)}</small>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="caller-panel-note">No milestones recorded yet.</p>
            )}
          </section>
        </div>
        {error && <p className="desk-note is-warn">{error}</p>}
      </section>
      {dialog && <ActionDialog dialog={dialog} close={() => setDialog(null)} />}
    </div>
  );
}
