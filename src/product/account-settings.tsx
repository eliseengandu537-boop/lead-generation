"use client";
// Administration → Settings → Your account: who is signed in, changing the password, signing out.
import { useEffect, useState, type FormEvent } from "react";
import { getSession, signIn, signOut } from "next-auth/react";
import { ArrowRight, LoaderCircle, LogOut } from "lucide-react";
import { api, text } from "./data";
import { Panel } from "./admin-ui";

export default function AccountSettings() {
  const [person, setPerson] = useState({ name: "", email: "" });
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    void getSession().then((session) =>
      setPerson({ name: session?.user?.name || "", email: session?.user?.email || "" }),
    );
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (next !== again) return setError("The two new passwords are not the same.");
    setBusy("password");
    try {
      const result = await api("/api/platform/account", "POST", {
        action: "change-password",
        currentPassword: current,
        newPassword: next,
      });
      const back = await signIn("credentials", { email: person.email, password: next, redirect: false });
      if (!back?.ok) return void signOut({ callbackUrl: "/login" });
      setCurrent("");
      setNext("");
      setAgain("");
      setNotice(text(result.message));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy("");
    }
  }

  const field = (label: string, value: string, change: (value: string) => void, complete: string, hint?: string) => (
    <label>
      <span>{label}</span>
      <input
        type="password"
        value={value}
        required
        maxLength={128}
        minLength={complete === "new-password" ? 16 : undefined}
        autoComplete={complete}
        onChange={(event) => change(event.target.value)}
      />
      {hint && <em>{hint}</em>}
    </label>
  );

  return (
    <Panel
      title="Your account"
      detail={person.email ? `Signed in as ${person.name ? `${person.name} · ` : ""}${person.email}` : "Signed in as administrator"}
      className="desk-settings"
      id="account"
      action={
        <button
          type="button"
          disabled={!!busy}
          onClick={() => {
            setBusy("out");
            void signOut({ callbackUrl: "/login" });
          }}
        >
          {busy === "out" ? <LoaderCircle className="spin" size={15} /> : <LogOut size={15} />}
          Sign out
        </button>
      }
    >
      <form className="desk-settings-block" onSubmit={save}>
        <div className="showup-form">
          <fieldset className="is-thirds">
            <legend>Change password</legend>
            {field("Current password", current, setCurrent, "current-password")}
            {field("New password", next, setNext, "new-password", "At least 16 characters. A short sentence works well.")}
            {field("New password again", again, setAgain, "new-password")}
          </fieldset>
        </div>
        {error && <div className="alert error" role="alert">{error}</div>}
        {notice && <div className="alert success" role="status">{notice}</div>}
        <div className="showup-inline-actions">
          <button type="submit" className="primary" disabled={!!busy}>
            {busy === "password" ? <LoaderCircle className="spin" size={16} /> : null}
            {busy === "password" ? "Changing…" : "Change password"}
            <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </Panel>
  );
}
