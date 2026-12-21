"use client";
import { useState, useRef, useEffect } from "react";
import { label, exportText } from "../lib/calls.mjs";

export function Member({ u, user, update, account }) {
  const [error, report] = useState(""),
    [busy, wait] = useState(false);
  const dialog = useRef(),
    self = u.id === user.id;
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const action = e.nativeEvent.submitter.value;
    if (
      ["delete", "revoke", "restore", "reset", "profile"].includes(action) &&
      !confirm(
        {
          delete:
            "Delete this login and unpair the phone? Call history stays with the organization.",
          revoke: "Disable this account and unpair the phone?",
          reset: "Reset password and sign out all sessions?",
          restore: "Restore this login with the new password?",
          profile: "Save this name and role? Administrators can see all calls.",
        }[action],
      )
    )
      return;
    wait(true);
    report("");
    try {
      const next = await account({
        ...data,
        action,
        id: u.id,
        admin: data.role === "admin",
      });
      form.reset();
      dialog.current.close();
      update(next);
    } catch (err) {
      report(err.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button className="outline" onClick={() => dialog.current.showModal()}>
        {self ? "Password" : u.disabled ? "Disabled · Manage" : "Manage"}
      </button>
      <dialog
        className="settingsDialog"
        ref={dialog}
        onClose={(e) => {
          e.target.querySelector("form").reset();
          report("");
        }}
      >
        <form className="credentials" onSubmit={submit}>
          <h2>{self ? "Change password" : u.login}</h2>
          {!self && (
            <>
              <label>
                Display name
                <input name="name" defaultValue={u.name} maxLength={60} />
              </label>
              <label>
                Role
                <select
                  name="role"
                  defaultValue={u.admin ? "admin" : "agent"}
                  disabled={u.disabled}
                >
                  <option value="agent">Agent</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>
              <button disabled={busy} className="outline" value="profile">
                Save profile
              </button>
            </>
          )}
          {self && (
            <label>
              Current password
              <input
                name="current"
                autoComplete="current-password"
                type="password"
                required
              />
            </label>
          )}
          {(self || !u.admin) && (
            <>
              <label>
                New password (12+ characters)
                <input
                  autoComplete="new-password"
                  name="password"
                  type="password"
                  maxLength={256}
                />
              </label>
              <button
                className="primary"
                disabled={busy}
                value={self ? "password" : u.disabled ? "restore" : "reset"}
              >
                {self
                  ? "Change password and sign out"
                  : u.disabled
                    ? "Re-enable with new password"
                    : "Reset password"}
              </button>
            </>
          )}
          {!self && !u.admin && (
            <div className="row">
              {!u.disabled && (
                <button className="outline" value="revoke" disabled={busy}>
                  Disable
                </button>
              )}
              <button className="outline danger" value="delete" disabled={busy}>
                Delete account
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="button" onClick={() => dialog.current.close()}>
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}

export function CallEditor({ c, edit }) {
  const dialog = useRef(),
    [busy, wait] = useState(false),
    [error, report] = useState("");
  const r = c.result;
  const file =
    c.title.match(/\.(?:aac|acc|amr|mp3|m4a|mp4|wav|webm)$/i)?.[0] || "";
  const speakers = [...new Map(r.turns.map((t) => [t.speaker, t])).values()];
  async function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const turns = {},
      labels = {};
    r.turns.forEach((t, i) => {
      const v = data.get("t" + i);
      if (v !== t.text) turns[i] = v;
    });
    if (r.diarized !== false)
      for (const t of speakers) labels[t.speaker] = data.get("s" + t.speaker);
    wait(true);
    try {
      if (
        await edit(c, {
          edit: true,
          version: r.version || "",
          client: data.get("client"),
          title: data.get("title").trim() + file,
          turns,
          labels,
        })
      )
        dialog.current?.close();
      else report("Save failed. Reopen the recording before retrying.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button className="outline" onClick={() => dialog.current.showModal()}>
        Edit call
      </button>
      <dialog
        className="settingsDialog"
        ref={dialog}
        onClose={(e) => {
          e.target.querySelector("form").reset();
          report("");
        }}
      >
        <form className="credentials" onSubmit={submit}>
          <h2>Correct recording</h2>
          <label>
            Title
            <input
              required
              maxLength={180 - file.length}
              name="title"
              defaultValue={c.title.slice(0, file ? -file.length : undefined)}
            />
          </label>
          <label>
            Client number or label
            <input name="client" defaultValue={c.client || ""} maxLength={80} />
          </label>
          {r.diarized !== false &&
            speakers.map((t) => (
              <label key={t.speaker}>
                Speaker {t.speaker}
                <input
                  name={"s" + t.speaker}
                  defaultValue={label(t)}
                  required
                  maxLength={50}
                />
              </label>
            ))}
          <p>
            Corrections preserve timestamps. Existing summaries and translations
            are not regenerated.
          </p>
          {r.turns.map((t, i) => (
            <label key={i}>
              {label(t)} · {Math.floor(t.start / 60)}:
              {String(Math.floor(t.start % 60)).padStart(2, "0")}
              <textarea
                name={"t" + i}
                rows={3}
                defaultValue={t.text}
                maxLength={12000}
                required
              />
            </label>
          ))}
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy}>
              Save corrections
            </button>
            <button type="button" onClick={() => dialog.current.close()}>
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
export function Downloads({ c }) {
  function download(type) {
    const url = URL.createObjectURL(
      new Blob([exportText(c.result, type)], {
        type: "text/plain;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.download = c.title + "." + type;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return ["srt", "vtt", "json", "csv"].map((t) => (
    <button key={t} onClick={() => download(t)}>
      Export {t.toUpperCase()}
    </button>
  ));
}

export function useLibrary({
  api,
  selected,
  filters,
  sampleMode,
  agents,
  samples,
}) {
  const [rows, setRows] = useState([]),
    [detail, setDetail] = useState(null),
    [more, setMore] = useState(false),
    [loaded, mark] = useState(false),
    [offline, warn] = useState(false),
    [epoch, refresh] = useState(0);
  const load = () => refresh((x) => x + 1);
  const key = selected
    ? api + "?id=" + encodeURIComponent(selected)
    : api + "?" + filters;

  useEffect(() => {
    if (sampleMode) {
      setRows(
        samples.map((r, i) => ({
          ...r,
          created: new Date(Date.now() - i * 3600000).toISOString(),
          agent: "Demo agent",
        })),
      );
      mark(true);
      return;
    }
    if (agents) return;
    let live = true,
      busy = false,
      done = false;
    const controller = new AbortController();

    if (!selected) setDetail(null);
    async function run() {
      if (document.hidden || busy || !live || done) return;
      busy = true;
      try {
        const res = await fetch(key, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!live) return;
        if (res.status === 401) {
          location.reload();
          return;
        }
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!live) return;
        if (selected) {
          setDetail(data);
          done = !["Queued", "Processing"].includes(data.status);
        } else {
          setRows(data.rows);
          setMore(data.more);
          mark(true);
        }
        warn(false);
      } catch {
        if (live) warn(true);
      } finally {
        busy = false;
      }
    }
    const delay = setTimeout(run, selected ? 0 : 240);
    const timer = setInterval(run, 5000);
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      controller.abort();
      clearTimeout(delay);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [key, epoch, agents, sampleMode]);
  return {
    calls: rows,
    set: setRows,
    detail: detail?.id === selected ? detail : null,
    more,
    loaded,
    offline,
    warn,
    load,
  };
}
