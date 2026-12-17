"use client";
// Settings → Call desk → What the client sees: the five show-up emails for a made-up booked client.
import { useEffect, useState } from "react";
import { LoaderCircle, Monitor, Smartphone } from "lucide-react";
import { api, rows, text, type RecordValue } from "./data";
import { showUpStepNames } from "./caller-show-up";

export function ShowUpPreview({
  workspaceId,
  saved,
}: {
  workspaceId: string;
  saved: string;
}) {
  const [data, setData] = useState<RecordValue | null>(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState("E1");
  const [phone, setPhone] = useState(false);
  // Reads again after a save, so the emails always show the saved settings.
  useEffect(() => {
    let current = true;
    api(
      `/api/platform/admin/call-desk/emails?workspaceId=${encodeURIComponent(workspaceId)}`,
    )
      .then((result) => {
        if (!current) return;
        setData(result);
        setError("");
      })
      .catch((problem) => current && setError((problem as Error).message));
    return () => {
      current = false;
    };
  }, [workspaceId, saved]);
  const emails = rows(data?.emails);
  const email = emails.find((item) => item.step === step) ?? emails[0];

  return (
    <div className="desk-settings-block" id="client-emails">
      <div className="desk-emails-head">
        <div>
          <strong>What the client sees</strong>
          <p>
            The five emails as they arrive, using your saved settings and a
            made-up client, {text(data?.company, "Mokoena Builders")}.
          </p>
        </div>
        <div className="desk-emails-size" role="group" aria-label="Screen size">
          <button
            type="button"
            aria-pressed={!phone}
            onClick={() => setPhone(false)}
          >
            <Monitor size={15} /> Computer
          </button>
          <button
            type="button"
            aria-pressed={phone}
            onClick={() => setPhone(true)}
          >
            <Smartphone size={15} /> Phone
          </button>
        </div>
      </div>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {!email && !error && (
        <p className="muted">
          <LoaderCircle className="spin" size={15} /> Loading the emails…
        </p>
      )}
      {email && (
        <>
          <div
            className="desk-emails-tabs"
            role="group"
            aria-label="Show-up emails"
          >
            {emails.map((item) => (
              <button
                type="button"
                key={text(item.step)}
                aria-pressed={item === email}
                onClick={() => setStep(text(item.step))}
              >
                <b>{text(item.step)}</b>
                <span>{showUpStepNames[text(item.step)]}</span>
              </button>
            ))}
          </div>
          <dl className="desk-emails-meta">
            <div>
              <dt>From</dt>
              <dd>{text(data?.from)}</dd>
            </div>
            <div>
              <dt>Subject</dt>
              <dd>{text(email.subject)}</dd>
            </div>
            <div>
              <dt>Preview</dt>
              <dd>{text(email.preview)}</dd>
            </div>
            <div>
              <dt>Arrives</dt>
              <dd>
                {text(email.when)}, for a call on a{" "}
                {new Date(String(data?.callAt)).toLocaleDateString("en-ZA", {
                  weekday: "long",
                  timeZone: "Africa/Johannesburg",
                })}{" "}
                at 15:00
              </dd>
            </div>
          </dl>
          {text(email.note, "") && (
            <p className="desk-emails-note">{text(email.note)}</p>
          )}
          <div className={`desk-emails-frame${phone ? " is-phone" : ""}`}>
            <iframe
              key={text(email.step)}
              title={`${text(email.step)} as the client sees it`}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              srcDoc={text(email.html).replace(
                "<head>",
                '<head><base target="_blank">',
              )}
            />
          </div>
        </>
      )}
    </div>
  );
}
