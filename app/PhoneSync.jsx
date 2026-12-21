"use client";
import { useState, useEffect, useRef } from "react";
import { Smartphone, Download, Copy, X, Check, Unplug } from "lucide-react";
function SupabaseSetup({ info, refresh }) {
  const [input, set] = useState(info.suggestedUrl || ""),
    [source, code] = useState(""),
    [status, message] = useState(""),
    [busy, wait] = useState(false);
  async function run(action) {
    wait(true);
    message("");
    try {
      const res = await fetch("/api/supabase", {
        method: "POST",
        headers: {
          "x-phone-settings": "1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action, input: info.project || input }),
      });
      const result = await res.json();
      if (!res.ok) {
        if (action === "connect" && !info.project && !source) {
          await run("source");
          return;
        }
        throw Error(result.error);
      }
      if (action === "source") code(result.source);
      else {
        await refresh();
        code("");
        message("Storage verified. You can now pair your phone.");
      }
    } catch (e) {
      message(e.message);
    } finally {
      wait(false);
    }
  }
  const health = info.health;
  return (
    <div className="storage">
      <strong>
        <i />
        Supabase phone inbox
      </strong>
      {info.project ? (
        <>
          <p>
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "https://supabase.com/dashboard/project/" +
                info.project +
                "/editor"
              }
            >
              View recording table
            </a>{" "}
            · callscribe_recordings
            <br />
            Connected · {info.project}.supabase.co
            <br />
            {!health
              ? "Waiting for the first inbox check"
              : !health.ok
                ? "Inbox check failed"
                : Date.now() - health.time > 120000
                  ? "Inbox worker has stopped checking"
                  : "Inbox checked at " +
                    new Date(health.time).toLocaleTimeString()}
          </p>
          <button
            disabled={busy}
            className="outline"
            onClick={() => run("connect")}
          >
            {busy ? "Checking…" : "Test connection"}
          </button>
        </>
      ) : (
        <>
          <p>
            Use a private inbox to receive Android recordings. Your website key
            stays on the server.
          </p>
          <input
            aria-label="Supabase project URL"
            placeholder="https://your-project.supabase.co"
            value={input}
            onChange={(e) => {
              set(e.target.value);
              code("");
              message("");
            }}
          />
          {!source && (
            <button
              disabled={!input.trim() || busy}
              className="outline"
              onClick={() => run("connect")}
            >
              {busy ? "Checking…" : "Connect to Supabase"}
            </button>
          )}
        </>
      )}
      {source && (
        <>
          <p>
            Setup needed. Run the SQL in
            supabase/migrations/20261219000000_callscribe_recordings.sql once.
            In the{" "}
            <a
              target="_blank"
              rel="noreferrer"
              href="https://supabase.com/dashboard"
            >
              Supabase dashboard
            </a>
            , open Edge Functions and create <b>callscribe</b> using the editor.
            Paste the code below and deploy. Turn off Verify JWT for this
            function only. It checks its own keys.
          </p>
          <textarea
            readOnly
            aria-label="Edge function code"
            value={source}
            onFocus={(e) => e.target.select()}
          />
          <div className="row">
            <button
              className="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(source);
                  message("Code copied.");
                } catch {
                  message("Select the code and copy it manually.");
                }
              }}
            >
              <Copy />
              Copy code
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => run("connect")}
            >
              Verify & connect
            </button>
          </div>
        </>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
export default function PhoneSync({ admin }) {
  const dialog = useRef();
  const [info, set] = useState({}),
    [key, token] = useState(""),
    [error, fail] = useState(""),
    [copied, copy] = useState(false),
    [busy, wait] = useState(false);
  const pending = useRef(null);
  const [visible, show] = useState(false);
  async function refresh() {
    const controller = new AbortController();
    pending.current?.abort();
    pending.current = controller;
    try {
      const res = await fetch("/api/phone", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      set(data);
      if (data.phone?.lastSeen || !data.phone) token("");
    } catch {
      if (!controller.signal.aborted)
        fail("Can’t reach phone settings. Please try again.");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }
  useEffect(() => {
    const poll = () => {
      if (!document.hidden && !pending.current) refresh();
    };
    if (!visible)
      return () => {
        pending.current?.abort();
        pending.current = null;
      };
    poll();
    const timer = setInterval(poll, 6000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
      pending.current?.abort();
      pending.current = null;
    };
  }, [visible]);
  const { phone, origin } = info;
  const preview =
    info.phone !== undefined &&
    typeof location !== "undefined" &&
    !info.endpoint &&
    !origin &&
    (location.hostname.endsWith("preview.chatgpt.site") ||
      location.protocol !== "https:");
  async function change(action) {
    if (
      phone &&
      !confirm(
        action === "pair"
          ? "Replace the current phone key? The old key will stop working."
          : "Disconnect the phone and stop future uploads?",
      )
    )
      return;
    wait(true);
    fail("");
    copy(false);
    try {
      const res = await fetch("/api/phone", {
        method: "POST",
        headers: {
          "x-phone-settings": "1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      await refresh();
      token(
        data.token
          ? (data.endpoint ||
              info.endpoint ||
              new URL("/api/android", origin || location.origin).href) +
              "#" +
              data.token
          : "",
      );
    } catch {
      fail("Unable to change phone settings.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className="connect"
        onClick={() => {
          show(true);
          dialog.current.showModal();
        }}
      >
        <Smartphone />
        {phone?.lastSeen ? "Phone paired" : "Phone sync"}
        {phone?.lastSeen && <i />}
      </button>
      <dialog
        ref={dialog}
        className="pair"
        onClose={() => {
          show(false);
          token("");
          copy(false);
        }}
      >
        <div className="row">
          <b>
            <Smartphone />
          </b>
          <h2>Android phone sync</h2>
          <button
            className="icon"
            aria-label="Close phone settings"
            onClick={() => dialog.current.close()}
          >
            <X />
          </button>
        </div>
        <p>
          Sync recordings to your account. AAC, AMR and ACC files are converted
          for transcription. Only sync calls everyone has agreed to record and
          share for AI processing.{" "}
          {info.cloud &&
            "Cloud audio goes to Deepgram. If AI notes are enabled, transcript text goes to OpenAI."}
        </p>
        {admin &&
          info.phone !== undefined &&
          !info.cloud &&
          (!origin || info.project) && (
            <SupabaseSetup
              key={info.suggestedUrl}
              info={info}
              refresh={refresh}
            />
          )}
        {preview && (
          <p className="notice">
            An administrator must connect Supabase or configure an HTTPS
            endpoint before pairing.
          </p>
        )}
        {phone?.lastSeen ? (
          <div className="connected">
            <strong>Phone paired</strong>
            <a href="/CallScribe.apk" download>
              Download updated Android app
            </a>
            <p>
              Last check · {new Date(phone.lastSeen).toLocaleString()}
              <br />
              Last upload ·{" "}
              {phone.lastUpload
                ? new Date(phone.lastUpload).toLocaleString()
                : "No uploads yet"}
            </p>
          </div>
        ) : (
          <>
            <h3>1. Install CallScribe Sync</h3>
            <a className="outline" href="/CallScribe.apk" download>
              <Download />
              Download Android APK
            </a>
            <h3>2. Pair your phone</h3>
            <p>
              Paste the private connection key into the app. Keep this key
              secret.
            </p>
            {key && (
              <div className="row">
                <input
                  aria-label="Connection key"
                  readOnly
                  type="password"
                  value={key}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  className="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(key);
                      copy(true);
                    } catch {
                      fail("Select the key and copy it manually.");
                    }
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
            <h3>3. Choose your call recordings folder</h3>
            <p>
              Only new files in the selected folder will sync. Background checks
              run about every 15 minutes, subject to Android battery settings.
            </p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="row">
          {phone && (
            <button
              className="outline"
              disabled={busy}
              onClick={() => change("disconnect")}
            >
              <Unplug />
              Disconnect
            </button>
          )}
          {!key && (
            <button
              className="primary"
              disabled={busy || preview || info.phone === undefined}
              onClick={() => change("pair")}
            >
              {phone ? "Replace key" : "Create connection key"}
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
