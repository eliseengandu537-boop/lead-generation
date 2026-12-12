"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import type { Device, Call } from "@twilio/voice-sdk";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  ChevronDown,
  Clock3,
  Download,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Pencil,
  Phone,
  PhoneOff,
  Plus,
  Radar,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  api,
  date,
  label,
  number,
  object,
  rows,
  text,
  type RecordValue,
} from "./data";
import {
  ActionDialog,
  Badge,
  Empty,
  Loading,
  type Dialog,
} from "./primitives";
import { ThemeToggle } from "./theme";
import { GlassBackdrop, GlassBrand, PillNav, RailButton } from "./glass-nav";
import { Panel, Tabs, compact } from "./admin-ui";
import { CallerMeeting } from "./caller-meeting";
import { CallerToday } from "./caller-today";
import { CallerKpis } from "./caller-kpis";
import { CallerClients } from "./caller-clients";
import { ShowUpDetailsDialog, ShowUpResults, ShowUpSettingsDialog } from "./caller-show-up";
import {
  areaSuggestions,
  businessSuggestions,
  matchesProspectingScope,
} from "@/platform/calling/prospect-search";

const tabs = [
  ["today", "Today"],
  ["leads", "Find leads"],
  ["calls", "My calls"],
  ["bookings", "My meetings"],
  ["clients", "Clients"],
  ["kpis", "KPIs"],
] as const;
const terminal = [
  "COMPLETED",
  "BUSY",
  "NO_ANSWER",
  "FAILED",
  "CANCELED",
  "EXPIRED",
];
const allowedPhone = (lead: RecordValue) =>
  Boolean(lead.phone) &&
  !lead.doNotCall &&
  !lead.unsubscribedAt &&
  !["ARCHIVED", "UNSUBSCRIBED"].includes(text(lead.status));
const timestamp = (value: unknown) =>
  value ? new Date(String(value)).getTime() : 0;
const sastDate = (value: unknown) =>
  new Date(String(value)).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
/** Weekday, day and month of a meeting in South African time, for the date chip. */
const sastParts = (value: unknown) => {
  const at = new Date(String(value));
  const part = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", ...options });
  return [
    part({ weekday: "short" }),
    part({ day: "numeric" }),
    part({ month: "short" }),
  ];
};
function greeting() {
  const hour = Number(
    new Date().toLocaleString("en-ZA", {
      timeZone: "Africa/Johannesburg",
      hour: "numeric",
      hourCycle: "h23",
    }),
  );
  return hour < 12
    ? "Good morning"
    : hour < 17
      ? "Good afternoon"
      : "Good evening";
}

export default function CallerDashboard() {
  const [session, setSession] = useState<RecordValue>({}),
    [workspace, setWorkspace] = useState("");
  const [data, setData] = useState<RecordValue>({}),
    [tab, setTab] = useState("today");
  const [busy, setBusy] = useState(false),
    [searching, setSearching] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("READY"),
    [query, setQuery] = useState(""),
    [industry, setIndustry] = useState(""),
    [city, setCity] = useState("South Africa");
  const [showUpDialog, setShowUpDialog] = useState<
    { kind: "details"; booking: RecordValue } | { kind: "settings" } | null
  >(null);
  const [dialog, setDialog] = useState<Dialog | null>(null),
    [meeting, setMeeting] = useState<{
      lead: RecordValue;
      callId?: string;
    } | null>(null);
  const [active, setActive] = useState<RecordValue | null>(null),
    [callState, setCallState] = useState("");
  const [notes, setNotes] = useState(""),
    [muted, setMuted] = useState(false);
  const device = useRef<Device | null>(null),
    connection = useRef<Call | null>(null),
    currentWorkspace = useRef("");
  const autoRequested = useRef(new Set<string>());
  const refresh = useCallback(async () => {
    if (!workspace) return;
    const result = await api(`/api/platform/${workspace}/caller`);
    if (currentWorkspace.current === workspace) setData(result);
  }, [workspace]);
  useEffect(() => {
    const controller = new AbortController();
    void api(
      "/api/platform/caller/session",
      "GET",
      undefined,
      controller.signal,
    )
      .then((result) => {
        setSession(result);
        setWorkspace(text(rows(result.businesses)[0]?.workspaceId, ""));
      })
      .catch((problem) => {
        if (!controller.signal.aborted) setError(problem.message);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    currentWorkspace.current = workspace;
    setData({});
    setError("");
    setActive(null);
    setNotes("");
    void refresh().catch((problem) => setError(problem.message));
  }, [workspace, refresh]);
  useEffect(() => {
    if (!workspace) return;
    const interval = setInterval(
      () => {
        if (document.visibilityState === "visible")
          void refresh().catch((problem) => setError(problem.message));
      },
      active ||
        rows(object(data.prospecting).searches).some((run) =>
          ["QUEUED", "RUNNING"].includes(text(run.status)),
        )
        ? 5000
        : 30000,
    );
    return () => clearInterval(interval);
  }, [workspace, active, data.prospecting, refresh]);
  useEffect(() => {
    if (
      !data.business ||
      !object(data.prospecting).enabled ||
      number(object(data.totals).ready) >= 5 ||
      autoRequested.current.has(workspace)
    )
      return;
    autoRequested.current.add(workspace);
    void api(`/api/platform/${workspace}/caller/prospects`, "POST", {
      industry: "ALL",
      city: "South Africa",
      requestId: crypto.randomUUID(),
    })
      .then(() => refresh())
      .catch((problem) => setError(problem.message));
  }, [data, workspace, refresh]);
  useEffect(
    () => () => {
      connection.current?.disconnect();
      device.current?.destroy();
    },
    [],
  );
  useEffect(() => {
    if (
      !active ||
      active.mode !== "BROWSER" ||
      ["Disconnected", "Failed"].includes(callState)
    )
      return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active, callState]);
  const user = object(session.user),
    prospecting = object(data.prospecting);
  const leads = rows(data.leads),
    calls = rows(data.calls),
    bookings = rows(data.bookings);
  const activeRecord = calls.find((call) => call.id === active?.callId),
    activeLead = leads.find((lead) => lead.id === activeRecord?.leadId);
  const readyIds = useMemo(
    () =>
      new Set(
        Array.isArray(data.readyLeadIds) ? data.readyLeadIds.map(String) : [],
      ),
    [data.readyLeadIds],
  );
  const ready = useMemo(
    () => rows(data.leads).filter((lead) => readyIds.has(text(lead.id))),
    [data.leads, readyIds],
  );
  const callbacks = leads.filter(
    (lead) => allowedPhone(lead) && lead.salesQualification === "CALLBACK",
  );
  const shown = leads
    .filter(
      (lead) =>
        filter === "ALL" ||
        (filter === "CALLBACK"
          ? lead.salesQualification === "CALLBACK"
          : readyIds.has(text(lead.id))),
    )
    .filter((lead) =>
      [lead.company, lead.name, lead.phone, lead.location]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .filter((lead) =>
      matchesProspectingScope(lead, {
        categories: [industry],
        cities: [city],
        requireMissingWebsite: false,
      }),
    );
  const searches = rows(prospecting.searches),
    running = searches.find((run) =>
      ["QUEUED", "RUNNING"].includes(text(run.status)),
    );
  async function act(input: RecordValue) {
    const result = await api(`/api/platform/${workspace}/caller`, "POST", {
      ...input,
      requestId: input.requestId || crypto.randomUUID(),
    });
    setNotice(text(result.message, "Saved."));
    await refresh();
    return result;
  }
  async function findMore() {
    if (searching) return;
    setSearching(true);
    setError("");
    try {
      const result = await api(
        `/api/platform/${workspace}/caller/prospects`,
        "POST",
        { industry, city, requestId: crypto.randomUUID() },
      );
      setNotice(text(result.message));
      await refresh();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSearching(false);
    }
  }
  function addLead(lead?: RecordValue) {
    const requestId = crypto.randomUUID();
    setDialog({
      title: lead ? "Edit prospect" : "Add a prospect",
      initial: lead,
      fields: [
        { name: "company", label: "Business name", required: true },
        { name: "name", label: "Contact person" },
        {
          name: "phone",
          label: "Business phone",
          required: true,
          placeholder: "+27 82 123 4567",
        },
        { name: "location", label: "City / area" },
        {
          name: "industry",
          label: "Business type",
          placeholder: "For example, plumber, dentist or restaurant",
        },
        { name: "notes", label: "Notes", type: "textarea" },
      ],
      submit: (fields) =>
        act({
          ...fields,
          action: lead ? "edit-lead" : "add-lead",
          ...(lead ? { id: lead.id } : {}),
          requestId,
        }),
    });
  }
  async function dial(lead: RecordValue) {
    if (active || busy) return;
    setBusy(true);
    setError("");
    setNotes("");
    let prepared: RecordValue | null = null;
    try {
      const mode = object(data.voice).ready ? "BROWSER" : "PHONE";
      prepared = await act({ action: "prepare-call", leadId: lead.id, mode });
      setActive(prepared);
      if (mode === "PHONE") {
        setTab("calls");
        return;
      }
      setCallState("Connecting microphone…");
      const { Device } = await import("@twilio/voice-sdk");
      device.current?.destroy();
      const nextDevice = new Device(text(prepared.token), {
        closeProtection: true,
      });
      device.current = nextDevice;
      nextDevice.on("error", (problem) => {
        setError(problem.message || "Calling connection failed.");
        setCallState("Failed");
      });
      const call = await nextDevice.connect({
        params: {
          CallRecordId: text(prepared.callId),
          CallNonce: text(prepared.nonce),
        },
      });
      connection.current = call;
      call.on("ringing", () => setCallState("Ringing"));
      call.on("accept", () => setCallState("Browser audio ready"));
      call.on("disconnect", () => {
        setCallState("Disconnected");
        connection.current = null;
        void refresh();
      });
      call.on("error", (problem) => {
        setError(problem.message || "Call failed.");
        setCallState("Failed");
        void refresh();
      });
      setCallState("Dialling");
      setTab("calls");
    } catch (problem) {
      setError((problem as Error).message);
      setCallState("Failed");
      device.current?.destroy();
      device.current = null;
      if (prepared?.callId)
        await act({ action: "abandon-call", id: prepared.callId }).catch(
          () => undefined,
        );
      setActive(null);
    } finally {
      setBusy(false);
    }
  }
  function closeCall() {
    connection.current?.disconnect();
    device.current?.destroy();
    connection.current = null;
    device.current = null;
    setActive(null);
    setNotes("");
    setMuted(false);
  }
  async function saveOutcome(
    call: RecordValue,
    lead: RecordValue | undefined,
    outcome: string,
    memo = notes,
    callbackAt?: string,
  ) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await act({
        action: "call-outcome",
        id: call.id,
        outcome,
        notes: memo,
        ...(callbackAt ? { callbackAt } : {}),
      });
      closeCall();
      if (outcome === "QUALIFIED" && lead)
        setMeeting({ lead, callId: text(call.id) });
      else
        setNotice(
          outcome === "NO_ANSWER"
            ? "No answer recorded. A follow-up reminder is set for tomorrow."
            : "Outcome saved. This number has left Ready leads; the next prospect is ready.",
        );
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function callback(call: RecordValue, lead: RecordValue | undefined) {
    setDialog({
      title: "Schedule a callback",
      detail:
        "Choose the time agreed with the prospect. It will appear in your callback list.",
      fields: [
        {
          name: "callbackAt",
          label: "Callback time (your local time)",
          type: "datetime-local",
          required: true,
        },
        {
          name: "notes",
          label: "Callback notes",
          type: "textarea",
          value: notes,
        },
      ],
      submit: async (fields) => {
        const saved = await saveOutcome(
          call,
          lead,
          "CALLBACK",
          text(fields.notes, "Callback requested by prospect."),
          new Date(String(fields.callbackAt)).toISOString(),
        );
        if (!saved)
          throw new Error(
            "The callback could not be saved. Check the time and try again.",
          );
      },
    });
  }
  const billableField = {
    name: "billable",
    label: "Billable (if held)",
    type: "select" as const,
    required: true,
    value: "yes",
    options: [
      { value: "yes", label: "Yes: a decision maker joined and it was a real opportunity" },
      { value: "no", label: "No: wrong person, not a fit, or not worth billing" },
    ],
  };
  function updateBooking(booking: RecordValue) {
    const calendly = booking.source === "CALENDLY";
    setDialog({
      title: "Update meeting",
      detail: calendly
        ? "Booked in Calendly: cancel or move it there. Here you record whether it was held."
        : undefined,
      initial: {
        ...booking,
        billable: booking.billable === false ? "no" : "yes",
      },
      fields: [
        {
          name: "status",
          label: "Meeting status",
          type: "select",
          required: true,
          options: (calendly
            ? ["SCHEDULED", "COMPLETED", "NO_SHOW"]
            : ["SCHEDULED", "COMPLETED", "CANCELED", "NO_SHOW"]
          ).map((value) => ({
            value,
            label: value === "COMPLETED" ? "Held" : label(value),
          })),
        },
        billableField,
      ],
      submit: (fields) =>
        act({
          action: "update-booking",
          id: booking.id,
          version: booking.version,
          status: fields.status,
          ...(fields.status === "COMPLETED"
            ? { billable: fields.billable !== "no" }
            : {}),
        }),
    });
  }
  async function confirmBooking(booking: RecordValue, confirmed: boolean) {
    setError("");
    try {
      await act({ action: "confirm-booking", id: booking.id, confirmed });
    } catch (problem) {
      setError((problem as Error).message);
    }
  }
  function markHeld(booking: RecordValue) {
    setDialog({
      title: `Held · ${text(object(booking.lead).company)}`,
      detail: "The discovery call happened. Does it count as billable?",
      submitLabel: "Save as held",
      fields: [billableField],
      submit: (fields) =>
        act({
          action: "update-booking",
          id: booking.id,
          version: booking.version,
          status: "COMPLETED",
          billable: fields.billable !== "no",
        }),
    });
  }
  async function markNoShow(booking: RecordValue) {
    setError("");
    try {
      await act({
        action: "update-booking",
        id: booking.id,
        version: booking.version,
        status: "NO_SHOW",
      });
      setNotice("Marked as a no show. It is on your rebook list.");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }
  async function startShowUp(booking: RecordValue) {
    setError("");
    try {
      await act({ action: "show-up-details", bookingId: booking.id, details: { started: true } });
    } catch (problem) {
      setError((problem as Error).message);
    }
  }
  function editTargets() {
    const targets = object(object(data.desk).targets);
    const field = (name: string, title: string, max: number) => ({
      name,
      label: title,
      type: "number" as const,
      required: true,
      min: 1,
      max,
      value: number(targets[name]),
    });
    setDialog({
      title: "Desk targets",
      detail:
        "What the KPI health bar measures against. Daily targets count working days, Monday to Friday.",
      submitLabel: "Save targets",
      fields: [
        field("dialsPerDay", "Dials per working day", 1000),
        field("spokeToPerDay", "Spoke to per working day", 500),
        field("bookedPerWeek", "Discovery calls booked per week", 500),
        field("heldPerWeek", "Calls held per week", 500),
        field("billablePerWeek", "Billable calls per week", 500),
        field("showRatePercent", "Show rate target (%)", 100),
        field("confirmedPercent", "Confirmed before the call (%)", 100),
      ],
      submit: (fields) =>
        act({
          action: "set-kpi-targets",
          targets: Object.fromEntries(
            Object.entries(fields).map(([key, value]) => [key, Math.round(Number(value))]),
          ),
        }),
    });
  }
  const callAction = (lead: RecordValue, prominent = false) => (
    <button
      className={prominent ? "primary" : ""}
      disabled={busy || !!active || !allowedPhone(lead)}
      onClick={() => void dial(lead)}
    >
      <Phone size={16} />
      Call {prominent ? "this business" : "now"}
    </button>
  );
  const leadCard = (lead: RecordValue, featured = false) => (
    <article
      className={`surface caller-prospect-card${featured ? " is-featured" : ""}`}
      key={text(lead.id)}
    >
      <div className="caller-prospect-heading">
        <span className="caller-business-icon" aria-hidden="true">
          {text(lead.company).slice(0, 1)}
        </span>
        <div>
          <p className="caller-prospect-kicker">
            {featured && <b className="caller-up-next">Up next</b>}
            {text(lead.industry, "Local business")}
          </p>
          <h3>{text(lead.company)}</h3>
          <p className="caller-prospect-place">
            <MapPin size={13} aria-hidden="true" />
            {text(lead.location, "South Africa")}
          </p>
        </div>
        <Badge
          value={
            lead.websitePresence === "NO_WEBSITE_LISTED"
              ? "NO_WEBSITE_LISTED"
              : lead.websitePresence === "WEBSITE_LISTED"
                ? "WEBSITE_LISTED"
                : lead.salesQualification
          }
        />
      </div>
      <div className="caller-prospect-contact">
        <Phone size={featured ? 18 : 15} aria-hidden="true" />
        <b>{text(lead.phone, "Add a phone number")}</b>
        {!!lead.name && <span>{text(lead.name)}</span>}
      </div>
      {lead.salesQualification === "CALLBACK" && (
        <p
          className={`caller-followup${timestamp(lead.callbackAt) <= Date.now() ? " is-due" : ""}`}
        >
          <Clock3 size={14} aria-hidden="true" />
          Callback: {sastDate(lead.callbackAt)} SAST
        </p>
      )}
      <div className="caller-actions">
        {callAction(lead, true)}
        <button onClick={() => setMeeting({ lead })}>
          <CalendarDays size={16} />
          Book meeting
        </button>
        {featured ? (
          <button onClick={() => addLead(lead)}>Edit details</button>
        ) : (
          <button
            className="caller-edit"
            aria-label="Edit details"
            title="Edit details"
            onClick={() => addLead(lead)}
          >
            <Pencil size={15} />
          </button>
        )}
      </div>
      <details className="caller-research-details">
        <summary>Research notes & call prompts</summary>
        <p>
          {text(
            lead.notes,
            "Introduce yourself, ask who handles the business’s online enquiries, and check whether a website consultation would be useful.",
          )}
        </p>
        <ul>
          <li>Do you already have a business website?</li>
          <li>How do customers book or enquire at the moment?</li>
          <li>Would a short website consultation with Monettic help?</li>
        </ul>
        {["NO_WEBSITE_LISTED", "WEBSITE_LISTED"].includes(
          text(lead.websitePresence),
        ) && (
          <small>
            Source: Overture Maps places ·{" "}
            {text(object(lead.websiteEvidence).release)}.{" "}
            {lead.websitePresence === "NO_WEBSITE_LISTED"
              ? "No website was listed; confirm with the owner."
              : "A website is listed in the source."}{" "}
            Contact details and buying interest need confirmation on the call.
          </small>
        )}
      </details>
    </article>
  );
  const firstName = text(user.name, "").split(" ")[0] || "there";
  const initials =
    text(user.name, "")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "M";
  const upcoming = bookings.filter(
    (booking) =>
      booking.status === "SCHEDULED" && timestamp(booking.startAt) >= Date.now(),
  ).length;
  const desk = object(data.desk);
  const showUpSettings = object(object(data.showUp).settings);
  const deskAttention =
    rows(desk.toConfirm).filter((row) => !row.confirmedAt).length +
    rows(desk.needsOutcome).length;
  const heads: Record<string, [string, string]> = {
    today: [
      "Today",
      `${greeting()}, ${firstName}. Confirm your booked calls, rebook no-shows and work the call queue.`,
    ],
    leads: [
      "Find leads",
      "Your calling queue: ready numbers, callbacks and new research.",
    ],
    calls: [
      "My calls",
      "Every conversation you logged, with its outcome and next step.",
    ],
    bookings: [
      "My meetings",
      "Meetings you arranged. All times are South African time (SAST).",
    ],
    clients: [
      "Clients",
      "Everyone we work for: what we’re doing for them now and what we’ve built.",
    ],
    kpis: [
      "KPIs",
      "Are we hitting our targets? The health bar adds up every target for this week.",
    ],
  };
  const [headTitle, headDetail] = heads[tab] || heads.today;
  const openCallbacks = () => {
    setFilter("CALLBACK");
    setTab("leads");
  };
  return (
    <div className="caller-desk adm-v2 glass">
      <GlassBackdrop />
      <header className="g-top">
        <div className="g-brand-group">
          <GlassBrand href="/caller" />
          {Boolean(user.agencyAdmin) && (
            <label className="g-workspace">
              <Building2 size={15} />
              <select
                aria-label="Preview calling queue"
                value={workspace}
                disabled={!!active || busy}
                onChange={(event) => setWorkspace(event.target.value)}
              >
                {rows(session.businesses).map((business) => (
                  <option
                    key={text(business.workspaceId)}
                    value={text(business.workspaceId)}
                  >
                    {text(business.name)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <PillNav
          label="Call desk sections"
          active={tab}
          onSelect={setTab}
          items={tabs.map(([id, title]) => ({
            id,
            label: title,
            badge:
              id === "today" && deskAttention > 0 ? (
                <span className="nav-count">{compact(deskAttention)}</span>
              ) : id === "leads" && ready.length > 0 ? (
                <span className="nav-count">{compact(ready.length)}</span>
              ) : id === "bookings" && upcoming > 0 ? (
                <span className="nav-count">{compact(upcoming)}</span>
              ) : null,
          }))}
        />
        <div className="g-actions">
          <button
            className="g-round"
            aria-label="Refresh dashboard"
            title="Refresh"
            onClick={() =>
              void refresh().catch((problem) => setError(problem.message))
            }
          >
            <RefreshCw size={17} />
          </button>
          <span
            className="g-avatar"
            title={[text(user.name, ""), text(user.email, "")]
              .filter(Boolean)
              .join(" · ")}
          >
            {initials}
          </span>
        </div>
      </header>
      <div className="g-body">
        <aside className="g-rail" aria-label="Quick actions">
          <RailButton
            label="Add a prospect"
            icon={<Plus size={18} />}
            onClick={() => addLead()}
          />
          <RailButton
            label="Callbacks"
            icon={<Clock3 size={18} />}
            active={tab === "leads" && filter === "CALLBACK"}
            onClick={openCallbacks}
          />
          {Boolean(user.agencyAdmin) && (
            <RailButton
              label="Back to administration"
              icon={<ArrowLeft size={18} />}
              href="/admin"
            />
          )}
          <span className="g-rail-divider" aria-hidden="true" />
          <ThemeToggle compact />
          <RailButton
            label="Sign out"
            icon={<LogOut size={18} />}
            onClick={() => void signOut({ callbackUrl: "/login" })}
          />
        </aside>
        <div className="g-main">
          <main id="main-content" className="page-content caller-content">
            <div className="adm-head">
              <div>
                <h1>{headTitle}</h1>
                <p suppressHydrationWarning>{headDetail}</p>
              </div>
              <div className="adm-head-actions">
                {tab === "today" && (
                  <button className="primary" onClick={() => setTab("leads")}>
                    <Phone size={16} />
                    Start calling
                  </button>
                )}
                {tab === "leads" && (
                  <button className="primary" onClick={() => addLead()}>
                    <Plus size={16} />
                    Add prospect
                  </button>
                )}
                {tab === "calls" && (
                  <button onClick={() => setTab("leads")}>
                    Find a business to call <ArrowRight size={16} />
                  </button>
                )}
              </div>
            </div>
            {error && (
              <div className="alert error" role="alert">
                {error}
                <button
                  className="icon-button"
                  aria-label="Dismiss error"
                  onClick={() => setError("")}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {notice && (
              <div className="alert" role="status">
                {notice}
                <button
                  className="icon-button"
                  aria-label="Dismiss notification"
                  onClick={() => setNotice("")}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {active && (
              <section
                className="surface caller-live-call"
                aria-label="Current call"
              >
                <div className="caller-live-heading">
                  <span className="caller-business-icon is-live">
                    <Phone size={22} />
                  </span>
                  <div>
                    <p className="caller-live-label">
                      <span className="caller-live-dot" aria-hidden="true" />
                      Your conversation
                    </p>
                    <h3>{text(activeLead?.company, "Current prospect")}</h3>
                    <p>
                      {text(active.toNumber)} ·{" "}
                      {active.mode === "PHONE"
                        ? "Phone dialler handoff"
                        : `${callState} · ${label(activeRecord?.status || "PREPARED")}`}
                    </p>
                  </div>
                  <div className="caller-actions">
                    {active.mode === "PHONE" ? (
                      <a
                        className="button primary"
                        href={`tel:${text(active.toNumber)}`}
                      >
                        <Phone size={16} />
                        Open phone dialler
                      </a>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            const value = !muted;
                            connection.current?.mute(value);
                            setMuted(value);
                          }}
                        >
                          {muted ? <MicOff size={16} /> : <Mic size={16} />}
                          {muted ? "Unmute" : "Mute"}
                        </button>
                        <button
                          className="caller-hang-up"
                          onClick={() => connection.current?.disconnect()}
                        >
                          <PhoneOff size={16} />
                          Hang up
                        </button>
                      </>
                    )}
                    {(active.mode === "PHONE" ||
                      ["Disconnected", "Failed"].includes(callState)) && (
                      <button
                        onClick={async () => {
                          if (active.mode === "BROWSER")
                            await act({
                              action: "abandon-call",
                              id: active.callId,
                            }).catch(() => undefined);
                          closeCall();
                        }}
                      >
                        Close call panel
                      </button>
                    )}
                  </div>
                </div>
                <p className="muted">
                  {active.mode === "PHONE"
                    ? "Use your linked phone to speak to the prospect, then record the actual outcome below. Phone activity is caller-reported."
                    : "Wait for the provider’s final status before saving your conversation outcome."}
                </p>
                <label className="caller-call-notes">
                  Conversation notes
                  <textarea
                    aria-label="Conversation notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    rows={3}
                    maxLength={5000}
                    placeholder="Their needs, current website, decision maker and interest in a meeting…"
                  />
                </label>
                <div className="caller-outcomes">
                  {activeRecord &&
                    (active.mode === "PHONE" ||
                      terminal.includes(text(activeRecord.status))) && (
                      <>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            void saveOutcome(
                              activeRecord,
                              activeLead,
                              "QUALIFIED",
                            )
                          }
                        >
                          <CalendarDays size={17} />
                          Interested — book a meeting
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => callback(activeRecord, activeLead)}
                        >
                          <Clock3 size={16} />
                          Call later
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void saveOutcome(
                              activeRecord,
                              activeLead,
                              "NOT_QUALIFIED",
                            )
                          }
                        >
                          Not interested
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void saveOutcome(
                              activeRecord,
                              activeLead,
                              "NO_ANSWER",
                            )
                          }
                        >
                          No answer
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void saveOutcome(
                              activeRecord,
                              activeLead,
                              "DO_NOT_CALL",
                            )
                          }
                        >
                          Do not call
                        </button>
                      </>
                    )}
                </div>
              </section>
            )}
            {!workspace ? (
              Object.keys(session).length ? (
                <Panel>
                  <Empty
                    title="Your calling queue is being assigned"
                    detail="Your administrator will assign the prospect queue. You’ll then see leads, calls and meetings here."
                  />
                </Panel>
              ) : (
                !error && <Loading />
              )
            ) : !data.business ? (
              !error && <Loading />
            ) : (
              <>
                {tab === "today" && (
                  <CallerToday
                    desk={desk}
                    callerName={text(user.name, "")}
                    calling={busy || !!active}
                    canCall={allowedPhone}
                    onCall={(lead) => void dial(lead)}
                    onBook={(lead) => setMeeting({ lead })}
                    onConfirm={(booking, confirmed) =>
                      void confirmBooking(booking, confirmed)
                    }
                    onHeld={markHeld}
                    onNoShow={(booking) => void markNoShow(booking)}
                    onCallbacks={openCallbacks}
                    onFindLeads={() => setTab("leads")}
                    isAdmin={Boolean(user.agencyAdmin)}
                    showUpEnabled={Boolean(showUpSettings.enabled)}
                    onShowUpDetails={(booking) => setShowUpDialog({ kind: "details", booking })}
                    onShowUpStart={(booking) => void startShowUp(booking)}
                    onShowUpSettings={() => setShowUpDialog({ kind: "settings" })}
                  />
                )}
                {tab === "clients" && <CallerClients />}
                {tab === "kpis" && (
                  <>
                    <CallerKpis
                      kpis={object(desk.kpis)}
                      canEdit={Boolean(user.agencyAdmin)}
                      onEdit={editTargets}
                    />
                    <ShowUpResults
                      stats={object(object(data.showUp).stats)}
                      settings={showUpSettings}
                      canEdit={Boolean(user.agencyAdmin)}
                      onSettings={() => setShowUpDialog({ kind: "settings" })}
                    />
                  </>
                )}
                {tab === "leads" && (
                  <>
                    <Panel
                      title="Find your next website opportunity"
                      detail={`Type a business category and a South African town, suburb or province. Leave the type blank to use your sales niches; South Africa searches nationwide. ${prospecting.requireMissingWebsite === false ? "Businesses with and without websites are included." : "Listings need a phone number and no website listed."}`}
                      className="caller-research"
                    >
                      <form
                        className="caller-research-toolbar"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!running && prospecting.enabled) void findMore();
                        }}
                      >
                        <label>
                          Business type
                          <span className="caller-suggested-input">
                            <input
                              aria-label="Business type filter"
                              list="caller-business-suggestions"
                              placeholder="Type any business, e.g. plumbers"
                              maxLength={120}
                              value={industry}
                              onChange={(event) =>
                                setIndustry(event.target.value)
                              }
                            />
                            <ChevronDown
                              size={16}
                              aria-hidden="true"
                              focusable="false"
                            />
                          </span>
                          <datalist id="caller-business-suggestions">
                            {businessSuggestions.map((option) => (
                              <option key={option} value={option} />
                            ))}
                          </datalist>
                        </label>
                        <label>
                          Area
                          <span className="caller-suggested-input">
                            <input
                              aria-label="Prospect area"
                              list="caller-area-suggestions"
                              placeholder="South Africa, province, town or suburb"
                              maxLength={160}
                              value={city}
                              onChange={(event) => setCity(event.target.value)}
                            />
                            <ChevronDown
                              size={16}
                              aria-hidden="true"
                              focusable="false"
                            />
                          </span>
                          <datalist id="caller-area-suggestions">
                            {areaSuggestions.map((option) => (
                              <option key={option} value={option} />
                            ))}
                          </datalist>
                        </label>
                        <button
                          className="primary"
                          type="submit"
                          disabled={
                            searching || !!running || !prospecting.enabled
                          }
                        >
                          <Radar size={16} />
                          {searching || running
                            ? "Finding prospects…"
                            : "Find more leads"}
                        </button>
                      </form>
                      {running && (
                        <p className="caller-research-status" role="status">
                          <span className="caller-status-dot" />
                          {running.status === "RUNNING"
                            ? "Checking public business listings. New prospects will appear here automatically."
                            : "Your search is queued. Research starts when the automation worker is online."}
                        </p>
                      )}
                      {!running && searches[0]?.status === "COMPLETED" && (
                        <p className="caller-panel-note">
                          {text(searches[0].summary)}
                        </p>
                      )}
                      {!running && searches[0]?.status === "FAILED" && (
                        <p className="caller-panel-note">
                          {text(searches[0].error)}
                        </p>
                      )}
                      {!prospecting.enabled && (
                        <p className="caller-panel-note">
                          Your administrator is setting up automatic research.
                          Existing prospects can still be worked here.
                        </p>
                      )}
                    </Panel>
                    <div className="caller-toolbar">
                      <Tabs
                        label="Prospect lists"
                        value={filter}
                        onChange={setFilter}
                        items={[
                          { id: "READY", label: "Ready leads", count: ready.length },
                          {
                            id: "CALLBACK",
                            label: "Callbacks",
                            count: callbacks.length,
                          },
                          {
                            id: "ALL",
                            label: "All leads & history",
                            count: leads.length,
                          },
                        ]}
                      />
                      <div className="search-field">
                        <Search size={16} aria-hidden="true" />
                        <input
                          type="search"
                          aria-label="Search my prospects"
                          placeholder="Search business, phone or area…"
                          value={query}
                          onChange={(event) => setQuery(event.target.value)}
                        />
                      </div>
                    </div>
                    <p className="caller-list-note">
                      <b>{shown.length} prospects</b> ·{" "}
                      {filter === "READY"
                        ? "Numbers leave this list when you save a call outcome. New prospects refill automatically within your daily research limit."
                        : "Only your assigned leads and the available queue are shown."}
                    </p>
                    {shown.length ? (
                      <div className="caller-prospect-grid">
                        {shown.map((lead) => leadCard(lead))}
                      </div>
                    ) : (
                      <Panel>
                        <Empty
                          title={
                            filter === "CALLBACK"
                              ? "No callbacks scheduled"
                              : "No matching prospects yet"
                          }
                          detail={
                            filter === "CALLBACK"
                              ? "Choose Call later after a conversation to set a reminder."
                              : "Find more leads, change your filters, or add a prospect you already know."
                          }
                        />
                      </Panel>
                    )}
                  </>
                )}
                {tab === "calls" && (
                  <Panel
                    title="Your conversations"
                    detail="Record the actual call outcome. An interested prospect can move straight to meeting booking."
                    className="caller-calls"
                  >
                    {calls.length ? (
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Business</th>
                              <th>Phone</th>
                              <th>Call / outcome</th>
                              <th>Next step</th>
                            </tr>
                          </thead>
                          <tbody>
                            {calls.map((call) => {
                              const lead = leads.find(
                                (item) => item.id === call.leadId,
                              );
                              return (
                                <tr key={text(call.id)}>
                                  <td>
                                    <b>{text(object(call.lead).company)}</b>
                                    <small>{date(call.createdAt, true)}</small>
                                  </td>
                                  <td>
                                    {text(call.toNumber)}
                                    <small>
                                      {call.mode === "PHONE"
                                        ? "Phone · caller reported"
                                        : "Browser · provider status"}
                                    </small>
                                  </td>
                                  <td>
                                    <Badge value={call.status} />
                                    <small>
                                      {call.outcome === "UNRECORDED"
                                        ? "Outcome pending"
                                        : label(call.outcome)}
                                    </small>
                                  </td>
                                  <td>
                                    {call.outcome === "QUALIFIED" && lead ? (
                                      <button
                                        onClick={() =>
                                          setMeeting({
                                            lead,
                                            callId: text(call.id),
                                          })
                                        }
                                      >
                                        <CalendarDays size={15} />
                                        Book meeting
                                      </button>
                                    ) : call.outcome === "UNRECORDED" &&
                                      (call.mode === "PHONE" ||
                                        terminal.includes(
                                          text(call.status),
                                        )) ? (
                                      <button
                                        disabled={!!active}
                                        onClick={() => {
                                          setActive({
                                            callId: call.id,
                                            toNumber: call.toNumber,
                                            mode: call.mode,
                                          });
                                          setNotes(text(call.notes, ""));
                                          setCallState("Disconnected");
                                        }}
                                      >
                                        Record outcome
                                      </button>
                                    ) : (
                                      <span className="muted">
                                        {call.outcome === "CALLBACK" ||
                                        call.outcome === "NO_ANSWER"
                                          ? "Follow up from your callback list"
                                          : "Saved"}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <Empty
                        title="Your first conversation starts with a lead"
                        detail="Open Find leads and select Call now. After the call, choose what happened and book a meeting if they’re interested."
                        action={
                          <button
                            className="primary"
                            onClick={() => setTab("leads")}
                          >
                            <Phone size={16} />
                            Find a lead to call
                          </button>
                        }
                      />
                    )}
                  </Panel>
                )}
                {tab === "bookings" && (
                  <Panel
                    title="Meetings you arranged"
                    detail={
                      prospecting.calendlyUrl
                        ? "New meetings are booked in Calendly, which handles cancelling and moving them. Booked calls are read back into Monettic, so you can confirm them on Today and record who turned up."
                        : "Your administrator is notified automatically when you book or update a meeting."
                    }
                    className="caller-meetings"
                  >
                    {bookings.length ? (
                      <ul className="caller-meeting-list">
                        {bookings.map((booking) => {
                          const [weekday, day, month] = sastParts(
                            booking.startAt,
                          );
                          return (
                            <li key={text(booking.id)}>
                              <span className="caller-date-chip">
                                <small>{weekday}</small>
                                <b>{day}</b>
                                <small>{month}</small>
                              </span>
                              <div>
                                <p className="caller-prospect-kicker">
                                  Monettic consultation
                                </p>
                                <h3>{text(object(booking.lead).company)}</h3>
                                <p>
                                  <CalendarDays size={14} aria-hidden="true" />
                                  {sastDate(booking.startAt)} SAST ·{" "}
                                  {text(
                                    object(booking.lead).name,
                                    "Business contact",
                                  )}{" "}
                                  · 30 minutes
                                </p>
                              </div>
                              <span className="caller-meeting-state">
                                <Badge
                                  value={
                                    booking.status === "COMPLETED"
                                      ? "HELD"
                                      : booking.status
                                  }
                                />
                                {booking.status === "SCHEDULED" &&
                                  !!booking.confirmedAt && (
                                    <span className="desk-pill is-good">
                                      Confirmed
                                    </span>
                                  )}
                                {booking.source === "CALENDLY" && (
                                  <small>Calendly</small>
                                )}
                              </span>
                              <div className="caller-actions">
                                <a
                                  className="button"
                                  href={`/api/platform/${workspace}/caller/bookings/${booking.id}/calendar`}
                                >
                                  <Download size={15} />
                                  Download invitation
                                </a>
                                {(booking.bookedById === user.id ||
                                  Boolean(user.agencyAdmin)) && (
                                  <button
                                    onClick={() => updateBooking(booking)}
                                  >
                                    Update meeting
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <Empty
                        title={
                          prospecting.calendlyUrl
                            ? "Your meeting calendar is connected"
                            : "Your booked meetings will appear here"
                        }
                        detail={
                          prospecting.calendlyUrl
                            ? "Open a prospect and select Book meeting. Complete the booking in Calendly with the prospect’s email and agreed time."
                            : "After an interested call, choose Interested — book a meeting, select an agreed time and save. Monettic takes care of the admin notification."
                        }
                        action={
                          <button onClick={() => setTab("leads")}>
                            Open my calling queue
                          </button>
                        }
                      />
                    )}
                  </Panel>
                )}
              </>
            )}
          </main>
        </div>
      </div>
      {dialog && <ActionDialog dialog={dialog} close={() => setDialog(null)} />}
      {showUpDialog?.kind === "details" && (
        <ShowUpDetailsDialog
          booking={
            rows(desk.toConfirm).find((row) => row.id === showUpDialog.booking.id) ?? showUpDialog.booking
          }
          settings={showUpSettings}
          workspace={workspace}
          act={act}
          close={() => setShowUpDialog(null)}
        />
      )}
      {showUpDialog?.kind === "settings" && (
        <ShowUpSettingsDialog settings={showUpSettings} act={act} close={() => setShowUpDialog(null)} />
      )}
      {meeting && (
        <CallerMeeting
          workspaceId={workspace}
          lead={meeting.lead}
          callId={meeting.callId}
          act={act}
          close={() => setMeeting(null)}
        />
      )}
    </div>
  );
}
