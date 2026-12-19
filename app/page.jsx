"use client";
import { useState, useEffect, useRef } from "react";
import {
  AudioLines,
  Star,
  Upload,
  Search,
  ArrowDownUp,
  LogOut,
  RefreshCw,
  Phone,
  CalendarDays,
  Clock3,
  Users,
  Download,
  MoreHorizontal,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Copy,
  Check,
  Sparkles,
  ListChecks,
  List,
  Trash2,
  X,
  CloudUpload,
  ChevronLeft,
  Smartphone,
  FileText,
  Info,
} from "lucide-react";
import PhoneSync from "./PhoneSync";

import samples from "./samples.json";
const sampleMode = process.env.NEXT_PUBLIC_CALLSCRIBE_SAMPLE === "1";
const api = "/api/calls";
const time = (n) =>
  [Math.floor(n / 60), Math.floor(n % 60)]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
const date = (c) => new Date(c.created);
const clock = (c) =>
  date(c).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const day = (c) =>
  date(c).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const src = (c) =>
  c.id.startsWith("demo") ? "/" + c.id + ".mp3" : api + "?audio=" + c.id;
const title = (c) => c.title.replace(/\.[^.]+$/, "");
function Icon({ label, children, ...props }) {
  return (
    <button aria-label={label} title={label} className="icon" {...props}>
      {children}
    </button>
  );
}
function CopyText({ value }) {
  const [ok, set] = useState(false);
  return (
    <Icon
      label={ok ? "Copied" : "Copy text"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 1400);
        } catch {
          prompt("Copy this text", value);
        }
      }}
    >
      {ok ? <Check /> : <Copy />}
    </Icon>
  );
}
const shades = ["#b39bff", "#5de1c4", "#7dbaff"];
function Player({ c, a, now, setNow, seek, speaker, focus }) {
  const [playing, play] = useState(false),
    [speed, rate] = useState(1),
    [muted, mute] = useState(false),
    [duration, dur] = useState(c.result?.duration || 0),
    [bars, wave] = useState([]),
    [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    async function decode() {
      if (!Number.isFinite(a.current?.duration))
        await new Promise((resolve) =>
          a.current?.addEventListener("loadedmetadata", resolve, {
            once: true,
          }),
        );
      if (!live || a.current.duration > 1800) return;
      const buf = await (await fetch(src(c))).arrayBuffer();
      const audio = await new OfflineAudioContext(1, 1, 12000).decodeAudioData(
        buf,
      );
      const data = audio.getChannelData(0),
        n = Math.floor(data.length / 190);
      let peaks = Array.from({ length: 190 }, (_, i) => {
        let v = 0;
        for (let j = i * n; j < (i + 1) * n; j++) v += data[j] ** 2;
        return Math.sqrt(v / n);
      });
      const max = Math.max(...peaks) || 1;
      if (live) wave(peaks.map((p) => Math.pow(p / max, 0.68) * 96));
    }
    decode().catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const pos = now / (duration || 1);
  const turns = c.result?.turns || [];
  const totals = new Map();
  turns.forEach((t, i) =>
    totals.set(
      t.speaker,
      (totals.get(t.speaker) || 0) +
        Math.max(0, (turns[i + 1]?.start ?? duration) - t.start),
    ),
  );
  const color = (id) => shades[(id - 1) % 3];
  const segment = (i) =>
    turns.findLast((t) => t.start <= (i * duration) / 190)?.speaker || 1;
  return (
    <div className="player">
      <audio
        ref={a}
        src={src(c)}
        onLoadedMetadata={(e) => {
          if (isFinite(e.target.duration)) dur(e.target.duration);
        }}
        onPlay={() => play(true)}
        onPause={() => play(false)}
        onTimeUpdate={(e) => setNow(e.target.currentTime)}
        onError={() => fail(true)}
      />
      <div className="transport">
        <Icon label="Back 10 seconds" onClick={() => seek(now - 10)}>
          <RotateCcw />
          <small>10</small>
        </Icon>
        <Icon
          label={playing ? "Pause" : "Play"}
          className="play"
          onClick={() =>
            playing
              ? a.current.pause()
              : a.current.play().catch(() => fail(true))
          }
        >
          {playing ? <Pause fill="white" /> : <Play fill="white" />}
        </Icon>
        <Icon label="Forward 10 seconds" onClick={() => seek(now + 10)}>
          <RotateCw />
          <small>10</small>
        </Icon>
      </div>
      <div className="track">
        <div className="wave">
          {(bars.length ? bars : Array(190).fill(15)).map((v, i) => (
            <i
              key={i}
              style={{
                height: Math.max(7, v) + "%",
                background: i / 190 <= pos ? "#fff" : color(segment(i)),
                opacity: speaker && speaker !== segment(i) ? 0.24 : 1,
              }}
            />
          ))}
          <b style={{ left: pos * 100 + "%" }} />
          <input
            aria-label="Seek"
            type="range"
            max={duration || 1}
            step=".01"
            value={now}
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div className="times">
          <span>{time(now)}</span>
          {error ? "Playback unavailable" : time(duration)}
        </div>
      </div>
      <div className="sound">
        <button
          title="Playback speed"
          onClick={() => {
            let v = speed === 2 ? 0.75 : speed + 0.25;
            rate(v);
            a.current.playbackRate = v;
          }}
        >
          {speed}×
        </button>
        <Icon
          label={muted ? "Unmute" : "Mute"}
          onClick={() => {
            a.current.muted = !muted;
            mute(!muted);
          }}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </Icon>
      </div>
      {turns.length > 0 && c.result?.diarized !== false && (
        <div className="legend">
          {Array.from(totals.entries()).map(([n, secs]) => (
            <button
              key={n}
              aria-pressed={speaker === n}
              title={"Filter transcript by speaker " + n}
              onClick={() => focus(speaker === n ? 0 : n)}
            >
              <i style={{ background: color(n) }} />
              Speaker {n}
              <span>{time(Math.round(secs))}</span>
            </button>
          ))}
          {speaker > 0 && (
            <button onClick={() => focus(0)}>
              Show all <X />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
const names = {
  local: "Whisper · Local",
  groq: "Groq · Whisper Large V3",
  "groq-turbo": "Groq · Whisper Large V3 Turbo",
  deepgram: "Deepgram · Nova-3",
  sarvam: "Sarvam Saaras v4",
  openai: "OpenAI GPT-4o",
};
const credentials = {
  groq: ["GROQ_API_KEY", "https://console.groq.com/keys"],
  "groq-turbo": ["GROQ_API_KEY", "https://console.groq.com/keys"],
  deepgram: ["DEEPGRAM_API_KEY", "https://console.deepgram.com/"],
  sarvam: ["SARVAM_API_KEY", "https://dashboard.sarvam.ai/"],
  openai: ["OPENAI_API_KEY", "https://platform.openai.com/api-keys"],
};
function ModelPicker({ config, provider, choose }) {
  if (!Object.keys(config.enabled).length)
    return (
      <div className="modelChoice" role="status">
        {config.failed
          ? "Cannot load transcription settings. Reload to try again."
          : "Loading transcription settings…"}
      </div>
    );
  return (
    <div className="modelChoice">
      <label>
        Transcription model
        <select value={provider} onChange={(e) => choose(e.target.value)}>
          {Object.entries(names)
            .filter(([id]) => !config.cloud || config.enabled[id])
            .map(([id, name]) => (
              <option key={id} value={id}>
                {name}
                {!config.enabled[id] ? " · Key required" : ""}
              </option>
            ))}
        </select>
      </label>
      {config.failed && (
        <small role="alert">
          Could not check model availability. Reload to try again.
        </small>
      )}
      {!config.enabled[provider] && credentials[provider] && (
        <small role="status" className="modelSetup">
          <a
            href={credentials[provider][1]}
            target="_blank"
            rel="noopener noreferrer"
          >
            Get a provider key
          </a>{" "}
          and set <strong>{credentials[provider][0]}</strong> in the server’s
          .env file. Restart FastAPI and Next.js, then reload this page. Choose
          local Whisper to continue without a key.
        </small>
      )}
      <small>
        {provider === "local"
          ? "Processed on this server with Whisper and speaker detection. No external AI key needed."
          : provider.startsWith("groq")
            ? "Audio goes to Groq. Original language with timestamps, without speaker labels."
            : provider === "deepgram"
              ? "Audio goes to Deepgram. Multilingual transcription with speaker labels."
              : provider === "sarvam"
                ? "Audio is sent to Sarvam for English translation and speaker labels."
                : "Audio and transcript are sent to OpenAI for transcription and notes."}
      </small>
    </div>
  );
}
function Details({ c, edit, back, model }) {
  const r = c.result,
    a = useRef(),
    [now, set] = useState(0),
    [q, query] = useState(""),
    [speaker, focus] = useState(0),
    [search, show] = useState(false),
    [menu, open] = useState(false);
  const seek = (t) => {
    a.current.currentTime = Math.max(0, Math.min(t, a.current.duration || t));
    set(a.current.currentTime);
  };
  const current = r?.turns.findLastIndex((x) => x.start <= now + 0.03);
  const container = useRef();
  useEffect(() => {
    const box = container.current;
    const active = box?.querySelector(".active");
    if (!active || q || a.current?.paused) return;
    const offset =
      active.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (offset < 0 || offset + active.offsetHeight > box.clientHeight)
      box.scrollTo({ top: box.scrollTop + offset - 10, behavior: "smooth" });
  }, [current, q]);
  const transcript = r?.turns
    .map(
      (t) =>
        time(t.start) +
        (r.diarized === false ? "" : " Speaker " + t.speaker) +
        "\n" +
        t.text,
    )
    .join("\n\n");
  const notes = r && [r.summary, ...r.points, ...r.actions].join("\n");
  return (
    <main>
      <button className="mobile" onClick={back}>
        <ChevronLeft />
        Recordings
      </button>
      <section className="top">
        <div className="row">
          <h1>{title(c)}</h1>
          <Icon
            label={c.starred ? "Unstar" : "Star call"}
            onClick={() => edit(c, { starred: !c.starred })}
          >
            <Star className={c.starred ? "gold" : ""} />
          </Icon>
          <div className="right">
            <a
              className="outline"
              download={title(c) + ".txt"}
              href={
                r
                  ? "data:text/plain;charset=utf-8," +
                    encodeURIComponent(
                      title(c) + "\n\n" + notes + "\n\n" + transcript,
                    )
                  : src(c)
              }
              {...(!r ? { download: c.title } : {})}
            >
              <Download />
              {r ? "Export" : "Audio"}
            </a>
            <Icon
              label="More options"
              className="outline"
              onClick={() => open(!menu)}
            >
              <MoreHorizontal />
            </Icon>
            {menu && (
              <div className="menu">
                <a
                  href={src(c)}
                  download={
                    c.id.startsWith("demo") ? c.title + ".mp3" : c.title
                  }
                  onClick={() => open(false)}
                >
                  <Download />
                  Download audio
                </a>
                <button
                  onClick={() => {
                    if (confirm("Delete this recording and its notes?"))
                      edit(c, { remove: true });
                    open(false);
                  }}
                >
                  <Trash2 />
                  Delete recording
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="meta">
          {c.id.startsWith("android-") ? (
            <em className="phoneTag">
              <Smartphone />
              Android
            </em>
          ) : (
            c.id.startsWith("demo") && <em className="sample">Sample call</em>
          )}
          <span>
            <CalendarDays />
            {day(c)}
          </span>
          <span>
            <Clock3 />
            {clock(c)}
          </span>
          {r && (
            <>
              <span>
                <Users />
                {r.diarized === false
                  ? "Speakers unavailable"
                  : new Set(r.turns.map((t) => t.speaker)).size +
                    " speaker" +
                    (new Set(r.turns.map((t) => t.speaker)).size === 1
                      ? ""
                      : "s")}
              </span>
              {r.provider && <em>{names[r.provider]}</em>}
              <div className="langs">
                {r.languages.map((l) => (
                  <em key={l}>{l}</em>
                ))}
              </div>
            </>
          )}
        </div>
        <Player {...{ c, a, now, setNow: set, seek, speaker, focus }} />
      </section>
      {r ? (
        <div className="panels">
          <section className="transcript">
            <header>
              <FileText />
              <h2>Transcript</h2>
              <em>{r.originalLanguage ? "Original language" : "English"}</em>
              <div className="right">
                <Icon
                  label="Search transcript"
                  onClick={() => {
                    show(!search);
                    query("");
                  }}
                >
                  {search ? <X /> : <Search />}
                </Icon>
                <CopyText value={transcript} />
              </div>
            </header>
            {search && (
              <input
                autoFocus
                placeholder="Find in transcript"
                value={q}
                onChange={(e) => query(e.target.value)}
              />
            )}
            <div className="turns" ref={container}>
              {r.turns.map(
                (t, i) =>
                  (!speaker || speaker === t.speaker) &&
                  t.text.toLowerCase().includes(q.toLowerCase()) && (
                    <button
                      key={i}
                      className={
                        "turn s" + t.speaker + (current === i ? " active" : "")
                      }
                      onClick={() => {
                        seek(t.start);
                        a.current.play().catch(() => {});
                      }}
                    >
                      <b>
                        {r.diarized === false ? (
                          <AudioLines />
                        ) : (
                          "S" + t.speaker
                        )}
                      </b>
                      <div>
                        <strong>
                          {r.diarized === false
                            ? "Transcript"
                            : "Speaker " + t.speaker}
                        </strong>
                        <small>{time(t.start)}</small>
                        <p>{t.text}</p>
                      </div>
                    </button>
                  ),
              )}
              {!r.turns.some(
                (t) =>
                  (!speaker || speaker === t.speaker) &&
                  t.text.toLowerCase().includes(q.toLowerCase()),
              ) && <p>No matches</p>}
            </div>
          </section>
          <section className="summary">
            <header>
              <Sparkles fill="#7855ed" />
              <h2>{r.extractive ? "Summary excerpts" : "AI Summary"}</h2>
              <div className="right">
                <CopyText value={notes} />
              </div>
            </header>
            <article>
              <p>{r.summary}</p>
              {r.points.length > 0 && (
                <>
                  <h3>
                    <List />
                    Key points
                  </h3>
                  <ul>
                    {r.points.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </>
              )}
              {r.actions.length > 0 && (
                <>
                  <h3>
                    <ListChecks />
                    {r.extractive ? "Possible actions" : "Action items"}
                  </h3>
                  {r.actions.map((x, i) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        defaultChecked={
                          localStorage.getItem(c.id + i) === "true"
                        }
                        onChange={(e) =>
                          localStorage.setItem(c.id + i, e.target.checked)
                        }
                      />
                      <span>{x}</span>
                    </label>
                  ))}
                </>
              )}
            </article>
          </section>
        </div>
      ) : (
        <section className="empty waiting">
          <div className="statusIcon">
            <AudioLines />
          </div>
          <h2>
            {c.error?.includes("OPENAI_API_KEY") ? "Recording saved" : c.status}
          </h2>
          <p>
            {c.error?.includes("OPENAI_API_KEY")
              ? "OpenAI is not configured. You can retry with local Whisper."
              : c.error || "Your transcript and summary will appear here."}
          </p>
          {c.error && <ModelPicker {...model} />}
          {c.error && (
            <button
              className="primary"
              disabled={!model.config.enabled[model.provider]}
              onClick={() => edit(c, { retry: true, provider: model.provider })}
            >
              Retry
            </button>
          )}
        </section>
      )}
    </main>
  );
}
function Brand() {
  return (
    <div className="brand">
      <b>
        <AudioLines />
      </b>
      CallScribe
    </div>
  );
}
function Credentials({ action, done }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="credentials"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setBusy(true);
        setError("");
        try {
          const result = await account({
            action,
            ...Object.fromEntries(new FormData(form)),
          });
          form.reset();
          done(result);
        } catch (e) {
          setError(e.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {action === "setup" && (
        <label>
          One-time setup code
          <input required name="code" type="password" autoComplete="off" />
          <small>
            Open .callscribe/setup.txt on the server to find your code.
          </small>
        </label>
      )}
      {action !== "login" && (
        <label>
          Full name
          <input required name="name" maxLength={60} />
        </label>
      )}
      <label>
        Username or email
        <input required name="login" autoComplete="username" maxLength={100} />
      </label>
      <label>
        Password
        <input
          required
          type="password"
          name="password"
          autoComplete={
            action === "login" ? "current-password" : "new-password"
          }
          minLength={action === "login" ? 1 : 12}
          placeholder={action === "login" ? "" : "At least 12 characters"}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy
          ? "Please wait…"
          : action === "setup"
            ? "Create administrator"
            : action === "add"
              ? "Add agent"
              : "Sign in"}
      </button>
    </form>
  );
}
async function account(data) {
  const res = await fetch(
    "/api/account",
    data
      ? {
          method: "POST",
          headers: { "x-account": "1", "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
export default function Home() {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (sampleMode) {
      setState({ user: { name: "Sample workspace", admin: 0 }, users: [] });
      return;
    }
    account()
      .then(setState)
      .catch(() => setState({ failed: true }));
  }, []);
  if (!state?.user)
    return (
      <div className="gate">
        <section className="panel">
          <Brand />
          {!state ? (
            "Loading…"
          ) : state.failed ? (
            <button onClick={() => location.reload()}>Retry connection</button>
          ) : (
            <>
              <h1>{state.setup ? "Set up your workspace" : "Welcome back"}</h1>
              <p>
                {state.setup
                  ? "Create the administrator account for existing calls and phone sync."
                  : "Sign in to your call library."}
              </p>
              <Credentials
                action={state.setup ? "setup" : "login"}
                done={setState}
              />
            </>
          )}
        </section>
      </div>
    );
  return <Workspace {...state} update={setState} />;
}
function Workspace({ user, users, update }) {
  const [agents, showAgents] = useState(false),
    [client, setClient] = useState(""),
    [status, changeStatus] = useState("");

  const [config, options] = useState({ enabled: {} }),
    [chosen, choose] = useState(null);
  const provider =
    chosen ??
    (config.enabled[config.defaultProvider] === true
      ? config.defaultProvider
      : "local");
  useEffect(() => {
    if (sampleMode) return;
    fetch(api + "?models=1")
      .then((res) => res.json())
      .then((data) => {
        if (!data.enabled?.[data.defaultProvider] && !data.enabled?.local)
          throw Error("Model configuration unavailable");
        options(data);
      })
      .catch(() => options({ enabled: {}, failed: true }));
  }, []);
  const model = { config, provider, choose };
  const [loaded, markLoaded] = useState(false);
  const [calls, set] = useState([]),
    [selected, pick] = useState(""),
    [filter, star] = useState(false),
    [q, query] = useState(""),
    [reverse, sort] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [file, select] = useState(null),
    [offline, warn] = useState(false);
  const input = useRef();
  async function load() {
    if (sampleMode) {
      set(
        samples.map((row, i) => ({
          ...row,
          created: new Date(Date.now() - i * 3600000).toISOString(),
          agent: "Demo agent",
        })),
      );
      markLoaded(true);
      return;
    }
    try {
      const response = await fetch(api);
      if (response.status === 401) {
        location.reload();
        return;
      }
      if (!response.ok) throw Error();
      const rows = await response.json();
      set(rows);
      markLoaded(true);
      warn(false);
    } catch {
      warn(true);
    }
  }
  useEffect(() => {
    load();
    if (sampleMode) return;
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, []);
  async function edit(c, data) {
    if (sampleMode) {
      set((rows) =>
        rows
          .map((row) => (row.id === c.id ? { ...row, ...data } : row))
          .filter((row) => !row.remove),
      );
      return;
    }
    {
      const res = await fetch(api, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: c.id, ...data }),
      });
      if (!res.ok) return warn(true);
    }
    await load();
  }
  async function upload() {
    wait(true);
    fail("");
    try {
      if (!file.size || file.size > 24000000)
        throw Error("Choose a nonempty file up to 24 MB.");
      let res;
      if (config.cloud) {
        const init = await fetch(api, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, client, title: file.name }),
        });
        const info = await init.json();
        if (!init.ok) throw Error(info.error);
        res = await fetch(info.endpoint, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + info.token,
            "Content-Type": "application/octet-stream",
          },
          body: file,
        });
      } else {
        const form = new FormData();
        form.append("file", file);
        form.append("client", client);
        form.append("provider", provider);
        res = await fetch(api, {
          method: "POST",
          body: form,
          headers: { "x-call-upload": "browser" },
        });
      }
      const json = await res.json();
      if (!res.ok) throw Error(json.error);
      await load();
      star(false);
      query("");
      pick(json.id);
      setClient("");
      select(null);
      changeStatus("");
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  const list = calls.filter(
    (c) =>
      (!filter || c.starred) &&
      (!status || c.status === status) &&
      [c.client, c.title, c.agent, c.id]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  if (reverse) list.reverse();
  const c = calls.find((x) => x.id === selected);
  return (
    <div className="desk">
      <div className="bar">
        <div className="wrap">
          <Brand />
          <button
            className={!agents ? "current" : ""}
            onClick={() => {
              showAgents(false);
              pick("");
            }}
          >
            <Phone />
            Calls
          </button>
          {!!user.admin && (
            <button
              className={agents ? "current" : ""}
              onClick={() => showAgents(true)}
            >
              <Users />
              Agents
            </button>
          )}
          {!sampleMode && <PhoneSync admin={!!user.admin} />}
          <div className="identity">
            {user.name}
            <small>
              {sampleMode ? "Preview" : user.admin ? "Administrator" : "Agent"}
            </small>
          </div>
          {!sampleMode && (
            <button
              className="outline"
              onClick={async () => {
                await account({ action: "logout" });
                location.reload();
              }}
            >
              <LogOut />
              Sign out
            </button>
          )}
        </div>
      </div>
      <div className="wrap content">
        {offline && (
          <p role="alert">Couldn’t refresh calls. Check your connection.</p>
        )}
        {agents ? (
          <div className="team">
            <section className="panel">
              <h2>Add an agent</h2>
              <Credentials action="add" done={update} />
            </section>
            <section className="panel">
              <h2>Workspace members</h2>
              {users.map((u) => (
                <div className="member" key={u.id}>
                  <div>
                    {u.name}
                    <small>{u.login}</small>
                  </div>
                  {u.admin ? (
                    "Admin"
                  ) : u.disabled ? (
                    "Disabled"
                  ) : (
                    <button
                      className="outline"
                      onClick={async () => {
                        if (confirm("Disable access for " + u.name + "?"))
                          update(await account({ action: "revoke", id: u.id }));
                      }}
                    >
                      Disable access
                    </button>
                  )}
                </div>
              ))}
            </section>
          </div>
        ) : c ? (
          <Details
            key={c.id}
            c={c}
            edit={edit}
            back={() => pick("")}
            model={model}
          />
        ) : (
          <>
            {sampleMode ? (
              <section className="panel uploader">
                <h1>Explore sample calls</h1>
                <p>
                  Open a call to listen and review the transcript. Sign-in,
                  phone sync and uploads are unavailable until the server is
                  connected. Changes reset on refresh.
                </p>
              </section>
            ) : (
              <section className="panel uploader">
                <h1>Upload a recording</h1>
                <p>
                  Generate a transcript and notes for a call you have permission
                  to share.
                </p>
                <input
                  hidden
                  type="file"
                  ref={input}
                  accept=".mp3,.wav,.m4a,.webm,.mp4,.aac,.acc,.amr"
                  onChange={(e) => select(e.target.files[0])}
                />
                <button
                  className="drop"
                  disabled={busy}
                  onClick={() => input.current.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    select(e.dataTransfer.files[0]);
                  }}
                >
                  <CloudUpload />
                  <span>
                    {file?.name || (
                      <>
                        Drop an audio file here or <strong>browse files</strong>
                      </>
                    )}
                  </span>
                  <small>
                    AAC, AMR, ACC, MP3, WAV, M4A, MP4 or WebM · Up to 24 MB
                  </small>
                </button>
                <div className="fields">
                  <label>
                    Client number
                    <input
                      type="tel"
                      maxLength={80}
                      value={client}
                      placeholder="Phone number or label (optional)"
                      onChange={(e) => setClient(e.target.value)}
                    />
                  </label>
                  <ModelPicker {...model} />
                  <button
                    className="primary"
                    disabled={!file || busy || !config.enabled[provider]}
                    onClick={upload}
                  >
                    <Upload />
                    {busy ? "Uploading…" : "Upload & transcribe"}
                  </button>
                </div>
                {error && <p role="alert">{error}</p>}
              </section>
            )}
            <section className="panel library">
              <div className="tools">
                <div>
                  <h2>{user.admin ? "All organization calls" : "My calls"}</h2>
                  <small>
                    {list.length} {list.length === 1 ? "call" : "calls"}
                  </small>
                </div>
                <label className="searchbox">
                  <Search />
                  <input
                    aria-label="Search calls"
                    placeholder="Search agent, number or file"
                    value={q}
                    onChange={(e) => query(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => changeStatus(e.target.value)}
                >
                  <option value="">All statuses</option>
                  {["Ready", "Processing", "Queued", "Failed"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <Icon
                  label="Starred only"
                  aria-pressed={filter}
                  onClick={() => star(!filter)}
                >
                  <Star className={filter ? "gold" : ""} />
                </Icon>
                <Icon label="Refresh calls" onClick={load}>
                  <RefreshCw />
                </Icon>
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <button onClick={() => sort(!reverse)}>
                          Date <ArrowDownUp />
                        </button>
                      </th>
                      <th>Agent</th>
                      <th>Client Number</th>
                      <th>Duration</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {day(row)}
                          <small>{clock(row)}</small>
                        </td>
                        <td>
                          {row.agent ||
                            (row.id.startsWith("android-")
                              ? "Android sync"
                              : "Unassigned")}
                        </td>
                        <td>
                          {row.client || "—"}
                          <small>{row.title}</small>
                        </td>
                        <td>
                          {row.result?.duration
                            ? time(row.result.duration)
                            : "—"}
                        </td>
                        <td>
                          <span className={"badge " + row.status}>
                            {row.status}
                          </span>
                        </td>
                        <td>
                          <button onClick={() => pick(row.id)}>View</button>
                          <Icon
                            label={"Delete " + row.title}
                            onClick={() => {
                              if (
                                confirm("Delete this recording and its notes?")
                              )
                                edit(row, { remove: true });
                            }}
                          >
                            <Trash2 />
                          </Icon>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!loaded ? (
                <p className="empty">
                  {offline ? "Calls unavailable" : "Loading calls…"}
                </p>
              ) : (
                !list.length && (
                  <p className="empty">
                    {calls.length
                      ? "No calls match these filters."
                      : "Your recordings will appear here."}
                  </p>
                )
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
