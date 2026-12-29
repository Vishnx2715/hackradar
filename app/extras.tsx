"use client";
import React, { useState } from "react";
import {
  Search,
  Copy,
  RefreshCw,
  BadgeCheck,
  History,
  Globe2,
  Monitor,
  MapPin,
  Layers,
  Radio,
  Earth,
} from "lucide-react";
import { refreshAfter } from "./timing";
import { limits } from "./data";
import type { Report } from "./feed";
import type { Board, Hack, Member } from "./data";
export const modes = ["Online", "Offline", "Hybrid", "Unknown"] as const;
export function location(e: Hack) {
  if (e.id === "impact" && e.venue.includes("Mumbai"))
    return "Bristol & Mumbai";
  return [
    ...new Set(
      [e.city || (!e.city && e.venue === "Goa" ? "Goa" : ""), e.country].filter(
        Boolean,
      ),
    ),
  ].join(", ");
}
export function Switches({
  scope,
  format,
  setRegion,
  setMode,
}: {
  scope: string;
  format: string;
  setRegion: (s: string) => void;
  setMode: (s: string) => void;
}) {
  return (
    <div className="discoverTabs">
      <div className="regions" role="group" aria-label="Region">
        {["", "Tamil Nadu", "India", "International"].map((s, i) => {
          const Icon = [Globe2, MapPin, MapPin, Earth][i];
          return (
            <button
              key={s}
              aria-pressed={scope === s}
              onClick={() => setRegion(s)}
            >
              <Icon />
              {s || "Worldwide"}
            </button>
          );
        })}
      </div>
      <div className="modes" role="group" aria-label="Format">
        {["", "Online", "Offline", "Hybrid"].map((s, i) => {
          const Icon = [Layers, Monitor, MapPin, Radio][i];
          return (
            <button
              key={s}
              aria-pressed={format === s}
              onClick={() => setMode(s)}
            >
              {i > 0 && <Icon />}
              {s || "All modes"}
            </button>
          );
        })}
      </div>
    </div>
  );
}
const sources = [
  ["Unstop", "https://unstop.com/hackathons"],
  ["Devfolio", "https://devfolio.co/hackathons"],
  ["MLH", "https://mlh.io/seasons/2027/events"],
  ["Devpost", "https://devpost.com/hackathons"],
  ["HackerEarth", "https://www.hackerearth.com/challenges/hackathon/"],
  ["KnowAFest", "https://www.knowafest.com/explore/category/Hackathon"],
  ["HackIndia", "https://hackindia.xyz/"],
  ["Reskilll", "https://reskilll.com/allhacks"],
  ["HackQuest", "https://www.hackquest.io/hackathons"],
];
function SubmitUrlBox() {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), title: title.trim() || undefined }),
      });
      const data = (await r.json().catch(() => ({}))) as { error?: string; submission?: { sourceType?: string } };
      if (!r.ok) {
        setMsg({ ok: false, text: data.error || "Could not submit URL." });
      } else {
        setUrl("");
        setTitle("");
        setMsg({
          ok: true,
          text:
            data.submission?.sourceType === "social_post"
              ? "Submitted to pending review (social posts require official verification)."
              : "Submitted to the pending review queue.",
        });
      }
    } catch {
      setMsg({ ok: false, text: "Network error while submitting URL." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} style={{ marginTop: 12, display: "grid", gap: 6 }}>
      <h3 style={{ margin: 0 }}>Submit Event URL or Social Post</h3>
      <small>
        Found a hackathon on LinkedIn, Instagram, or a college site? Submit it for review.
      </small>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <input
          type="url"
          required
          placeholder="https://... (event or social post URL)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={{ flex: "1 1 200px" }}
        />
        <input
          type="text"
          placeholder="Event title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={140}
          style={{ flex: "1 1 140px" }}
        />
        <button type="submit" disabled={busy || !url.trim()}>
          {busy ? "Submitting…" : "Submit"}
        </button>
      </div>
      {msg && (
        <small role={msg.ok ? "status" : "alert"} style={{ color: msg.ok ? "var(--ok, #22c55e)" : "var(--bad, #ef4444)" }}>
          {msg.text}
        </small>
      )}
    </form>
  );
}
export function Discover({
  report,
  sync,
  syncing,
  error,
  hidden,
  edit,
}: {
  report?: Report;
  sync: () => void;
  syncing: boolean;
  error: string;
  hidden: Hack[];
  edit: (id: string) => void;
}) {
  const [clock, setClock] = React.useState(() => Date.now());
  React.useEffect(() => {
    const tick = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);
  const wait = report
    ? Math.max(0, Math.ceil((refreshAfter(report, true) - clock) / 1000))
    : 0;
  const r = report,
    stamp = (d: string) =>
      d ? d.replace("T", " ") + " IST" : "No successful check yet";
  const fmtEpoch = (ms?: number) =>
    ms
      ? new Date(ms).toLocaleString("en-IN", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
          timeZone: "Asia/Kolkata",
        }) + " IST"
      : "Eligible on next visit";
  const statusHeadline = syncing
    ? "Checking official sources…"
    : error
      ? "Discovery could not check all sources · using saved listings"
      : r?.status === "SUCCESS"
        ? r.added > 0
          ? `${r.added} new verified hackathon${r.added === 1 ? "" : "s"} added.`
          : r.review > 0
            ? `${r.review} new event${r.review === 1 ? "" : "s"} awaiting verification.`
            : "No new hackathons found during completed checks."
        : r?.status === "PARTIAL_SUCCESS"
          ? "Discovery could not check all sources · partial results saved."
          : r?.status === "DEFERRED"
            ? "Some checks are pending and will retry when eligible."
            : r?.status === "FAILED"
              ? "Discovery could not check all sources · showing previously verified listings."
              : !r?.verified
                ? "Using saved listings"
                : "Verified events update automatically";
  return (
    <>
      <div className="pad discoverPanel">
        <div className="syncHero">
          <BadgeCheck />
          <div>
            <b>{statusHeadline}</b>
            <small>Last successful check · {stamp(r?.success || "")}</small>
            {r?.lastSuccessfulDiscoveryAt && (
              <small style={{ display: "block" }}>
                Last successful discovery · {stamp(r.lastSuccessfulDiscoveryAt)}
              </small>
            )}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {r?.attempt && (
          <>
            <div className="syncMetrics">
              {[
                [r.verified, "Checked"],
                [r.added, "New"],
                [r.review, "Held back"],
                [r.unavailable, "Unavailable"],
                [r.deferred || 0, "Deferred"],
              ].map(([n, v]) => (
                <div key={v}>
                  <strong>{n}</strong>
                  <small>{v}</small>
                </div>
              ))}
            </div>
            <small>
              Latest attempt · {stamp(r.attempt)}.{" "}
              {r.discovery
                ? "Devpost discovery reached page " + r.page + "."
                : "Devpost discovery unavailable."}{" "}
              Next eligible automatic check (on visible visit) ·{" "}
              {fmtEpoch(r.nextEligibleAt)}.
            </small>
            {r.sources && Object.keys(r.sources).length > 0 && (
              <div
                className="row"
                style={{ flexWrap: "wrap", gap: 6, marginTop: 6 }}
              >
                {Object.values(r.sources).map((s) => (
                  <span
                    key={s.sourceId}
                    className={
                      "tag " + (s.failedCount > 0 ? "t1" : "t0")
                    }
                    title={`Attempted ${s.attemptedCount}, succeeded ${s.successfulCount}, failed ${s.failedCount}, deferred ${s.deferredCount}`}
                  >
                    {s.sourceId}:{" "}
                    {s.failedCount > 0
                      ? `${s.failedCount} failed`
                      : s.deferredCount > 0
                        ? `${s.deferredCount} deferred`
                        : "ok"}
                  </span>
                ))}
              </div>
            )}
            {!!r.failures?.["HTTP 403"] && (
              <small>
                {r.failures["HTTP 403"]} page requests were refused by the
                source. Unconfirmed changes were skipped.
              </small>
            )}
            {!!r.failures?.["HTTP 429"] && (
              <small>
                {r.failures["HTTP 429"]} requests were rate-limited (HTTP 429).
                Provider cooldown is respected automatically.
              </small>
            )}
          </>
        )}
        <p>
          Open or return to HackRadar to check for updates. If the last
          successful scan was at least 12 hours ago, saved events appear first
          while HackRadar checks Devpost and a rotating set of official pages.
          Use Sync now for an earlier check. All accounts share a one-minute
          cooldown.
        </p>
        <p>
          Devfolio schedules, Unstop, HackerEarth and Devpost listings update
          automatically. Some organizers publish only text or restrict access.
          Social media announcements always require official verification before
          publishing. Submission dates and registration deadlines are separate.
        </p>
        <SubmitUrlBox />
        {!!hidden.length && (
          <>
            <h3>Outside Events</h3>
            <p>
              These records need a fresh check. Open the organizer page before
              editing.
            </p>
            {hidden.map((e) => (
              <div className="feedRow" key={e.id}>
                <b>{e.name}</b>
                {e.link && (
                  <a href={e.link} target="_blank" rel="noreferrer">
                    Source
                  </a>
                )}
                <button onClick={() => edit(e.id)}>Review</button>
              </div>
            ))}
          </>
        )}
        {!!r?.log.length && (
          <>
            <h3>Recent changes</h3>
            {r.log.slice(0, 15).map((x, i) => (
              <div key={i} className="feedRow">
                <History />
                <div>
                  <b>{x.name}</b>
                  <small>{x.detail}</small>
                  <small>{stamp(x.at)}</small>
                </div>
              </div>
            ))}
          </>
        )}
        <h3>Browse other sources</h3>
        <div className="external">
          {sources.map(([n, url]) => (
            <a key={n} href={url} target="_blank" rel="noreferrer">
              {n}
            </a>
          ))}
        </div>
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={syncing || wait > 0}
          onClick={sync}
        >
          <RefreshCw className={syncing ? "spinning" : ""} />
          {syncing
            ? "Syncing…"
            : wait > 0
              ? "Retry in " + wait + "s"
              : "Sync now"}
        </button>
      </div>
    </>
  );
}
export function Directory({
  members,
  pool,
  change,
  team,
  profile,
}: {
  members: Member[];
  pool: Member[];
  change: (m: Member[]) => void;
  team: string;
  profile?: Board["profile"];
}) {
  const [q, search] = useState(""),
    [copied, setCopy] = useState(""),
    [manual, setManual] = useState("");
  const range = limits(team),
    full = !!range && members.length >= range[1],
    count = members.length;
  const filtered = pool.filter((m) =>
    (m.name + " " + m.role + " " + m.email)
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const profileLines = profile
    ? [
        profile.phone && `Phone: ${profile.phone}`,
        profile.location && `Location: ${profile.location}`,
        profile.education && `Education: ${profile.education}`,
        profile.skills && `Skills: ${profile.skills}`,
        profile.github && `GitHub: ${profile.github}`,
        profile.linkedin && `LinkedIn: ${profile.linkedin}`,
        profile.portfolio && `Portfolio: ${profile.portfolio}`,
        profile.resumeUrl && `Resume: ${profile.resumeUrl}`,
      ].filter(Boolean)
    : [];
  const text = [
    profile?.team ? `Team: ${profile.team}` : "",
    "Participants:",
    ...members.map((m, idx) => {
      const line = [m.name, m.role, m.email, m.college]
        .filter(Boolean)
        .join(" · ");
      return `${idx + 1}. ${line}`;
    }),
    ...(profileLines.length ? ["", "Lead / Profile details:", ...profileLines] : []),
  ]
    .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopy("Copied");
      setTimeout(() => setCopy(""), 2000);
    } catch {
      setManual(text);
    }
  }
  return (
    <div className="directory">
      <div className="meterTitle">
        <strong>Choose participants</strong>
        <span>
          {count} {range ? "of " + range[1] : ""} selected
        </span>
      </div>
      {range && (
        <>
          <progress max={range[1]} value={count} />
          <small
            className={count < range[0] || count > range[1] ? "warning" : "ok"}
          >
            {count < range[0]
              ? "Select " + (range[0] - count) + " more to reach the minimum."
              : count > range[1]
                ? "Over the team limit. Remove " +
                  (count - range[1]) +
                  " before registering."
                : full
                  ? "Team limit reached."
                  : "Team size fits this event."}
          </small>
        </>
      )}
      <div className="search">
        <Search />
        <input
          type="search"
          placeholder={"Search " + pool.length + " team members"}
          aria-label="Search team members"
          value={q}
          onChange={(ev) => search(ev.target.value)}
        />
      </div>
      <div className="picker">
        {filtered.map((m, i) => {
          const on = members.some((x) => x.id === m.id);
          return (
            <label
              key={m.id}
              className={"person " + (on ? "picked" : full ? "atLimit" : "")}
            >
              <span className={"initial av" + (i % 4)}>
                {m.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase()}
              </span>
              <span>
                <b>{m.name}</b>
                <small>{m.role || m.email || m.college}</small>
              </span>
              <input
                type="checkbox"
                aria-label={m.name}
                checked={on}
                disabled={!on && full}
                onChange={() =>
                  change(
                    on
                      ? members.filter((x) => x.id !== m.id)
                      : [...members, { ...m }],
                  )
                }
              />
            </label>
          );
        })}
      </div>
      {!filtered.length && (
        <small>
          {pool.length
            ? "No matching members."
            : "Add people to Team members in Workspace, or add a guest below."}
        </small>
      )}
      {members.length > 0 && (
        <>
          <div className="selectedNames">
            {members.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-label={"Deselect " + m.name}
                onClick={() => change(members.filter((x) => x.id !== m.id))}
              >
                {m.name || "Guest"} ×
              </button>
            ))}
          </div>
          <button type="button" onClick={copy}>
            <Copy />
            {copied || "Copy registration packet"}
          </button>
          {manual && (
            <textarea
              aria-label="Registration details to copy"
              readOnly
              value={text}
              onFocus={(e) => e.target.select()}
            />
          )}
        </>
      )}
      <p>
        Save this roster, then register on the organizer’s site. Copying details
        only puts them on your clipboard.
      </p>
    </div>
  );
}
