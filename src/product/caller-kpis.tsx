"use client";
import { Gauge, Settings2 } from "lucide-react";
import { number, rows, text, type RecordValue } from "./data";
import { Panel } from "./admin-ui";

const statusText: Record<string, string> = {
  ON_TRACK: "On track",
  AT_RISK: "At risk",
  BEHIND: "Behind",
  NO_DATA: "No data yet",
};
const tone: Record<string, string> = {
  ON_TRACK: "is-good",
  AT_RISK: "is-warn",
  BEHIND: "is-bad",
  NO_DATA: "is-quiet",
};

function healthWord(score: number | null) {
  if (score === null) return ["No data yet", "is-quiet"];
  if (score >= 90) return ["Healthy", "is-good"];
  if (score >= 70) return ["Needs attention", "is-warn"];
  return ["Off target", "is-bad"];
}

export function CallerKpis({
  kpis,
  canEdit,
  onEdit,
}: {
  kpis: RecordValue;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const items = rows(kpis.items);
  const score = kpis.score === null || kpis.score === undefined ? null : number(kpis.score);
  const [word, wordTone] = healthWord(score);
  const progress = number(kpis.progress);
  const weekShare = Math.round((progress / 5) * 100);
  const value = (item: RecordValue, raw: unknown) =>
    raw === null || raw === undefined
      ? "—"
      : item.unit === "percent"
        ? `${number(raw)}%`
        : Math.round(number(raw)).toLocaleString("en-ZA");

  return (
    <div className="desk-kpis">
      <Panel className={`desk-health ${wordTone}`}>
        <div className="desk-health-top">
          <span className="desk-health-icon" aria-hidden="true">
            <Gauge size={22} />
          </span>
          <div>
            <p className="desk-health-label">Desk health</p>
            <h2>
              {score === null ? "—" : `${score}%`} <span className={`desk-pill ${wordTone}`}>{word}</span>
            </h2>
            <p className="desk-health-detail">
              {number(kpis.rated)
                ? `${number(kpis.onTrack)} of ${number(kpis.rated)} targets on track.`
                : "Targets light up once calls are logged."}{" "}
              The week is {weekShare}% through ({progress.toLocaleString("en-ZA", { maximumFractionDigits: 1 })} of 5
              working days).
            </p>
          </div>
          {canEdit && (
            <button className="desk-edit-targets" onClick={onEdit}>
              <Settings2 size={15} /> Set targets
            </button>
          )}
        </div>
        <div
          className="desk-health-bar"
          role="meter"
          aria-label="Desk health"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={score ?? 0}
        >
          <i style={{ width: `${score ?? 0}%` }} />
          <span className="desk-health-mark" style={{ left: "70%" }} title="70%: needs attention below this" />
          <span className="desk-health-mark" style={{ left: "90%" }} title="90%: healthy from here" />
        </div>
        <div className="desk-health-scale" aria-hidden="true">
          <span>Off target</span>
          <span style={{ left: "70%" }}>Needs attention</span>
          <span style={{ left: "90%" }}>Healthy</span>
        </div>
        <ul className="desk-health-segments" aria-label="Targets at a glance">
          {items.map((item) => (
            <li key={text(item.id)} className={tone[text(item.status)]} title={`${text(item.label)}: ${statusText[text(item.status)]}`}>
              <i />
              <span>{text(item.label)}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Targets"
        detail="Weekly targets are paced by working days (Monday to Friday, 08:00–17:00). On track means you are at or ahead of where you should be by now."
        className="desk-targets"
      >
        <ul className="desk-target-list">
          {items.map((item) => {
            const target = number(item.target);
            const actual = item.actual === null || item.actual === undefined ? null : number(item.actual);
            const fill = actual === null || !target ? 0 : Math.min(100, (actual / target) * 100);
            const pace = item.unit === "count" && target ? Math.min(100, (number(item.expected) / target) * 100) : null;
            const history = Array.isArray(item.history) ? item.history : [];
            return (
              <li key={text(item.id)} className={tone[text(item.status)]}>
                <div className="desk-target-name">
                  <b>{text(item.label)}</b>
                  <small>
                    {text(item.detail)} · {text(item.period).toLowerCase()}
                  </small>
                </div>
                <div className="desk-target-figure">
                  <strong>{value(item, actual)}</strong>
                  <small>of {value(item, target)}</small>
                </div>
                <div className="desk-target-track">
                  <span
                    className="desk-target-bar"
                    role="meter"
                    aria-label={`${text(item.label)} against its target`}
                    aria-valuemin={0}
                    aria-valuemax={target}
                    aria-valuenow={actual ?? 0}
                  >
                    <i style={{ width: `${fill}%` }} />
                    {pace !== null && pace > 0 && pace < 100 && (
                      <span className="desk-pace" style={{ left: `${pace}%` }} title={`Where you should be by now: ${Math.round(number(item.expected))}`} />
                    )}
                  </span>
                  {pace !== null && (
                    <small>
                      Pace now: {Math.round(number(item.expected)).toLocaleString("en-ZA")}
                    </small>
                  )}
                </div>
                <span className={`desk-pill ${tone[text(item.status)]}`}>{statusText[text(item.status)]}</span>
                <span className="desk-history" title="The last 4 weeks, oldest first">
                  {[...history].reverse().map((hit, index) => (
                    <i
                      key={index}
                      className={hit === true ? "is-hit" : hit === false ? "is-miss" : ""}
                      title={hit === true ? "Target hit" : hit === false ? "Target missed" : "No data"}
                    />
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="caller-panel-note">
          The four dots are the last four weeks, oldest first: filled when that week hit its target. Phone outcomes are
          caller-reported; held, no-show and billable come from the outcomes recorded on Today.
        </p>
      </Panel>
    </div>
  );
}
