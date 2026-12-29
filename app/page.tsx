"use client";
import React, { useState, useEffect, useRef } from "react";
import {
  Compass,
  Bookmark,
  ChevronDown,
  Plus,
  Columns2,
  Search,
  MapPin,
  CalendarDays,
  CalendarPlus,
  LayoutGrid,
  List,
  Layers,
  MessageSquare,
  LayoutDashboard,
  Moon,
  Sun,
  Heart,
  Bell,
  Clock3,
  Users,
  Earth,
  SlidersHorizontal,
  Orbit,
  Code,
  Mountain,
  Flame,
  Rocket,
  Binary,
  BrainCircuit,
  Coffee,
  Headphones,
  Sparkles,
  Gem,
  Puzzle,
  Bot,
  Waves,
  Check,
  BadgeCheck,
  ArrowUpDown,
  X,
  Trash2,
  Pencil,
  FolderKanban,
  Download,
  RefreshCw,
  ShieldQuestion,
  TriangleAlert,
  ChevronRight,
  CalendarClock,
  Radio,
  Boxes,
  Cpu,
  CodeXml,
  Hexagon,
  Zap,
  Workflow,
  BookOpen,
  SquareCheckBig,
  UserRoundPlus,
  UserRound,
  Upload,
  LogOut,
} from "lucide-react";
import {
  initial,
  availabilities,
  confirmed,
  canonical,
  schema,
  blank,
  themes,
  cities,
  days,
  duplicate,
  invalid,
  nowIST,
  status,
  normalize,
  region,
  limits,
  hostCountries,
} from "./data";
import type { Board, Hack, Member, Project } from "./data";
import { mergeFeed, upgrade } from "./catalog";
import type { SyncResult } from "./timing";
import type { Report } from "./feed";
import { Globe } from "./globe";
import { Directory, Switches, Discover, location, modes } from "./extras";
import {
  calendarMilestones,
  googleCalendarMilestoneUrl,
} from "./calendar";
import { TeamChat, eventChannelId } from "./chat";
import { HubView } from "./hub";
import {
  clearDraftClientCache,
  statusLabel,
  useServerDraft,
} from "./drafts";
const uid = () => crypto.randomUUID();

const fmt = (d: string, y = true) =>
  d
    ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: y ? "numeric" : undefined,
        timeZone: "UTC",
      })
    : "";
function dates(e: Hack) {
  const { start: a, end: b } = e;
  if (!a) return "";
  if (!b || a === b) return fmt(a);
  return (
    (a.slice(0, 7) === b.slice(0, 7)
      ? Number(a.slice(-2))
      : fmt(a, a.slice(0, 4) !== b.slice(0, 4))) +
    "–" +
    fmt(b)
  );
}
function deadline(e: Hack) {
  return (
    fmt(e.deadline) +
    (e.time ? " · " + e.time + " IST" : e.deadline ? " · Time unknown" : "")
  );
}
const views = ["Events", "Saved", "Workspace", "Chat", "Hub"];
const stages = [
  "Planning",
  "Registered",
  "In progress",
  "Ready to submit",
  "Submitted",
  "Shortlisted",
  "Completed",
  "Not selected",
];
const icons: Record<string, React.ElementType> = {
  innerve: Orbit,
  goa: Waves,
  chai: Coffee,
  asia: Earth,
  hamirpur: Mountain,
  techacks: Code,
  twilio: Headphones,
  forge: Flame,
  agentic: Bot,
  united: Sparkles,
  vidisha: Gem,
  techacks5: Binary,
  sunny: Rocket,
  devengers: Puzzle,
  texus: BrainCircuit,
  sprint: Zap,
  defy: Hexagon,
  make: Cpu,
  celerate: CodeXml,
  agent: Boxes,
  nexus: Workflow,
};
const colors: Record<string, string> = {
  innerve: "blue",
  goa: "teal",
  asia: "orange",
  chai: "pink",
  techacks: "ink",
  twilio: "redLogo",
  hamirpur: "blue",
  forge: "orange",
  united: "blue",
  devengers: "purple",
  texus: "blue",
  sprint: "purple",
  make: "teal",
  defy: "ink",
  celerate: "orange",
  agent: "blue",
  nexus: "pink",
};
function Logo({ e }: { e: Hack }) {
  const Icon = Object.hasOwn(icons, e.id) ? icons[e.id] : undefined;
  return (
    <div
      className={
        "logo " +
        (colors[e.id] ||
          ["purple", "blue", "teal", "orange", "pink", "ink"][
            e.name.length % 6
          ])
      }
    >
      {Icon ? (
        <Icon
          size={29}
          strokeWidth={2.1}
          fill={e.id === "sprint" ? "currentColor" : "none"}
        />
      ) : (
        e.name.slice(0, 2).toUpperCase()
      )}
      {e.id === "defy" && <span>D</span>}
    </div>
  );
}
function Verify({ e }: { e: Hack }) {
  return e.verified ? (
    <span
      className="verified"
      title={
        e.personal
          ? "Confirmed by you"
          : "Source checked · " + fmt(e.checked || "")
      }
      aria-label={e.personal ? "Confirmed by you" : "Verified"}
    >
      <BadgeCheck size={19} fill="currentColor" stroke="white" />
    </span>
  ) : (
    <span
      className="warning"
      title="Unverified listing"
      aria-label="Unverified"
    >
      <ShieldQuestion size={17} />
    </span>
  );
}
function Tags({ e }: { e: Hack }) {
  return (
    <div className="tags">
      {e.themes.length ? (
        e.themes.map((t) => (
          <span className={"tag t" + themes.indexOf(t)} key={t}>
            {t}
          </span>
        ))
      ) : (
        <Missing text="Theme missing" />
      )}
    </div>
  );
}
function Missing({ text = "Missing" }: { text?: string }) {
  return <span className="warning">{text}</span>;
}
function Status({ e, now }: { e: Hack; now: string }) {
  const state = status(e, now);
  return (
    <span className={"status " + state}>
      <i />
      {state}
    </span>
  );
}
function Select({
  icon: Icon,
  label,
  values,
  value,
  onChange,
}: {
  icon: React.ElementType;
  label: string;
  values: string[];
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <label className={"select " + (value ? "active" : "")}>
      <Icon />
      <span>{value || label}</span>
      <ChevronDown />
      <select
        aria-label={label}
        value={value}
        onChange={(ev) => onChange(ev.target.value)}
      >
        <option value="">
          {label === "City"
            ? "All cities"
            : label === "Registration"
              ? "Any status"
              : "All " + label.toLowerCase() + "s"}
        </option>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
}
function Modal({
  title,
  close,
  wide,
  children,
}: {
  title: string;
  close: () => void;
  wide?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={wide ? "wide" : ""}
    >
      <div className="modalHead">
        <h2>{title}</h2>
        <button aria-label="Close" className="icon" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function fields(e: Hack, now: string) {
  return Object.entries({
    Verification: e.verified ? (
      <span className="verified">
        <BadgeCheck /> {e.personal ? "Confirmed by you" : "Source checked"}{" "}
        {fmt(e.checked || "")}
      </span>
    ) : (
      <Missing text="Unverified" />
    ),
    "Automatic check": e.refreshed
      ? "Schedule or status · " + e.refreshed.replace("T", " ") + " IST"
      : "No live check yet",
    Registration: <Status e={e} now={now} />,
    Format: e.mode === "Unknown" ? <Missing /> : e.mode,
    Country: hostCountries(e).join(", "),
    Category: e.category || "Uncategorized",
    "Registration deadline": deadline(e),
    "Submission deadline": e.submission
      ? fmt(e.submission) +
        (e.submissionTime
          ? " · " + e.submissionTime + " IST"
          : " · Time unknown")
      : "",
    Opens: fmt(e.opens),
    "Event dates": e.windowOnly ? "Not independently listed" : dates(e),
    "Submission window": e.windowOnly ? dates(e) : "—",
    City: e.city || (e.mode === "Online" ? "Remote" : ""),
    Venue: e.venue,
    Theme: <Tags e={e} />,
    Eligibility: e.eligibility,
    "Team size": e.team,
    Fees: e.fees,
    Prizes: e.prizes,
    "Registration link": e.link ? (
      <a href={e.link} target="_blank" rel="noreferrer">
        {e.verified ? "Official registration" : "Unverified link"}
      </a>
    ) : (
      ""
    ),
    Source: e.source ? (
      <a href={e.source} target="_blank" rel="noreferrer">
        Listing source
      </a>
    ) : (
      "—"
    ),
    Notes: e.notes || "—",
  });
}
function Details({ e, now }: { e: Hack; now: string }) {
  const milestones = calendarMilestones(e);
  const [detailOpen, setDetailOpen] = useState(false);
  const [evLoading, setEvLoading] = useState(false);
  const [evDetail, setEvDetail] = useState<{
    eventStatus?: string;
    availability?: string;
    linkStatus?: string;
    fields?: Record<
      string,
      {
        value: unknown;
        verificationStatus: string;
        sourceUrl?: string;
        sourceType?: string;
        verifiedAt?: string;
        freshnessStatus?: string;
      }
    >;
    conflicts?: {
      field: string;
      previousValue: unknown;
      candidateValue: unknown;
      status: string;
      reason: string;
    }[];
  } | null>(null);
  const [evHistory, setEvHistory] = useState<
    {
      field: string;
      previousValue: unknown;
      newValue: unknown;
      at: string;
      reason: string;
    }[]
  >([]);
  useEffect(() => {
    if (!detailOpen || evDetail !== null) return;
    setEvLoading(true);
    fetch("/api/discover?eventId=" + encodeURIComponent(e.id), {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setEvDetail(d.verificationDetail || null);
          setEvHistory(d.verificationHistory || []);
        }
      })
      .catch(() => {})
      .finally(() => setEvLoading(false));
  }, [detailOpen, evDetail, e.id]);
  return (
    <div className="pad">
      <div className="detailTitle">
        <Logo e={e} />
        <h2>
          {e.name} <Verify e={e} />
        </h2>
      </div>
      {milestones.length > 0 && (
        <div
          className="row"
          style={{ marginBottom: 14, flexWrap: "wrap", gap: 8 }}
        >
          {milestones.map((m) => (
            <a
              key={m.uid}
              href={googleCalendarMilestoneUrl(e, m)}
              target="_blank"
              rel="noreferrer"
              className="btn"
            >
              <CalendarPlus />
              {m.label}
              {m.allDay ? " (all-day)" : ""}
            </a>
          ))}
        </div>
      )}
      {(!e.fees || !e.team || (!e.deadline && e.submission)) && (
        <div
          className="plannerHint"
          style={{ marginBottom: 12, fontSize: 13 }}
          role="note"
        >
          <ShieldQuestion />
          <span>
            {[
              !e.fees && "Registration fee unavailable (not assumed Free).",
              !e.team && "Team size has not been published.",
              !e.deadline &&
                e.submission &&
                "Submission deadline published. Registration deadline unknown.",
            ]
              .filter(Boolean)
              .join(" ")}
          </span>
        </div>
      )}
      <dl>
        {fields(e, now).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || <Missing />}</dd>
          </div>
        ))}
      </dl>
      <details
        style={{ marginTop: 14 }}
        onToggle={(ev) =>
          setDetailOpen((ev.currentTarget as HTMLDetailsElement).open)
        }
      >
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
          Verification details &amp; evidence
        </summary>
        {evLoading ? (
          <p className="teamMuted">Loading verification evidence…</p>
        ) : !evDetail ? (
          <p className="teamMuted" style={{ fontSize: 13 }}>
            Legacy catalog record — field-level evidence will populate on the
            next official verification check.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 8, marginTop: 8, fontSize: 13 }}>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="tag t0">Status: {evDetail.eventStatus}</span>
              <span className="tag t0">
                Availability: {evDetail.availability}
              </span>
              <span className="tag t0">Link: {evDetail.linkStatus}</span>
            </div>
            {evDetail.conflicts &&
              evDetail.conflicts.some((c) => c.status === "UNRESOLVED") && (
                <div className="alert" role="alert">
                  <TriangleAlert />
                  <span>
                    Conflicting deadlines or details detected. Check official
                    sources before applying.
                  </span>
                </div>
              )}
            {evDetail.fields && (
              <div className="teamTableWrap">
                <table className="teamTable">
                  <thead>
                    <tr>
                      <th>Field</th>
                      <th>Status</th>
                      <th>Source</th>
                      <th>Last verified</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(evDetail.fields)
                      .filter(([, f]) => f.verificationStatus !== "MISSING")
                      .map(([k, f]) => (
                        <tr key={k}>
                          <td>{k}</td>
                          <td>{f.verificationStatus}</td>
                          <td>
                            {f.sourceUrl ? (
                              <a
                                href={f.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {f.sourceType || "Official source"}
                              </a>
                            ) : (
                              f.sourceType || "Legacy"
                            )}
                          </td>
                          <td>{f.verifiedAt ? fmt(f.verifiedAt.slice(0, 10)) : "—"}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
            {evHistory.length > 0 && (
              <div>
                <strong>Recent verified changes</strong>
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {evHistory.slice(0, 5).map((h, i) => (
                    <li key={i}>
                      {h.field}: {String(h.previousValue || "—")} →{" "}
                      {String(h.newValue || "—")} ({h.at.slice(0, 10)})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </details>
    </div>
  );
}
function Comparison({ events, now }: { events: Hack[]; now: string }) {
  return (
    <div className="compareScroll">
      <table>
        <thead>
          <tr>
            <th>Event</th>
            {events.map((e) => (
              <th key={e.id}>{e.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fields(events[0], now).map(([k], i) => (
            <tr key={k}>
              <th>{k}</th>
              {events.map((e) => (
                <td key={e.id}>{fields(e, now)[i][1] || <Missing />}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const noFilters = {
  scope: "",
  format: "",
  country: "",
  category: "",
  size: "",
  verification: "",
  fee: "",
  theme: "",
  registration: "",
  city: "",
  deadline: "",
  query: "",
  date: "",
};
export default function App() {
  const [board, setBoard] = useState<Board>(initial),
    owner = useRef(""),
    rev = useRef(-1),
    sharedRev = useRef(-1),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [now, setNow] = useState("2026-12-18T00:00");
  const [tab, setTab] = useState(0),
    [list, setList] = useState(false),
    [menu, setMenu] = useState(false),
    [mode, setMode] = useState(""),
    [id, setId] = useState(""),
    [selection, setSelection] = useState<string[]>([]),
    [filters, setFilters] = useState(noFilters),
    [sort, setSort] = useState("Deadline"),
    [editing, setEditing] = useState(false);
  const [advanced, expand] = useState(false),
    [pickerQuery, setPickerQuery] = useState("");
  const { events: records, projects, members, profile } = board;
  const [report, setReport] = useState<Report>(),
    [syncing, setSyncing] = useState(false),
    [syncError, setSyncError] = useState(""),
    [accountEmail, setAccountEmail] = useState(""),
    [isAdmin, setIsAdmin] = useState(false),
    [verificationSummary, setVerificationSummary] = useState<
      Record<
        string,
        {
          eventStatus: string;
          availability: string;
          linkStatus: string;
          conflictCount: number;
          legacy?: boolean;
          updatedAt: string;
        }
      >
    >({}),
    [chatChannel, setChatChannel] = useState("team"),
    [dark, setDark] = useState(false),
    [pendingBadge, setPendingBadge] = useState(0),
    [notifUnread, setNotifUnread] = useState(0),
    [notifPopup, setNotifPopup] = useState<{
      id: string;
      title: string;
      body: string;
      count: number;
    } | null>(null);
  const shownNotifs = useRef<Set<string>>(new Set());
  const navRef = useRef<HTMLElement>(null);
  const [glide, setGlide] = useState<{ left: number; width: number } | null>(
    null,
  );
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const btn = nav.querySelector<HTMLButtonElement>("button.current");
      if (btn) {
        setGlide({ left: btn.offsetLeft, width: btn.offsetWidth });
      }
    };
    measure();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    ro?.observe(nav);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [tab, ready, isAdmin, pendingBadge]);
  useEffect(() => {
    const savedTheme = localStorage.getItem("hr-theme");
    const useDark =
      savedTheme === "dark" ||
      (!savedTheme &&
        window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    setDark(useDark);
    document.documentElement.dataset.theme = useDark ? "dark" : "light";
  }, []);
  useEffect(() => {
    if (!ready) {
      setPendingBadge(0);
      setNotifUnread(0);
      setNotifPopup(null);
      shownNotifs.current.clear();
      return;
    }
    const fetchCounts = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/hub", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            d: {
              currentUserId?: string;
              requests?: { status: string }[];
              unreadNotifications?: number;
              notifications?: {
                id: string;
                title: string;
                body: string;
                readBy: string[];
              }[];
            } | null,
          ) => {
            if (!d) return;
            if (isAdmin && d.requests) {
              setPendingBadge(
                d.requests.filter((x) => x.status === "Pending").length,
              );
            }
            if (typeof d.unreadNotifications === "number") {
              setNotifUnread(d.unreadNotifications);
            }
            if (d.notifications && d.currentUserId) {
              const unread = d.notifications.filter(
                (n) => !n.readBy.includes(d.currentUserId!),
              );
              const fresh = unread.filter(
                (n) => !shownNotifs.current.has(n.id),
              );
              if (fresh.length > 0) {
                for (const n of fresh) shownNotifs.current.add(n.id);
                setNotifPopup({
                  id: fresh[0].id,
                  title:
                    fresh.length === 1
                      ? fresh[0].title
                      : `${unread.length} unread notifications`,
                  body: fresh[0].body,
                  count: unread.length,
                });
              } else if (unread.length === 0) {
                setNotifPopup(null);
              } else {
                setNotifPopup((prev) =>
                  prev && unread.some((n) => n.id === prev.id) ? prev : null,
                );
              }
            }
          },
        )
        .catch(() => {});
    };
    fetchCounts();
    const timer = setInterval(fetchCounts, 10000);
    window.addEventListener("focus", fetchCounts);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", fetchCounts);
    };
  }, [ready, isAdmin]);
  function toggleTheme() {
    const next = !dark;
    setDark(next);
    localStorage.setItem("hr-theme", next ? "dark" : "light");
    document.documentElement.dataset.theme = next ? "dark" : "light";
  }
  const lock = useRef(false),
    recent = useRef<Hack[]>([]),
    metaSeq = useRef<Map<string, number>>(new Map());
  const events = records.filter(
    (e) =>
      confirmed(e) &&
      (!report?.alerts.includes(canonical(e.link)) ||
        (!!e.reviewed &&
          e.reviewed >=
            (report.log.find(
              (x) => x.name === e.name && x.detail.startsWith("Organizer text"),
            )?.at || report.attempt))),
  );
  const hidden = records.filter((e) => !events.includes(e));
  const label = profile.team || profile.name || "My profile";
  const initials = (profile.name || profile.team)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  async function sync(manual = false) {
    if (lock.current) return;
    lock.current = true;
    setSyncing(true);
    setSyncError("");
    try {
      const res = await fetch("/api/discover" + (manual ? "?manual=1" : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (!res.ok) throw Error();
      type FeedReply = { events: Hack[]; report: Report; result: SyncResult };
      let data = (await res.json()) as FeedReply;
      if (data.result === "busy") {
        // Another user's request is already scanning. Poll the cache only, never start another scan.
        const last = data.report.attemptMs;
        for (const ms of [2000, 4000, 7000, 10000, 13000]) {
          await new Promise((resolve) => setTimeout(resolve, ms));
          const check = await fetch("/api/discover", { cache: "no-store" });
          if (check.status === 401) {
            window.location.replace("/login");
            return;
          }
          if (!check.ok) throw Error();
          const recent = (await check.json()) as FeedReply;
          if (recent.report.attemptMs !== last) {
            data = { ...recent, result: "checked" };
            break;
          }
        }
      }
      recent.current = data.events;
      setReport(data.report);
      if ("verificationSummary" in data && data.verificationSummary) {
        setVerificationSummary(
          data.verificationSummary as typeof verificationSummary,
        );
      }
      setBoard((b) => mergeFeed(b, data.events));
      if (data.result === "busy")
        setSyncError("Another check is still pending. Try again shortly.");
      else if (data.result === "conflict")
        setSyncError(
          "Feed changed during this scan. Latest saved events loaded.",
        );
      else if (manual)
        setToast(
          data.result === "cooldown"
            ? "Recently checked. Try again in a minute."
            : data.result === "deferred"
              ? "Some checks are pending and will retry when eligible."
              : data.report.status === "SUCCESS"
                ? data.report.added > 0
                  ? `${data.report.verified} listings checked · ${data.report.added} new`
                  : "No new hackathons found during completed checks."
                : data.report.status === "PARTIAL_SUCCESS"
                  ? "Refresh partially completed. Some sources are unavailable."
                  : data.report.verified
                    ? data.report.verified +
                      " listings checked · " +
                      data.report.added +
                      " new"
                    : "Showing previously verified listings.",
        );
    } catch {
      setSyncError("Could not refresh sources. Showing saved data.");
    } finally {
      lock.current = false;
      setSyncing(false);
    }
  }
  useEffect(() => {
    if (!ready) return;
    const first = setTimeout(() => {
      if (document.visibilityState === "visible") void sync();
    }, 0);
    const resume = () => {
      if (document.visibilityState === "visible") void sync();
    };

    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      clearTimeout(first);

      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [ready]);
  const current = records.find((e) => e.id === id);
  const selected = selection
    .map((id) => records.find((e) => e.id === id)!)
    .filter(Boolean);
  const project = projects.find((p) => p.eventId === id);
  const { theme, city, registration, deadline: cut, query, date } = filters;
  const { scope, format, country, category, size, verification, fee } = filters;
  const extras = [country, category, size, verification, fee].filter(
    Boolean,
  ).length;
  const saved = events.filter((e) => e.saved);
  const all = tab === 1 ? saved : events;
  const open = all.filter((e) => status(e, now) === "Open"),
    soon = open.filter((e) => days(e.deadline || e.submission, now) <= 7);
  const filtered = all
    .filter((e) => {
      const d = days(e.deadline || e.submission, now),
        range = limits(e.team);
      return (
        region(e, scope) &&
        (!format || format === e.mode) &&
        (!country || hostCountries(e).includes(country)) &&
        (!category ||
          (category === "Uncategorized"
            ? !e.category
            : e.category === category)) &&
        (!size ||
          !e.team.trim() ||
          /no limit|any|unlimited/i.test(e.team) ||
          (!!range && Number(size) >= range[0] && Number(size) <= range[1])) &&
        (!verification ||
          (verification === "Confirmed by me"
            ? !!e.personal
            : verification === "Official source"
              ? !e.personal
              : verification === "Verified"
                ? verificationSummary[e.id]?.eventStatus === "VERIFIED" ||
                  (!verificationSummary[e.id] && e.verified)
                : verification === "Partially verified"
                  ? verificationSummary[e.id]?.eventStatus ===
                    "PARTIALLY_VERIFIED"
                  : verification === "Stale"
                    ? verificationSummary[e.id]?.eventStatus === "STALE"
                    : verification === "Needs review"
                      ? verificationSummary[e.id]?.eventStatus ===
                          "CONFLICTING" ||
                        verificationSummary[e.id]?.eventStatus ===
                          "PENDING_VERIFICATION" ||
                        !e.verified
                      : verification === "Missing registration deadline"
                        ? !e.deadline
                        : verification === "Missing eligibility"
                          ? !e.eligibility?.trim()
                          : true)) &&
        (!fee || /^free/i.test(e.fees)) &&
        (!theme || e.themes.includes(theme)) &&
        (!city ||
          e.city === city ||
          (city === "Mumbai" && e.id === "impact")) &&
        (!registration || registration === status(e, now)) &&
        (!cut ||
          (cut === "Missing"
            ? !(e.deadline || e.submission)
            : cut === "On or before"
              ? !date ||
                ((e.deadline || e.submission) &&
                  (e.deadline || e.submission) <= date)
              : d >= 0 && d <= parseInt(cut) && status(e, now) !== "Closed")) &&
        [
          e.name,
          e.country,
          e.otherCountries,
          e.mode,
          e.category,
          e.city,
          e.venue,
          ...e.themes,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .sort((a, b) =>
      sort === "Name"
        ? a.name.localeCompare(b.name)
        : sort === "Event date"
          ? (a.start || "z").localeCompare(b.start || "z")
          : sort === "Deadline"
            ? Number(status(a, now) === "Closed") -
                Number(status(b, now) === "Closed") ||
              (a.deadline || a.submission || "z").localeCompare(
                b.deadline || b.submission || "z",
              ) ||
              (a.time || a.submissionTime).localeCompare(
                b.time || b.submissionTime,
              )
            : 0,
    );
  useEffect(() => {
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("hackradar-session")
        : null;
    if (channel) channel.onmessage = () => window.location.replace("/login");
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", onShow);
    const mount = setTimeout(() => {
      setNow(nowIST());
      setList(localStorage.getItem("view") === "list");
      void refresh();
    }, 0);
    const t = setInterval(() => setNow(nowIST()), 30000);
    return () => {
      channel?.close();
      window.removeEventListener("pageshow", onShow);
      clearTimeout(mount);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(""), 3000);
      return () => clearTimeout(t);
    }
  }, [toast]);
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/board", { cache: "no-store" });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (!res.ok) throw Error();
      const data = (await res.json()) as {
        owner: string;
        accountEmail: string;
        isAdmin?: boolean;
        board: Board;
        revision: number;
        sharedRevision?: number;
        report?: Report;
        verificationSummary?: typeof verificationSummary;
      };
      if (!data.owner) throw Error();
      if (owner.current && owner.current !== data.owner) {
        clearDraftClientCache();
      }
      owner.current = data.owner;
      setAccountEmail(data.accountEmail);
      setIsAdmin(Boolean(data.isAdmin));
      setReport((data as { report?: Report }).report);
      if (data.verificationSummary) {
        setVerificationSummary(data.verificationSummary);
      }
      setBoard(data.board);
      rev.current = data.revision;
      if (typeof data.sharedRevision === "number") {
        sharedRev.current = data.sharedRevision;
      }
      setReady(true);
      setSelection([]);
    } catch {
      setError(
        "Could not load the workspace. Check your connection and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function save(next: Board, message: string, done?: () => void) {
    if (busy || !ready) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/board", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: owner.current,
          revision: rev.current,
          sharedRevision:
            sharedRev.current >= 0 ? sharedRev.current : undefined,
          board: next,
        }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json()) as {
        board: Board;
        revision: number;
        sharedRevision?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not save changes.");
        return;
      }
      rev.current = data.revision;
      if (typeof data.sharedRevision === "number") {
        sharedRev.current = data.sharedRevision;
      }
      setBoard(mergeFeed(next, recent.current));
      setMode("");
      setToast(message);
      done?.();
    } catch {
      setError("Save failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  function show(m: string, eventId = id) {
    if (
      !isAdmin &&
      ["add", "edit", "remove", "members"].includes(m)
    ) {
      setError("Only the administrator can make this change.");
      return;
    }
    setError("");
    setId(eventId);
    setMode(m);
    setPickerQuery("");
    setMenu(false);
  }
  function close() {
    if (!busy) {
      setMode("");
      setError("");
    }
  }
  function nav(t: number) {
    window.scrollTo(0, 0);
    setTab(t);
    setMenu(false);
    setFilters(noFilters);
    expand(false);
    setEditing(false);
    setId("");
    close();
  }
  function goProject(eventId: string) {
    nav(2);
    setId(eventId);
    setEditing(true);
  }
  async function toggle(e: Hack) {
    const nextSaved = !e.saved;
    const seq = (metaSeq.current.get(e.id) || 0) + 1;
    metaSeq.current.set(e.id, seq);
    setError("");
    // Optimistic update for responsive UI.
    setBoard((prev) => ({
      ...prev,
      events: prev.events.map((x) =>
        x.id === e.id ? { ...x, saved: nextSaved } : x,
      ),
    }));
    try {
      const res = await fetch("/api/board", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: owner.current,
          eventId: e.id,
          saved: nextSaved,
        }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        revision?: number;
        saved?: boolean;
        error?: string;
      };
      // Ignore delayed responses superseded by a newer toggle on the same event.
      if (metaSeq.current.get(e.id) !== seq) return;
      if (!res.ok) {
        setBoard((prev) => ({
          ...prev,
          events: prev.events.map((x) =>
            x.id === e.id ? { ...x, saved: !nextSaved } : x,
          ),
        }));
        setError(data.error || "Could not update bookmark. Please retry.");
        return;
      }
      if (typeof data.revision === "number") {
        rev.current = Math.max(rev.current, data.revision);
      }
      setToast(nextSaved ? "Event saved" : "Removed from saved");
    } catch {
      if (metaSeq.current.get(e.id) !== seq) return;
      setBoard((prev) => ({
        ...prev,
        events: prev.events.map((x) =>
          x.id === e.id ? { ...x, saved: !nextSaved } : x,
        ),
      }));
      setError("Network error. Bookmark was not saved.");
    }
  }
  async function exportData() {
    setMenu(false);
    try {
      const scope = isAdmin ? "admin" : "personal";
      const res = await fetch("/api/backup?scope=" + scope, {
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (!res.ok) throw Error();
      const backup = await res.json();
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(backup, null, 2)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `HackRadar-${scope}-${now.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setToast(
        isAdmin ? "Admin backup exported (v2)" : "Personal backup exported (v2)",
      );
    } catch {
      setError("Could not export backup. Please retry.");
    }
  }
  const alert = error && (
    <div className="alert" role="alert">
      <TriangleAlert />
      {error}
      {!mode && !editing && <button onClick={refresh}>Retry</button>}
    </div>
  );
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="brand" onClick={() => nav(0)}>
            <span className="brandIcon" aria-hidden="true" />
            HackRadar
          </button>
          <nav className="navTabs" ref={navRef} data-tab={tab}>
            {glide && (
              <span
                className="navGlide"
                aria-hidden="true"
                style={{
                  width: glide.width,
                  transform: `translateX(${glide.left}px)`,
                }}
              />
            )}
            {views.map((v, i) => {
              const Icon = [
                Compass,
                Bookmark,
                FolderKanban,
                MessageSquare,
                LayoutDashboard,
              ][i];
              return (
                <button
                  className={tab === i ? "current" : ""}
                  key={v}
                  onClick={() => nav(i)}
                >
                  <Icon />
                  {v}
                  {i === 4 && isAdmin && pendingBadge > 0 && (
                    <span
                      className="navBadge"
                      aria-label={`${pendingBadge} pending requests`}
                    >
                      {pendingBadge > 99 ? "99+" : pendingBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="profile" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {ready && (
              <button
                type="button"
                className="themeBtn notifBtn"
                aria-label="Notifications"
                title="Notifications"
                onClick={() => show("notifications", "")}
              >
                <Bell />
                {notifUnread > 0 && (
                  <span className="notifDot">
                    {notifUnread > 99 ? "99+" : notifUnread}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              className="themeBtn themeToggle"
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              aria-pressed={dark}
              title={dark ? "Light mode" : "Dark mode"}
              onClick={toggleTheme}
            >
              <span key={dark ? "sun" : "moon"} className="toggleIcon">
                {dark ? <Sun /> : <Moon />}
              </span>
            </button>
            <button
              className="team"
              onClick={() => setMenu(!menu)}
              aria-label={label}
              aria-expanded={menu}
            >
              <span className="avatar">{initials || <UserRound />}</span>
              <b>{label}</b>
              <ChevronDown />
            </button>
            {menu && (
              <>
                <div className="outside" onClick={() => setMenu(false)} />
                <div className="dropdown">
                  <strong>{label}</strong>
                  {accountEmail && (
                    <div className="dropdownMail" title={accountEmail}>
                      {accountEmail}
                    </div>
                  )}
                  <button
                    onClick={() => show("profile")}
                    disabled={!ready || editing}
                  >
                    <UserRound />
                    Edit profile
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => show("members")}
                      disabled={!ready || editing}
                    >
                      <Users />
                      Manage team
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setMenu(false);
                      refresh();
                    }}
                    disabled={busy || editing}
                  >
                    <RefreshCw />
                    Reload workspace
                  </button>
                  <button
                    onClick={() => show("discover")}
                    disabled={!ready || editing}
                  >
                    <Radio />
                    Feed activity
                  </button>
                  <button
                    onClick={() => show("restore")}
                    disabled={!ready || editing}
                  >
                    <Upload />
                    Restore data
                  </button>
                  <button onClick={exportData} disabled={!ready}>
                    <Download />
                    Export data
                  </button>
                  <div className="dropdownDivider" />
                  <button
                    className="signOutBtn"
                    onClick={async () => {
                      setMenu(false);
                      try {
                        const result = await fetch("/api/auth/logout-all", {
                          method: "POST",
                        });
                        if (!result.ok) throw Error();
                        clearDraftClientCache();
                        window.location.replace("/login");
                      } catch {
                        setError("Could not revoke all sessions. Retry.");
                      }
                    }}
                  >
                    <LogOut />
                    Sign out all devices
                  </button>
                  <button
                    className="signOutBtn"
                    onClick={async () => {
                      setMenu(false);
                      try {
                        const result = await fetch("/api/auth/logout", {
                          method: "POST",
                        });
                        if (!result.ok) throw Error();
                        clearDraftClientCache();
                        if (typeof BroadcastChannel !== "undefined") {
                          const channel = new BroadcastChannel(
                            "hackradar-session",
                          );
                          channel.postMessage("logout");
                          channel.close();
                        }
                        window.location.replace("/login");
                      } catch {
                        setError(
                          "Sign out failed. Check your connection and try again.",
                        );
                      }
                    }}
                  >
                    <LogOut />
                    Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        {!mode && !editing && alert}
        {!ready ? (
          !error && <p className="loading">Loading events…</p>
        ) : tab === 4 ? (
          <HubView
            events={events}
            members={members}
            projects={projects}
            now={now}
            report={report}
            isAdmin={isAdmin}
            onPendingChange={setPendingBadge}
          />
        ) : tab === 3 ? (
          <TeamChat
            events={events}
            projects={projects}
            initialChannel={chatChannel}
          />
        ) : tab !== 2 ? (
          <>
            <section className="hero">
              <Globe />
              <h1>{tab ? "Saved events" : "Explore hackathons"}</h1>
              <div className="stats">
                <span>
                  {all.length} {all.length === 1 ? "event" : "events"}
                </span>
                <span>
                  <i />
                  {open.length} open
                </span>
                <span>
                  <i />
                  {soon.length} closing soon
                </span>
              </div>
              <div className="row">
                {isAdmin && (
                  <button className="primary" onClick={() => show("add", "")}>
                    <Plus />
                    Add event
                  </button>
                )}
                <button
                  onClick={() => {
                    setSelection(
                      selection.filter((s) => events.some((e) => e.id === s)),
                    );
                    show("pick");
                  }}
                >
                  <Columns2 />
                  Compare
                </button>
                <button
                  className="findMore"
                  onClick={() => show("discover", "")}
                >
                  <RefreshCw className={syncing ? "spinning" : ""} />
                  {syncing
                    ? "Syncing"
                    : syncError ||
                        (report?.attempt &&
                          !report.verified &&
                          !report.added &&
                          !report.discovery)
                      ? "Check feed"
                      : "Feed activity"}
                </button>
              </div>
            </section>
            {(syncError ||
              (!syncing &&
                report?.attempt &&
                !report.verified &&
                !report.added &&
                !report.discovery)) && (
              <button className="stale" onClick={() => show("discover")}>
                <TriangleAlert />
                {syncError ||
                  "Live checks unavailable. Viewing previously checked listings."}{" "}
                View details
              </button>
            )}
            <Switches
              scope={scope}
              format={format}
              setRegion={(scope) =>
                setFilters({ ...filters, scope, city: "", country: "" })
              }
              setMode={(format) => setFilters({ ...filters, format })}
            />
            <div className="filters">
              <div className="search">
                <Search />
                <input
                  aria-label="Search events"
                  type="search"
                  placeholder="Search hackathons..."
                  value={query}
                  onChange={(e) =>
                    setFilters({ ...filters, query: e.target.value })
                  }
                />
              </div>
              <Select
                icon={Layers}
                label="Theme"
                values={Array.from(
                  new Set([...themes, ...events.flatMap((e) => e.themes)]),
                )}
                value={theme}
                onChange={(theme) => setFilters({ ...filters, theme })}
              />
              <Select
                icon={Radio}
                label="Registration"
                values={["Open", "Upcoming", "Closed", "Unknown"]}
                value={registration}
                onChange={(registration) =>
                  setFilters({ ...filters, registration })
                }
              />
              <Select
                icon={MapPin}
                label="City"
                values={Array.from(
                  new Set([
                    ...cities,
                    "Mumbai",
                    ...events.map((e) => e.city).filter(Boolean),
                  ]),
                )}
                value={city}
                onChange={(city) => setFilters({ ...filters, city })}
              />
              <Select
                icon={CalendarDays}
                label="Deadline"
                values={[
                  "7 days",
                  "14 days",
                  "30 days",
                  "On or before",
                  "Missing",
                ]}
                value={cut}
                onChange={(deadline) =>
                  setFilters({ ...filters, deadline, date: "" })
                }
              />
              <button
                className={
                  "advancedButton " + (advanced || extras ? "active" : "")
                }
                aria-label="More filters"
                aria-expanded={advanced}
                onClick={() => expand(!advanced)}
                title="More filters"
              >
                <SlidersHorizontal />
                {extras > 0 && <b>{extras}</b>}
              </button>
              <div className="toggle" data-state={list ? "list" : "grid"}>
                {[LayoutGrid, List].map((Icon, i) => (
                  <button
                    className={list === Boolean(i) ? "on" : ""}
                    aria-label={i ? "List view" : "Grid view"}
                    aria-pressed={list === Boolean(i)}
                    key={i}
                    onClick={() => {
                      setList(Boolean(i));
                      localStorage.setItem("view", i ? "list" : "grid");
                    }}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </div>
            {advanced && (
              <section className="advanced">
                <label>
                  Country or scope
                  <select
                    value={country}
                    onChange={(ev) =>
                      setFilters({
                        ...filters,
                        country: ev.target.value,
                        scope: "",
                        city: "",
                      })
                    }
                  >
                    <option value="">Any country</option>
                    {[...new Set(events.flatMap(hostCountries))]
                      .sort()
                      .map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                  </select>
                </label>
                <label>
                  My category
                  <select
                    value={category}
                    onChange={(ev) =>
                      setFilters({ ...filters, category: ev.target.value })
                    }
                  >
                    <option value="">Any category</option>
                    {[
                      ...new Set([
                        "Uncategorized",
                        ...events.map((e) => e.category).filter(Boolean),
                      ]),
                    ].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Team size
                  <input
                    type="number"
                    min="1"
                    placeholder="Any size"
                    value={size}
                    onChange={(ev) =>
                      setFilters({ ...filters, size: ev.target.value })
                    }
                  />
                </label>
                <label>
                  Checked by
                  <select
                    value={verification}
                    onChange={(ev) =>
                      setFilters({ ...filters, verification: ev.target.value })
                    }
                  >
                    <option value="">All sources</option>
                    <option>Verified</option>
                    <option>Partially verified</option>
                    <option>Stale</option>
                    <option>Needs review</option>
                    <option>Missing registration deadline</option>
                    <option>Missing eligibility</option>
                    <option>Official source</option>
                    <option>Confirmed by me</option>
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!fee}
                    onChange={(ev) =>
                      setFilters({
                        ...filters,
                        fee: ev.target.checked ? "free" : "",
                      })
                    }
                  />
                  Free only
                </label>
              </section>
            )}
            {cut === "On or before" && (
              <label className="before">
                Deadline on or before{" "}
                <input
                  type="date"
                  value={date}
                  onChange={(e) =>
                    setFilters({ ...filters, date: e.target.value })
                  }
                />
              </label>
            )}
            <div className="sectionHead">
              <div className="row">
                <h2>
                  {tab
                    ? "Saved events"
                    : Object.values(filters).some(Boolean)
                      ? "Results"
                      : "All events"}
                </h2>
                <span className="count">{filtered.length}</span>
                {Object.values(filters).some(Boolean) && (
                  <button
                    className="link"
                    onClick={() => setFilters(noFilters)}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <label className="sort">
                <ArrowUpDown />
                <span>Sort by</span> {sort}
                <ChevronDown />
                <select
                  aria-label="Sort by"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  {["Deadline", "Event date", "Name", "Recently added"].map(
                    (v) => (
                      <option key={v}>{v}</option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <div className={list ? "cards list" : "cards"}>
              {filtered.map((e) => {
                const diff = days(e.deadline || e.submission, now),
                  urgent = diff <= 7 && status(e, now) === "Open";
                return (
                  <article key={e.id} className="card eventCard">
                    <div className="cardTitle">
                      <Logo e={e} />
                      <div>
                        <h3>
                          <button
                            className="stretch"
                            onClick={() => show("details", e.id)}
                          >
                            {e.name}
                          </button>{" "}
                          <Verify e={e} />
                        </h3>
                        <div className="location">
                          <MapPin />
                          {location(e) || <Missing text="Location missing" />}
                          <span className="middot">·</span>
                          <span className="formatName">
                            {e.mode === "Unknown" ? "Mode missing" : e.mode}
                          </span>
                          {!e.verified && <Missing text=" · Unverified" />}
                        </div>
                      </div>
                    </div>
                    <button
                      disabled={busy}
                      className={"icon bookmark " + (e.saved ? "marked" : "")}
                      title={e.saved ? "Unsave event" : "Save event"}
                      aria-label={(e.saved ? "Unsave " : "Save ") + e.name}
                      onClick={() => toggle(e)}
                    >
                      <Bookmark fill={e.saved ? "currentColor" : "none"} />
                    </button>
                    <div className="cardTags">
                      <Tags e={e} />
                      {e.category && (
                        <span className="tag own">{e.category}</span>
                      )}
                      {verificationSummary[e.id]?.eventStatus ===
                        "CONFLICTING" && (
                        <span className="tag t1" title="Conflicting source details">
                          Conflict
                        </span>
                      )}
                      {verificationSummary[e.id]?.eventStatus === "STALE" && (
                        <span className="tag t1" title="Previously verified; latest check stale">
                          Stale
                        </span>
                      )}
                    </div>
                    <div className="facts">
                      <span>
                        <CalendarDays />
                        {e.windowOnly
                          ? "Submissions · " + dates(e)
                          : dates(e) || <Missing text="Dates missing" />}
                      </span>
                      <span>
                        <Users />
                        {e.team ? (
                          e.team +
                          (e.team === "1"
                            ? " member"
                            : /^[\d –-]+$/.test(e.team)
                              ? " members"
                              : "")
                        ) : (
                          <Missing text="Team size missing" />
                        )}
                      </span>
                    </div>
                    <div className="cardFoot">
                      <Status e={e} now={now} />
                      <span
                        className={"deadline " + (urgent ? "urgent" : "")}
                        title={
                          deadline(e) ||
                          (e.submission
                            ? "Submit " +
                              fmt(e.submission) +
                              " " +
                              e.submissionTime +
                              " IST"
                            : "Registration deadline missing")
                        }
                      >
                        <Clock3 />
                        {e.deadline ? (
                          urgent && diff <= 1 ? (
                            diff === 0 ? (
                              "Due today"
                            ) : (
                              "Due tomorrow"
                            )
                          ) : (
                            "Deadline " + fmt(e.deadline, false)
                          )
                        ) : e.submission ? (
                          <span title="Registration cutoff unknown">
                            Submit {fmt(e.submission, false)}
                          </span>
                        ) : (
                          <Missing text="No deadline" />
                        )}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
            {!filtered.length && (
              <div className="empty">
                <Search />
                <h2>
                  {tab && !saved.length
                    ? "No saved events"
                    : "No matching events"}
                </h2>
                <p>
                  {tab && !saved.length
                    ? "Use the bookmark on an event to keep it here."
                    : "Adjust your filters or add a new hackathon."}
                </p>
                <button onClick={() => nav(0)}>View all events</button>
              </div>
            )}
            <footer>
              Deadlines use IST. Filters use the submission cutoff when
              registration has no published deadline. Closing soon means within
              7 days. Global online events appear under International. Check
              eligibility with the organizer.
            </footer>
          </>
        ) : editing && current ? (
          <ProjectEditor
            key={id}
            ownerId={owner.current}
            e={current}
            project={project}
            board={board}
            busy={busy}
            back={() => nav(2)}
            save={(p, done) =>
              save(
                {
                  ...board,
                  projects: [
                    p,
                    ...projects.filter((q) => q.eventId !== p.eventId),
                  ],
                },
                "Project saved",
                () => {
                  done?.();
                  nav(2);
                },
              )
            }
            remove={() => show("removeProject")}
          >
            {!mode && alert}
          </ProjectEditor>
        ) : (
          <>
            <div className="workspaceHead">
              <div>
                <div className="eyebrow">
                  {profile.team || profile.name || "My projects"}
                </div>
                <h1>Submission workspace</h1>
              </div>
              <div className="row">
                {isAdmin && (
                  <button onClick={() => show("members")}>
                    <Users />
                    Team members
                  </button>
                )}
                <button className="primary" onClick={() => show("choose")}>
                  <Plus />
                  New project
                </button>
              </div>
            </div>
            <h2>
              Projects <span className="count">{projects.length}</span>
            </h2>
            <div className="projects">
              {projects.map((p) => {
                const e = records.find((e) => e.id === p.eventId)!;
                return (
                  <article className="card project" key={p.eventId}>
                    <div className="cardTitle">
                      <Logo e={e} />
                      <div>
                        <h3>
                          <button
                            className="stretch"
                            onClick={() => goProject(e.id)}
                          >
                            {e.name}
                          </button>
                        </h3>
                        <div className="location">
                          {location(e)} · {e.mode}
                        </div>
                      </div>
                      <span className="tag t0">{p.status}</span>
                    </div>
                    <h3>{p.title || "Untitled project"}</h3>
                    <p>{p.idea || "Add an idea summary"}</p>
                    <progress
                      value={p.tasks.filter((t) => t.done).length}
                      max={p.tasks.length || 1}
                    />
                    <div className="progressText">
                      {p.tasks.filter((t) => t.done).length} of {p.tasks.length}{" "}
                      deliverables complete
                    </div>
                    <div className="cardFoot">
                      <span>
                        <Users />
                        {p.members.length}{" "}
                        {p.members.length === 1 ? "member" : "members"}
                      </span>
                      <span>
                        <CalendarClock />
                        {p.due ? "Due " + fmt(p.due) : "No due date"}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
            {!projects.length && (
              <div className="empty">
                Create a project to plan your first submission.
              </div>
            )}
          </>
        )}
      </main>
      {mode && (
        <Modal
          key={mode}
          wide={mode === "compare" || mode === "members"}
          title={
            (
              {
                discover: "Feed activity",
                notifications: "Notifications",
                profile: "Edit profile",
                restore: "Restore data",
                add: "Add event",
                edit: "Edit event",
                details: "Event details",
                pick: "Compare events",
                compare: "Event comparison",
                members: "Team members",
                choose: "Select a hackathon",
                remove: "Delete event?",
                removeProject: "Delete project?",
              } as Record<string, string>
            )[mode]
          }
          close={close}
        >
          {mode === "notifications" && (
            <NotificationsModal
              events={events}
              isAdmin={isAdmin}
              onUnreadChange={(count) => {
                setNotifUnread(count);
                if (count === 0) setNotifPopup(null);
              }}
            />
          )}
          {mode === "profile" && (
            <ProfileForm
              ownerId={owner.current}
              original={profile}
              busy={busy}
              save={(profile, done) =>
                save({ ...board, profile }, "Profile updated", done)
              }
            >
              {alert}
            </ProfileForm>
          )}
          {mode === "restore" && (
            <Restore
              isAdmin={isAdmin}
              onRestored={async (msg) => {
                setMode("");
                setToast(msg);
                await refresh();
              }}
            >
              {alert}
            </Restore>
          )}
          {mode === "discover" && (
            <Discover
              report={report}
              syncing={syncing}
              sync={() => sync(true)}
              error={syncError}
              hidden={hidden}
              edit={(id) => show("edit", id)}
            />
          )}
          {mode === "pick" && (
            <>
              <div className="pad">
                <p>Choose 2 to 4 events to compare side by side.</p>
                <input
                  aria-label="Search comparison"
                  placeholder="Find an event to compare"
                  type="search"
                  value={pickerQuery}
                  onChange={(ev) => setPickerQuery(ev.target.value)}
                />
                {events
                  .filter((e) =>
                    (e.name + " " + location(e))
                      .toLowerCase()
                      .includes(pickerQuery.toLowerCase()),
                  )
                  .map((e) => (
                    <label className="option" key={e.id}>
                      <Logo e={e} />
                      <b>{e.name}</b>
                      <span>
                        {location(e)} · {e.mode}
                      </span>
                      <input
                        type="checkbox"
                        disabled={
                          selection.length >= 4 && !selection.includes(e.id)
                        }
                        checked={selection.includes(e.id)}
                        onChange={(ev) =>
                          setSelection(
                            ev.target.checked
                              ? [...selection, e.id]
                              : selection.filter((x) => x !== e.id),
                          )
                        }
                      />
                    </label>
                  ))}
              </div>
              <div className="actions">
                <button onClick={() => setSelection([])}>Clear</button>
                <button
                  className="primary"
                  disabled={selection.length < 2}
                  onClick={() => show("compare")}
                >
                  Compare ({selection.length})
                </button>
              </div>
            </>
          )}
          {mode === "compare" && (
            <>
              <Comparison events={selected} now={now} />
              <div className="actions">
                <button onClick={() => show("pick")}>Change selection</button>
                <button className="primary" onClick={close}>
                  Done
                </button>
              </div>
            </>
          )}
          {mode === "choose" && (
            <div className="pad">
              <input
                aria-label="Find a hackathon"
                type="search"
                placeholder="Search by name or location"
                value={pickerQuery}
                onChange={(ev) => setPickerQuery(ev.target.value)}
              />
              {events
                .filter((e) =>
                  (e.name + " " + location(e))
                    .toLowerCase()
                    .includes(pickerQuery.toLowerCase()),
                )
                .filter((e) => !projects.some((p) => p.eventId === e.id))
                .map((e) => (
                  <button
                    className="option"
                    key={e.id}
                    onClick={() => goProject(e.id)}
                  >
                    <Logo e={e} />
                    <b>{e.name}</b>
                    <span>
                      {location(e)} · {e.mode}
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              {events.length === projects.length && (
                <p>All tracked events already have a project.</p>
              )}
              {isAdmin && (
                <button onClick={() => show("add", "")}>
                  <Plus />
                  Add event
                </button>
              )}
            </div>
          )}
          {mode === "details" && current && (
            <>
              <div className="plannerHint">
                <Users />
                <span>
                  {project
                    ? "This event already has a project. Open it to manage your roster."
                    : "Use Plan registration to choose members before applying on the organizer’s site."}
                </span>
              </div>
              <Details e={current} now={now} />
              <PersonalMetaBox
                ownerId={owner.current}
                event={current}
                categories={Array.from(
                  new Set(records.map((x) => x.category).filter(Boolean)),
                ).sort()}
                onUpdated={(updated) => {
                  if (typeof updated.revision === "number") {
                    rev.current = Math.max(rev.current, updated.revision);
                  }
                  setBoard((prev) => ({
                    ...prev,
                    events: prev.events.map((x) =>
                      x.id === current.id
                        ? {
                            ...x,
                            category: updated.category ?? x.category,
                            notes: updated.notes ?? x.notes,
                          }
                        : x,
                    ),
                  }));
                  setToast("Personal details saved");
                }}
              />
              <div className="actions">
                {isAdmin && (
                  <>
                    <button
                      title="Delete event"
                      aria-label="Delete event"
                      className="danger left"
                      onClick={() => show("remove")}
                    >
                      <Trash2 />
                    </button>
                    <button onClick={() => show("edit")}>
                      <Pencil />
                      Edit
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (!current) return;
                    const res = await fetch("/api/hub", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "interest",
                        eventId: current.id,
                        eventName: current.name,
                      }),
                    });
                    if (res.ok) {
                      setToast("Interest sent to Team Lead");
                    } else {
                      setError("Could not send participation request.");
                    }
                  }}
                >
                  <Heart />
                  Interested
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChatChannel(eventChannelId(id));
                    nav(3);
                  }}
                >
                  <MessageSquare />
                  Event chat
                </button>
                <button className="primary" onClick={() => goProject(id)}>
                  <FolderKanban />
                  {project ? "Open project" : "Plan registration"}
                </button>
              </div>
            </>
          )}
          {(mode === "edit" || mode === "add") && (
            <EventEditor
              ownerId={owner.current}
              original={current}
              events={records}
              busy={busy}
              cancel={close}
              save={(e, done) =>
                save(
                  {
                    ...board,
                    events: current
                      ? records.map((x) => (x.id === id ? e : x))
                      : [e, ...records],
                    muted: [
                      ...board.muted.filter((v) => v !== canonical(e.link)),
                      ...(current &&
                      canonical(current.link) !== canonical(e.link)
                        ? [canonical(current.link)]
                        : []),
                    ],
                  },
                  current ? "Changes saved" : "Event added",
                  () => {
                    done?.();
                    if (!current) {
                      nav(0);
                      setSort("Recently added");
                    }
                  },
                )
              }
            >
              {alert}
            </EventEditor>
          )}
          {mode === "members" && (
            <TeamForm
              original={members}
              busy={busy}
              save={(members) => save({ ...board, members }, "Team updated")}
            >
              {alert}
            </TeamForm>
          )}
          {mode === "remove" && current && (
            <>
              <div className="pad">
                {project
                  ? "This event has a project. Delete the project in Workspace first to protect your submission."
                  : "Remove " +
                    current.name +
                    " from the tracker? This cannot be undone."}
                {alert}
              </div>
              <div className="actions">
                <button onClick={close}>Cancel</button>
                {project ? (
                  <button onClick={() => goProject(id)}>View project</button>
                ) : (
                  <button
                    disabled={busy}
                    className="red"
                    onClick={() =>
                      save(
                        {
                          ...board,
                          muted: [...board.muted, canonical(current.link)],
                          events: records.filter((e) => e.id !== id),
                        },
                        "Event removed",
                      )
                    }
                  >
                    Delete event
                  </button>
                )}
              </div>
            </>
          )}
          {mode === "removeProject" && (
            <>
              <div className="pad">
                Delete the {current?.name} project, its roster, notes and
                deliverables? The event stays in the tracker.{alert}
              </div>
              <div className="actions">
                <button onClick={close}>Cancel</button>
                <button
                  disabled={busy}
                  className="red"
                  onClick={() =>
                    save(
                      {
                        ...board,
                        projects: projects.filter((p) => p.eventId !== id),
                      },
                      "Project removed",
                      () => nav(2),
                    )
                  }
                >
                  Delete project
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
      {notifPopup && mode !== "notifications" && (
        <div className="notifPopup" role="status" aria-live="polite">
          <button
            type="button"
            className="notifPopupBody"
            onClick={() => {
              setNotifPopup(null);
              show("notifications", "");
            }}
          >
            <span className="notifIconWrap" aria-hidden="true">
              <Bell />
            </span>
            <span className="notifTextWrap">
              <strong>{notifPopup.title}</strong>
              <small>{notifPopup.body}</small>
              <em className="notifHint">Tap to view inbox</em>
            </span>
          </button>
          <button
            type="button"
            className="notifCloseBtn"
            aria-label="Dismiss notification"
            onClick={() => setNotifPopup(null)}
          >
            <X />
          </button>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check />
          {toast}
        </div>
      )}
    </>
  );
}
function DraftBanner({
  draft,
}: {
  draft: ReturnType<typeof useServerDraft<Record<string, unknown>>>;
}) {
  const label = statusLabel(draft.saveState, draft.lastSavedAt);
  if (!draft.available && !label && !draft.errorMsg) return null;
  return (
    <div className="full" style={{ display: "grid", gap: 6, marginBottom: 8 }}>
      {draft.available && (
        <div
          className="plannerHint"
          role="status"
          style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}
        >
          <span>
            Unfinished draft found (
            {new Date(draft.available.updatedAt).toLocaleString("en-IN", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
              timeZone: "Asia/Kolkata",
            })}
            ).
          </span>
          <span className="row" style={{ gap: 6 }}>
            <button type="button" onClick={draft.restore}>
              Restore draft
            </button>
            <button type="button" onClick={() => void draft.discard()}>
              Discard
            </button>
          </span>
        </div>
      )}
      {(label || draft.errorMsg) && (
        <small
          role="status"
          className={
            draft.saveState === "error" ||
            draft.saveState === "conflict" ||
            draft.saveState === "offline"
              ? "warning"
              : "teamMuted"
          }
          style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
        >
          {draft.errorMsg || label}
          {(draft.saveState === "error" ||
            draft.saveState === "conflict" ||
            draft.saveState === "offline") && (
            <button type="button" className="link" onClick={draft.retry}>
              Retry
            </button>
          )}
        </small>
      )}
    </div>
  );
}

function PersonalMetaBox({
  ownerId,
  event,
  categories,
  onUpdated,
}: {
  ownerId: string;
  event: Hack;
  categories: string[];
  onUpdated: (res: {
    revision?: number;
    category?: string;
    notes?: string;
  }) => void;
}) {
  const [cat, setCat] = useState(event.category || "");
  const [note, setNote] = useState(event.notes || "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    setCat(event.category || "");
    setNote(event.notes || "");
  }, [event.id, event.category, event.notes]);
  const dirty =
    cat !== (event.category || "") || note !== (event.notes || "");
  const draft = useServerDraft<{ notes: string; category: string }>({
    ownerId,
    scope: "note",
    key: event.id,
    value: { notes: note, category: cat },
    dirty,
    onRestore: (d) => {
      if (typeof d.notes === "string") setNote(d.notes);
      if (typeof d.category === "string") setCat(d.category);
    },
  });
  async function persist(nextCat: string, nextNote: string) {
    setSaving(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/board", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: ownerId,
          eventId: event.id,
          category: nextCat.trim(),
          notes: nextNote,
        }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const d = (await res.json().catch(() => ({}))) as {
        revision?: number;
        category?: string;
        notes?: string;
        error?: string;
      };
      if (!res.ok) {
        setErr(d.error || "Could not save personal details.");
        return;
      }
      await draft.clear();
      onUpdated({
        revision: d.revision,
        category: nextCat.trim(),
        notes: nextNote,
      });
      setMsg("Saved privately to your account.");
    } catch {
      setErr(
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "Offline — changes not saved to server."
          : "Network error. Please retry.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="pad" style={{ borderTop: "1px solid var(--line)" }}>
      <h3 style={{ marginTop: 0 }}>My category &amp; private notes</h3>
      <DraftBanner
        draft={
          draft as unknown as ReturnType<
            typeof useServerDraft<Record<string, unknown>>
          >
        }
      />
      <div className="formGrid">
        <label className="full">
          My category (private to you)
          <div className="row" style={{ gap: 8 }}>
            <input
              list="my-categories-list"
              maxLength={140}
              placeholder="e.g. Top Priority, Weekend Build"
              value={cat}
              onChange={(ev) => setCat(ev.target.value)}
            />
            {cat && (
              <button
                type="button"
                onClick={() => setCat("")}
                title="Clear category"
              >
                Remove
              </button>
            )}
          </div>
          <datalist id="my-categories-list">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="full">
          Personal notes (private to you)
          <textarea
            rows={3}
            maxLength={20000}
            placeholder="Your own notes, team prep ideas, or reminders…"
            value={note}
            onChange={(ev) => setNote(ev.target.value)}
          />
        </label>
      </div>
      <div className="row" style={{ marginTop: 8, gap: 8 }}>
        <button
          type="button"
          className="primary"
          disabled={saving || !dirty}
          onClick={() => void persist(cat, note)}
        >
          {saving ? "Saving…" : "Save category & notes"}
        </button>
        {msg && <small className="ok">{msg}</small>}
        {err && <small className="warning">{err}</small>}
      </div>
    </div>
  );
}

type FormProps = { busy: boolean; children: React.ReactNode };
function EventEditor({
  ownerId,
  original,
  events,
  busy,
  cancel,
  save,
  children,
}: FormProps & {
  ownerId: string;
  original?: Hack;
  events: Hack[];
  save: (e: Hack, done?: () => void) => void;
  cancel: () => void;
}) {
  const [e, set] = useState<Hack>(() => original || { ...blank, id: uid() }),
    [custom, add] = useState(""),
    [err, fail] = useState("");
  const draft = useServerDraft<{ event: Hack; custom: string }>({
    ownerId,
    scope: "event",
    key: original?.id || "new",
    value: { event: e, custom },
    dirty:
      Boolean(custom) ||
      JSON.stringify(e) !== JSON.stringify(original || { ...blank, id: e.id }),
    onRestore: (d) => {
      if (d.event) set({ ...e, ...d.event });
      if (typeof d.custom === "string") add(d.custom);
    },
  });
  function update(p: Partial<Hack>) {
    set({ ...e, ...p });
    fail("");
  }
  function field(
    key: keyof Hack,
    label: string,
    placeholder = "",
    type = "text",
    full = false,
  ) {
    return (
      <label className={full ? "full" : ""}>
        {label}
        <input
          required={key === "name"}
          maxLength={key === "name" ? 140 : 1000}
          type={type}
          placeholder={placeholder}
          value={String(e[key])}
          list={
            key === "city"
              ? "cities"
              : key === "country"
                ? "countries"
                : key === "category"
                  ? "categories"
                  : undefined
          }
          onChange={(ev) => update({ [key]: ev.target.value })}
        />
      </label>
    );
  }
  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const values = {
      ...e,
      name: e.name.trim(),
      country: /^(india|in|bharat)$/i.test(e.country.trim())
        ? "India"
        : e.country.trim(),
      category: e.category.trim(),
      city:
        cities.find((c) => normalize(e.city) === normalize(c)) || e.city.trim(),
      link: e.link.trim(),
      themes: [
        ...new Set([
          ...e.themes,
          ...custom
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        ]),
      ],
    };
    const dup = duplicate(events, values);
    if (dup)
      return fail(
        "Already tracked as " + dup.name + ". Edit that event instead.",
      );
    if (values.link && !/^https?:\/\//i.test(values.link))
      return fail("Use a registration link starting with https:// or http://");
    const msg = invalid(values);
    if (msg) return fail(msg);
    if (!confirmed(values))
      return fail(
        "Confirm the official listing and include a theme, format, start date, registration status and link. Add a city or venue for in-person events.",
      );
    const personal =
      !original ||
      !confirmed(original) ||
      Object.keys(values).some(
        (k) =>
          !["notes", "saved", "category"].includes(k) &&
          JSON.stringify(original[k as keyof Hack]) !==
            JSON.stringify(values[k as keyof Hack]),
      );
    save(
      {
        ...values,
        reviewed: nowIST(),
        ...(personal
          ? {
              personal: true,
              checked: nowIST().slice(0, 10),
              openingTime: undefined,
            }
          : {}),
      },
      () => {
        void draft.clear();
      },
    );
  }
  return (
    <form onSubmit={submit}>
      <div className="pad formGrid">
        <DraftBanner
          draft={
            draft as unknown as ReturnType<
              typeof useServerDraft<Record<string, unknown>>
            >
          }
        />
        <div className="full hint">
          Only add details you can confirm. Leave optional fields blank when the
          organizer hasn’t published them.
          {original?.checked && !original.personal
            ? " Source updates can replace event facts. Your category and notes stay private."
            : ""}
        </div>
        {field("name", "Event name *", "Hackathon name", "text", true)}
        <div className="full">
          <b>Themes</b>
          <div className="themeOptions">
            {[...new Set([...themes, ...(original?.themes || [])])].map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={e.themes.includes(t)}
                onClick={() =>
                  update({
                    themes: e.themes.includes(t)
                      ? e.themes.filter((x) => x !== t)
                      : [...e.themes, t],
                  })
                }
              >
                {t}
              </button>
            ))}
          </div>
          <input
            aria-label="Other themes"
            placeholder="Other themes, separated by commas"
            value={custom}
            onChange={(ev) => add(ev.target.value)}
          />
        </div>
        <label>
          Format
          <select
            value={e.mode}
            onChange={(ev) => update({ mode: ev.target.value as Hack["mode"] })}
          >
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        {field("country", "Country or scope", "India, Global or a country")}
        <datalist id="countries">
          {[
            ...new Set(["India", "Global", ...events.flatMap(hostCountries)]),
          ].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <small className="full">
          Use Global for worldwide online events. Choose Hybrid for a mix of
          online and in-person rounds.
        </small>
        {field("city", "City", "Select or type a city")}
        <datalist id="cities">
          {cities.map((c) => (
            <option value={c} key={c} />
          ))}
        </datalist>
        {field("venue", "Venue", "College or auditorium")}
        <details className="full">
          <summary>Additional countries for multi-country events</summary>
          {field(
            "otherCountries",
            "Other host countries",
            "Separate countries with commas",
            "text",
            true,
          )}
        </details>
        {field(
          "category",
          "My category",
          "Type a label, e.g. Top priority",
          "text",
          true,
        )}
        <datalist id="categories">
          {[...new Set(events.map((e) => e.category).filter(Boolean))].map(
            (c) => (
              <option key={c} value={c} />
            ),
          )}
        </datalist>
        {field("start", "Event start", "", "date")}
        {field("end", "Event end", "", "date")}
        {field(
          "eligibility",
          "Eligibility",
          "Who can participate?",
          "text",
          true,
        )}
        {field("team", "Team size", "2–4")}
        {field("fees", "Fees", "Free or ₹ per person")}
        {field("prizes", "Prizes", "Prize pool or rewards", "text", true)}
        <h3 className="full">Registration</h3>
        <label>
          Status
          <select
            value={e.registration}
            onChange={(ev) =>
              update({ registration: ev.target.value as Hack["registration"] })
            }
          >
            {["Unknown", "Open", "Upcoming", "Closed"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        {field("opens", "Opens on", "", "date")}
        {field("deadline", "Registration deadline", "", "date")}
        {field("time", "Cutoff time (IST)", "", "time")}
        {field("submission", "Submission deadline", "", "date")}
        {field("submissionTime", "Submission time (IST)", "", "time")}
        <small className="full">
          Opening and deadline dates update the status automatically. Closed
          stays closed. Leave unknown details blank.
        </small>
        {field("link", "Official registration link", "https://…", "url", true)}
        <label className="full">
          Notes
          <textarea
            rows={3}
            maxLength={20000}
            value={e.notes}
            onChange={(ev) => update({ notes: ev.target.value })}
            placeholder="Source, requirements or details to confirm"
          />
        </label>
        <label className="check full">
          <input
            type="checkbox"
            required
            checked={e.verified}
            onChange={(ev) => update({ verified: ev.target.checked })}
          />
          I checked these details on the official registration page
        </label>
      </div>
      <div className="actions">
        {err && (
          <div role="alert" className="alert">
            {err}
          </div>
        )}
        {children}
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {original ? "Save changes" : "Add event"}
        </button>
      </div>
    </form>
  );
}
function Roster({
  members,
  change,
  pool,
  team = "",
  profile,
}: {
  members: Member[];
  change: (m: Member[]) => void;
  pool?: Member[];
  team?: string;
  profile?: Board["profile"];
}) {
  const [filter, search] = useState("");
  const range = limits(team);
  return (
    <div>
      {pool ? (
        <Directory
          members={members}
          change={change}
          team={team}
          pool={pool}
          profile={profile}
        />
      ) : (
        <div className="search">
          <Search />
          <input
            type="search"
            aria-label="Search directory"
            placeholder={"Search " + members.length + " team members"}
            value={filter}
            onChange={(ev) => search(ev.target.value)}
          />
        </div>
      )}
      {pool && members.length > 0 && <h3>Participant details</h3>}
      {members.map((m) => (
        <div
          className="member"
          key={m.id}
          hidden={
            !!filter &&
            !!m.name &&
            !m.name.toLowerCase().includes(filter.toLowerCase())
          }
        >
          <div className="formGrid">
            {(["name", "role", "email", "college"] as const).map((k) => (
              <label key={k}>
                {k === "name" ? "Name *" : k[0].toUpperCase() + k.slice(1)}
                <input
                  required={k === "name"}
                  maxLength={k === "name" ? 140 : 1000}
                  type={k === "email" ? "email" : "text"}
                  value={m[k]}
                  onChange={(ev) =>
                    change(
                      members.map((x) =>
                        x.id === m.id ? { ...m, [k]: ev.target.value } : x,
                      ),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            className="icon danger"
            aria-label={"Remove " + m.name}
            onClick={() => change(members.filter((x) => x.id !== m.id))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <div className="row roster">
        <button
          type="button"
          disabled={!!pool && !!range && members.length >= range[1]}
          onClick={() => {
            search("");
            change([
              ...members,
              { id: uid(), name: "", email: "", college: "", role: "Member" },
            ]);
          }}
        >
          <UserRoundPlus />
          {pool ? "Add guest" : "Add member"}
        </button>
      </div>
    </div>
  );
}
function TeamForm({
  original,
  save,
  busy,
  children,
}: FormProps & { original: Member[]; save: (m: Member[]) => void }) {
  const [m, set] = useState(original);
  const [filter, search] = useState("");
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState("");
  const [draft, setDraft] = useState<Member>({
    id: "",
    name: "",
    role: "Member",
    email: "",
    college: "",
  });
  const [formErr, setFormErr] = useState("");
  const q = filter.trim().toLowerCase();
  const visible = m.filter((x) =>
    [x.name, x.role, x.email, x.college].join(" ").toLowerCase().includes(q),
  );
  function addMember() {
    const clean = {
      id: uid(),
      name: draft.name.trim(),
      role: draft.role.trim() || "Member",
      email: draft.email.trim(),
      college: draft.college.trim(),
    };
    if (!clean.name) {
      setFormErr("Enter the member's name.");
      return;
    }
    set([...m, clean]);
    setDraft({ id: "", name: "", role: "Member", email: "", college: "" });
    setFormErr("");
    setAdding(false);
    search("");
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (m.some((x) => !x.name.trim())) {
          setFormErr("Every team member needs a name.");
          return;
        }
        save(m);
      }}
    >
      <div className="pad teamPanel">
        <p className="teamSub">
          View, search, and manage everyone in your directory. Each project
          keeps an independent copy of its selected members.
        </p>
        <div className="teamToolbar">
          <div className="search">
            <Search />
            <input
              type="search"
              aria-label="Search directory"
              placeholder={
                "Search " +
                m.length +
                (m.length === 1 ? " team member" : " team members")
              }
              value={filter}
              onChange={(ev) => search(ev.target.value)}
            />
          </div>
          <span className="teamCount">
            {m.length} {m.length === 1 ? "member" : "members"}
          </span>
          <button
            type="button"
            className="primary"
            onClick={() => {
              setAdding((v) => !v);
              setEditId("");
              setFormErr("");
            }}
          >
            <UserRoundPlus />
            {adding ? "Close form" : "Add member"}
          </button>
        </div>

        {adding && (
          <div className="teamAddBox">
            <div className="formGrid">
              <label>
                Name *
                <input
                  type="text"
                  maxLength={140}
                  placeholder="Full name"
                  value={draft.name}
                  onChange={(ev) =>
                    setDraft({ ...draft, name: ev.target.value })
                  }
                />
              </label>
              <label>
                Role
                <input
                  type="text"
                  maxLength={1000}
                  placeholder="e.g. Developer, Designer"
                  value={draft.role}
                  onChange={(ev) =>
                    setDraft({ ...draft, role: ev.target.value })
                  }
                />
              </label>
              <label>
                Email
                <input
                  type="email"
                  maxLength={1000}
                  placeholder="name@example.com"
                  value={draft.email}
                  onChange={(ev) =>
                    setDraft({ ...draft, email: ev.target.value })
                  }
                />
              </label>
              <label>
                College / Organization
                <input
                  type="text"
                  maxLength={1000}
                  placeholder="College or company"
                  value={draft.college}
                  onChange={(ev) =>
                    setDraft({ ...draft, college: ev.target.value })
                  }
                />
              </label>
            </div>
            {formErr && <small className="warning">{formErr}</small>}
            <div className="row" style={{ marginTop: 10 }}>
              <button type="button" className="primary" onClick={addMember}>
                <Check />
                Add to team
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setFormErr("");
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="teamTableWrap">
          <table className="teamTable">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Availability</th>
                <th>Email</th>
                <th>College</th>
                <th className="teamActCol">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((x) => {
                const isEditing = editId === x.id;
                const patch = (k: keyof Member, v: string) =>
                  set(m.map((item) => (item.id === x.id ? { ...item, [k]: v } : item)));
                const initials = x.name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase();
                return (
                  <tr key={x.id}>
                    <td>
                      {isEditing ? (
                        <input
                          required
                          maxLength={140}
                          aria-label="Member name"
                          value={x.name}
                          onChange={(ev) => patch("name", ev.target.value)}
                        />
                      ) : (
                        <div className="teamNameCell">
                          <span className="teamAvatar">{initials || "?"}</span>
                          <strong>{x.name}</strong>
                        </div>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          maxLength={1000}
                          aria-label="Member role"
                          value={x.role}
                          onChange={(ev) => patch("role", ev.target.value)}
                        />
                      ) : (
                        <span className="tag t0">{x.role || "Member"}</span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <select
                          aria-label="Member availability"
                          value={x.availability || "Available"}
                          onChange={(ev) =>
                            patch("availability", ev.target.value)
                          }
                        >
                          {availabilities.map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="teamMuted">
                          {x.availability || "Available"}
                        </span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          type="email"
                          maxLength={1000}
                          aria-label="Member email"
                          value={x.email}
                          onChange={(ev) => patch("email", ev.target.value)}
                        />
                      ) : (
                        <span className="teamMuted">{x.email || "—"}</span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          maxLength={1000}
                          aria-label="Member college"
                          value={x.college}
                          onChange={(ev) => patch("college", ev.target.value)}
                        />
                      ) : (
                        <span>{x.college || "—"}</span>
                      )}
                    </td>
                    <td className="teamActCol">
                      <div className="teamRowBtns">
                        {isEditing ? (
                          <button
                            type="button"
                            className="icon"
                            aria-label={"Done editing " + x.name}
                            onClick={() => setEditId("")}
                          >
                            <Check />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="icon"
                            aria-label={"Edit " + x.name}
                            onClick={() => {
                              setEditId(x.id);
                              setAdding(false);
                            }}
                          >
                            <Pencil />
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon danger"
                          aria-label={"Remove " + x.name}
                          onClick={() => {
                            set(m.filter((item) => item.id !== x.id));
                            if (isEditing) setEditId("");
                          }}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!visible.length && (
                <tr>
                  <td colSpan={6} className="teamEmpty">
                    {m.length
                      ? "No team members match your search."
                      : "No team members yet. Click “Add member” to get started."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="actions">
        {children}
        <button className="primary" disabled={busy}>
          Save team
        </button>
      </div>
    </form>
  );
}
function ProjectEditor({
  ownerId,
  project,
  e,
  board,
  save,
  back,
  busy,
  remove,
  children,
}: FormProps & {
  ownerId: string;
  project?: Project;
  e: Hack;
  board: Board;
  save: (p: Project, done?: () => void) => void;
  back: () => void;
  remove: () => void;
}) {
  const initialProject: Project =
    project || {
      eventId: e.id,
      title: "",
      status: "Planning",
      due: e.submission,
      idea: "",
      notes: "",
      members: [],
      tasks: [],
    };
  const [p, set] = useState<Project>(() => initialProject);
  function upd(v: Partial<Project>) {
    set({ ...p, ...v });
  }
  const [err, fail] = useState("");
  const projectDirty = JSON.stringify(p) !== JSON.stringify(initialProject);
  const projectDraft = useServerDraft<{ project: Project }>({
    ownerId,
    scope: "project",
    key: e.id,
    value: { project: p },
    dirty: projectDirty,
    onRestore: (d) => {
      if (d.project) set(d.project);
    },
  });
  const tasksDirty =
    JSON.stringify(p.tasks) !== JSON.stringify(initialProject.tasks);
  const taskDraft = useServerDraft<{ tasks: Project["tasks"] }>({
    ownerId,
    scope: "task",
    key: e.id,
    value: { tasks: p.tasks },
    dirty: tasksDirty,
    onRestore: (d) => {
      if (Array.isArray(d.tasks)) set((prev) => ({ ...prev, tasks: d.tasks }));
    },
  });
  return (
    <form
      className="editor"
      onSubmit={(ev) => {
        ev.preventDefault();
        if (p.tasks.some((t) => !t.name.trim()))
          return fail("Name each deliverable or remove unused rows.");
        if (p.members.some((m) => !m.name.trim()))
          return fail("Name each member or remove unused rows.");
        save(p, () => {
          void projectDraft.clear();
          void taskDraft.clear();
        });
      }}
    >
      <DraftBanner
        draft={
          projectDraft as unknown as ReturnType<
            typeof useServerDraft<Record<string, unknown>>
          >
        }
      />
      <div className="workspaceHead">
        <div>
          <div className="eyebrow">
            {board.profile.team || "Workspace"} /{" "}
            {project ? "Project" : "New project"}
          </div>
          <h1>{e.name}</h1>
          <p>
            {location(e)} · {e.mode} · Registration deadline{" "}
            {deadline(e) || "missing"}
          </p>
        </div>
        {e.link && (
          <a href={e.link} target="_blank" rel="noreferrer">
            {e.verified
              ? "Official registration"
              : "Unverified registration link"}
          </a>
        )}
      </div>
      <div className="readinessBox">
        <div className="readinessHead">
          <strong>Submission readiness</strong>
          <span>
            {Math.round(
              (([
                p.title.trim(),
                p.idea.trim(),
                p.members.length > 0 ? "1" : "",
                p.due,
                p.tasks.some((t) => t.done) ? "1" : "",
                ["Ready to submit", "Submitted", "Shortlisted", "Completed"].includes(p.status)
                  ? "1"
                  : "",
              ].filter(Boolean).length /
                6) *
                100),
            )}
            % complete
          </span>
        </div>
        <progress
          max={6}
          value={
            [
              p.title.trim(),
              p.idea.trim(),
              p.members.length > 0 ? "1" : "",
              p.due,
              p.tasks.some((t) => t.done) ? "1" : "",
              ["Ready to submit", "Submitted", "Shortlisted", "Completed"].includes(p.status)
                ? "1"
                : "",
            ].filter(Boolean).length
          }
        />
      </div>
      <div className="split">
        <div>
          <section className="panel">
            <h2>
              <BookOpen />
              Submission details
            </h2>
            <div className="formGrid">
              <label className="full">
                Project title
                <input
                  placeholder="Your project name"
                  maxLength={1000}
                  value={p.title}
                  onChange={(ev) => upd({ title: ev.target.value })}
                />
              </label>
              <label>
                Status
                <select
                  value={p.status}
                  onChange={(ev) => upd({ status: ev.target.value })}
                >
                  {stages.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Submission deadline
                <input
                  type="date"
                  value={p.due}
                  onChange={(ev) => upd({ due: ev.target.value })}
                />
              </label>
              <label className="full">
                Idea summary
                <textarea
                  value={p.idea}
                  maxLength={20000}
                  rows={5}
                  onChange={(ev) => upd({ idea: ev.target.value })}
                  placeholder="Problem, approach and impact"
                />
              </label>
              <label className="full">
                Notes
                <textarea
                  value={p.notes}
                  maxLength={20000}
                  rows={4}
                  placeholder="Meeting notes, links and next steps"
                  onChange={(ev) => upd({ notes: ev.target.value })}
                />
              </label>
            </div>
          </section>
          <section className="panel">
            <h2>
              <SquareCheckBig />
              Deliverables{" "}
              <span className="count">
                {p.tasks.filter((t) => t.done).length}/{p.tasks.length}
              </span>
            </h2>
            <DraftBanner
              draft={
                taskDraft as unknown as ReturnType<
                  typeof useServerDraft<Record<string, unknown>>
                >
              }
            />
            {p.tasks.map((t) => {
              function patch(v: Partial<typeof t>) {
                upd({
                  tasks: p.tasks.map((x) =>
                    x.id === t.id ? { ...t, ...v } : x,
                  ),
                });
              }
              return (
                <div className="task" key={t.id}>
                  <div className="row">
                    <input
                      type="checkbox"
                      aria-label={"Complete " + t.name}
                      checked={t.done}
                      onChange={(ev) => patch({ done: ev.target.checked })}
                    />
                    <input
                      maxLength={140}
                      className={t.done ? "done" : ""}
                      aria-label="Deliverable name"
                      placeholder="Deliverable name"
                      required
                      value={t.name}
                      onChange={(ev) => patch({ name: ev.target.value })}
                    />
                    <button
                      type="button"
                      className="icon danger"
                      aria-label="Remove deliverable"
                      onClick={() =>
                        upd({ tasks: p.tasks.filter((x) => x.id !== t.id) })
                      }
                    >
                      <X />
                    </button>
                  </div>
                  <div className="row">
                    <select
                      aria-label="Assign to"
                      value={t.owner}
                      onChange={(ev) => patch({ owner: ev.target.value })}
                    >
                      <option value="">Unassigned</option>
                      {p.members.map((m) => (
                        <option value={m.id} key={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Deliverable deadline"
                      type="date"
                      value={t.due}
                      onChange={(ev) => patch({ due: ev.target.value })}
                    />
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() =>
                upd({
                  tasks: [
                    ...p.tasks,
                    { id: uid(), name: "", done: false, due: p.due, owner: "" },
                  ],
                })
              }
            >
              <Plus />
              Add deliverable
            </button>
          </section>
        </div>
        <section className="panel">
          <h2>
            <Users />
            Project members <span className="count">{p.members.length}</span>
          </h2>
          <small>
            {e.team ? "Team size · " + e.team : "Team size missing"}. Changes
            here only affect this project.
          </small>
          <Roster
            members={p.members}
            team={e.team}
            profile={board.profile}
            pool={
              board.profile.name &&
              !board.members.some(
                (m) => normalize(m.name) === normalize(board.profile.name),
              )
                ? [
                    {
                      id: "my-profile",
                      name: board.profile.name,
                      email: board.profile.email,
                      college: board.profile.college,
                      role: board.profile.role,
                    },
                    ...board.members,
                  ]
                : board.members
            }
            change={(members) =>
              upd({
                members,
                tasks: p.tasks.map((t) =>
                  members.some((m) => m.id === t.owner)
                    ? t
                    : { ...t, owner: "" },
                ),
              })
            }
          />
        </section>
      </div>
      <div className="actions">
        {children}
        {err && <div className="alert">{err}</div>}
        {project && (
          <button
            type="button"
            className="danger left"
            aria-label="Delete project"
            onClick={remove}
          >
            <Trash2 />
          </button>
        )}
        <button type="button" onClick={back}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          Save project
        </button>
      </div>
    </form>
  );
}
function NotificationsModal({
  events,
  isAdmin,
  onUnreadChange,
}: {
  events: Hack[];
  isAdmin: boolean;
  onUnreadChange: (count: number) => void;
}) {
  type Notice = {
    id: string;
    scope: "all" | "event";
    eventId: string;
    eventName: string;
    title: string;
    body: string;
    authorName: string;
    readBy: string[];
    createdAt: string;
  };
  const [items, setItems] = useState<Notice[]>([]);
  const [userId, setUserId] = useState("");
  const [leading, setLeading] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [target, setTarget] = useState(isAdmin ? "all" : "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  function apply(d: {
    notifications?: Notice[];
    unreadNotifications?: number;
    currentUserId?: string;
    leadingEvents?: string[];
  }) {
    setItems(d.notifications || []);
    if (d.currentUserId) setUserId(d.currentUserId);
    if (d.leadingEvents) {
      setLeading(d.leadingEvents);
      if (!isAdmin && !target && d.leadingEvents[0]) {
        setTarget(d.leadingEvents[0]);
      }
    }
    if (typeof d.unreadNotifications === "number") {
      onUnreadChange(d.unreadNotifications);
    }
  }

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/hub", { cache: "no-store" });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Could not load notifications.");
      apply(d as Parameters<typeof apply>[0]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }

  async function post(payload: Record<string, unknown>, onOk?: () => void) {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(d.error || "Action failed.");
      apply(d as Parameters<typeof apply>[0]);
      onOk?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const canSend = isAdmin || leading.length > 0;
  const sendableEvents = isAdmin
    ? events
    : events.filter((e) => leading.includes(e.id));
  const unreadCount = items.filter((n) => !n.readBy.includes(userId)).length;

  return (
    <div className="pad teamPanel">
      {canSend && (
        <form
          className="hubForm"
          style={{ margin: 0 }}
          onSubmit={(ev) => {
            ev.preventDefault();
            const isAll = target === "all";
            const evObj = events.find((e) => e.id === target);
            void post(
              {
                action: "sendNotification",
                scope: isAll ? "all" : "event",
                eventId: isAll ? "" : target,
                eventName: isAll ? "" : evObj?.name || target,
                title,
                body,
              },
              () => {
                setTitle("");
                setBody("");
              },
            );
          }}
        >
          <strong>Send notification</strong>
          <select
            aria-label="Notification audience"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {isAdmin && <option value="all">All members (General)</option>}
            {sendableEvents.map((e) => (
              <option key={e.id} value={e.id}>
                Hackathon: {e.name}
              </option>
            ))}
          </select>
          <input
            required
            maxLength={140}
            placeholder="Notification title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            required
            rows={2}
            maxLength={2000}
            placeholder={
              target === "all"
                ? "Message everyone on the team…"
                : "Message only this hackathon's approved team…"
            }
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <button className="primary" disabled={busy || !target}>
            <Bell />
            {busy ? "Sending…" : "Send notification"}
          </button>
        </form>
      )}

      {err && <div className="authAlert">{err}</div>}

      <div className="hubRowHead" style={{ justifyContent: "space-between" }}>
        <strong>
          Inbox {unreadCount > 0 ? `(${unreadCount} unread)` : ""}
        </strong>
        {unreadCount > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void post({ action: "markNotificationRead", id: "all" })
            }
          >
            <Check /> Mark all read
          </button>
        )}
      </div>

      {loading ? (
        <p className="teamMuted">Loading notifications…</p>
      ) : !items.length ? (
        <p className="teamMuted">No notifications yet.</p>
      ) : (
        <ul className="hubList" style={{ marginTop: 0 }}>
          {items.map((n) => {
            const unread = !n.readBy.includes(userId);
            return (
              <li
                key={n.id}
                className={"hubCol " + (unread ? "notifUnread" : "")}
              >
                <div className="hubRowHead">
                  <strong>{n.title}</strong>
                  <span className="tag t0">
                    {n.scope === "all" ? "General" : n.eventName}
                  </span>
                  <span className="hubRight">
                    {new Date(n.createdAt).toLocaleString("en-IN", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: true,
                      timeZone: "Asia/Kolkata",
                    })}
                  </span>
                  {unread && (
                    <button
                      type="button"
                      className="icon"
                      title="Mark read"
                      onClick={() =>
                        void post({ action: "markNotificationRead", id: n.id })
                      }
                    >
                      <Check />
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      className="icon danger"
                      title="Delete notification"
                      onClick={() =>
                        void post({ action: "deleteNotification", id: n.id })
                      }
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
                <p style={{ margin: 0 }}>{n.body}</p>
                <small className="teamMuted">From {n.authorName}</small>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
function ProfileForm({
  ownerId,
  original,
  busy,
  save,
  children,
}: FormProps & {
  ownerId: string;
  original: Board["profile"];
  save: (p: Board["profile"], done?: () => void) => void;
}) {
  const [profile, set] = useState(original);
  const draft = useServerDraft<{ profile: Board["profile"] }>({
    ownerId,
    scope: "profile",
    key: "me",
    value: { profile },
    dirty: JSON.stringify(profile) !== JSON.stringify(original),
    onRestore: (d) => {
      if (d.profile) set({ ...profile, ...d.profile });
    },
  });
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  async function updatePassword() {
    setPwMsg("");
    setPwErr("");
    if (!curPw || !newPw) {
      setPwErr("Enter both current and new passwords.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not update password.");
      setCurPw("");
      setNewPw("");
      setPwMsg("Password updated. Other devices were signed out.");
    } catch (e) {
      setPwErr(e instanceof Error ? e.message : "Could not update password.");
    } finally {
      setPwBusy(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(profile, () => {
          void draft.clear();
        });
      }}
    >
      <div className="pad formGrid">
        <DraftBanner
          draft={
            draft as unknown as ReturnType<
              typeof useServerDraft<Record<string, unknown>>
            >
          }
        />
        <div className="full identityPreview">
          <span className="avatar">
            {profile.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((x) => x[0])
              .join("")
              .toUpperCase() || <UserRound />}
          </span>
          <div>
            <strong>{profile.name || "My profile"}</strong>
            <small>{profile.team || "No team name set"}</small>
          </div>
        </div>
        <h3 className="full">Personal details</h3>
        {(
          [
            ["name", "Full name", "text"],
            ["email", "Email", "email"],
            ["phone", "Phone number", "tel"],
            ["location", "City / Location", "text"],
            ["role", "Primary role", "text"],
            ["team", "Default team name", "text"],
            ["college", "College or organization", "text"],
            ["education", "Degree & graduation year", "text"],
          ] as const
        ).map(([key, label, type]) => (
          <label
            className={key === "college" || key === "education" ? "full" : ""}
            key={key}
          >
            {label}
            <input
              maxLength={key === "college" || key === "education" ? 1000 : 140}
              type={type}
              value={profile[key]}
              onChange={(ev) => set({ ...profile, [key]: ev.target.value })}
              onBlur={() => set({ ...profile, [key]: profile[key].trim() })}
            />
          </label>
        ))}
        <h3 className="full">Resume &amp; links</h3>
        <label className="full">
          Short bio / summary
          <textarea
            maxLength={4000}
            rows={3}
            placeholder="Brief intro about what you build and your hackathon strengths"
            value={profile.bio}
            onChange={(ev) => set({ ...profile, bio: ev.target.value })}
          />
        </label>
        <label className="full">
          Skills
          <input
            maxLength={1000}
            type="text"
            placeholder="e.g. React, Python, AI/ML, IoT, Figma"
            value={profile.skills}
            onChange={(ev) => set({ ...profile, skills: ev.target.value })}
          />
        </label>
        <label className="full">
          Experience / achievements
          <textarea
            maxLength={4000}
            rows={3}
            placeholder="Past hackathons, internships, awards, or key projects"
            value={profile.experience}
            onChange={(ev) => set({ ...profile, experience: ev.target.value })}
          />
        </label>
        {(
          [
            ["github", "GitHub URL", "https://github.com/username"],
            ["linkedin", "LinkedIn URL", "https://linkedin.com/in/username"],
            ["portfolio", "Portfolio URL", "https://yoursite.dev"],
            ["resumeUrl", "Resume link (Drive / PDF)", "https://..."],
          ] as const
        ).map(([key, label, placeholder]) => (
          <label key={key}>
            {label}
            <input
              maxLength={1000}
              type="url"
              placeholder={placeholder}
              value={profile[key]}
              onChange={(ev) => set({ ...profile, [key]: ev.target.value })}
              onBlur={() => set({ ...profile, [key]: profile[key].trim() })}
            />
          </label>
        ))}
        <label className="full">
          Availability status
          <select
            value={profile.availability || "Available"}
            onChange={(ev) =>
              set({
                ...profile,
                availability: ev.target.value as Board["profile"]["availability"],
              })
            }
          >
            {availabilities.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <details className="full extraFields">
          <summary>Change account password</summary>
          <div className="formGrid" style={{ marginTop: 10 }}>
            <label>
              Current password
              <input
                type="password"
                autoComplete="current-password"
                value={curPw}
                onChange={(ev) => setCurPw(ev.target.value)}
                disabled={pwBusy}
              />
            </label>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Create a strong password"
                value={newPw}
                onChange={(ev) => setNewPw(ev.target.value)}
                disabled={pwBusy}
              />
            </label>
          </div>
          {pwErr && <small className="warning">{pwErr}</small>}
          {pwMsg && <small className="ok">{pwMsg}</small>}
          <div className="row" style={{ marginTop: 8 }}>
            <button
              type="button"
              disabled={pwBusy}
              onClick={() => void updatePassword()}
            >
              {pwBusy ? "Updating…" : "Update password"}
            </button>
          </div>
        </details>
        <small className="full">
          Add your name to include yourself in the participant picker. Each
          project keeps its own roster.
        </small>
      </div>
      <div className="actions">
        {children}
        <button disabled={busy} className="primary">
          Save profile
        </button>
      </div>
    </form>
  );
}
function Restore({
  isAdmin,
  children,
  onRestored,
}: {
  isAdmin: boolean;
  children: React.ReactNode;
  onRestored: (message: string) => void | Promise<void>;
}) {
  type Preview = {
    previewId: string;
    version: number;
    scope: "personal" | "admin";
    revision: number;
    diff: {
      add: { events: number; projects: number };
      update: { events: number; projects: number };
      unchanged?: { events: number; projects: number };
      removed?: { events: number; projects: number };
      skip: { events: number };
      conflicts: string[];
    };
    invalid: string[];
  };
  const [rawBackup, setRawBackup] = useState<unknown>();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [strategy, setStrategy] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const previewSeq = useRef(0);

  async function runPreview(parsed: unknown, nextStrategy: "merge" | "replace") {
    const seq = ++previewSeq.current;
    setPreview(null);
    setConfirmReplace(false);
    setErr("");
    setOk("");
    setLoading(true);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "preview",
          strategy: nextStrategy,
          backup: parsed,
        }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Preview & {
        error?: string;
      };
      if (seq !== previewSeq.current) return;
      if (!res.ok) {
        setErr(data.error || "Could not preview backup.");
        return;
      }
      setRawBackup(parsed);
      setPreview(data);
    } catch {
      if (seq !== previewSeq.current) return;
      setErr("Network error while previewing backup.");
    } finally {
      if (seq === previewSeq.current) setLoading(false);
    }
  }

  async function onFile(ev: React.ChangeEvent<HTMLInputElement>) {
    previewSeq.current++;
    setRawBackup(undefined);
    setPreview(null);
    setErr("");
    setOk("");
    setConfirmReplace(false);
    const file = ev.target.files?.[0];
    if (!file) return;
    if (file.size > 1_400_000) {
      setErr("Choose a HackRadar JSON export under 1.4 MB.");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setErr("Invalid JSON file.");
      return;
    }
    await runPreview(parsed, strategy);
  }

  async function applyRestore(ev: React.FormEvent) {
    ev.preventDefault();
    if (!rawBackup || !preview) return;
    if (strategy === "replace" && !confirmReplace) {
      setErr("Check the confirmation box before replacing existing data.");
      return;
    }
    setLoading(true);
    setErr("");
    setOk("");
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "apply",
          strategy,
          confirm: strategy === "replace" ? confirmReplace : false,
          expectedRevision: preview.revision,
          previewId: preview.previewId,
          backup: rawBackup,
        }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        strategy?: string;
      };
      if (!res.ok) {
        setErr(data.error || "Restore failed.");
        return;
      }
      setOk("Backup restored successfully.");
      await onRestored(
        strategy === "replace"
          ? "Workspace replaced from backup"
          : "Backup merged into workspace",
      );
    } catch {
      setErr("Network error while restoring backup.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={(ev) => void applyRestore(ev)}>
      <div className="pad" style={{ display: "grid", gap: 12 }}>
        <p style={{ margin: 0 }}>
          Choose a HackRadar JSON export (v1 or v2). A preview runs on the
          server before any changes are applied.{" "}
          {isAdmin
            ? "You can restore personal or admin backups."
            : "Personal backups only — admin backups require administrator access."}
        </p>
        <input
          type="file"
          accept=".json,application/json"
          disabled={loading}
          onChange={(ev) => void onFile(ev)}
        />
        {loading && !preview && (
          <small className="teamMuted">Validating and previewing backup…</small>
        )}
        {err && (
          <p role="alert" className="warning" style={{ margin: 0 }}>
            {err}{" "}
            {rawBackup !== undefined && (
              <button
                type="button"
                className="link"
                disabled={loading}
                onClick={() => void runPreview(rawBackup, strategy)}
              >
                Retry preview
              </button>
            )}
          </p>
        )}
        {ok && (
          <p role="status" className="ok" style={{ margin: 0 }}>
            {ok}
          </p>
        )}
        {preview && (
          <div className="teamAddBox" style={{ display: "grid", gap: 8 }}>
            <strong>
              Backup v{preview.version} · Scope: {preview.scope}
            </strong>
            <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
              <span>
                Add: {preview.diff.add.events} events,{" "}
                {preview.diff.add.projects} projects
              </span>
              <span>
                Update: {preview.diff.update.events} events,{" "}
                {preview.diff.update.projects} projects
              </span>
              {preview.diff.unchanged && (
                <span>
                  Unchanged: {preview.diff.unchanged.events} events,{" "}
                  {preview.diff.unchanged.projects} projects
                </span>
              )}
              {preview.diff.removed &&
                (preview.diff.removed.events > 0 ||
                  preview.diff.removed.projects > 0) && (
                  <span>
                    Removed: {preview.diff.removed.events} events,{" "}
                    {preview.diff.removed.projects} projects
                  </span>
                )}
              <span>Invalid: {preview.invalid.length}</span>
            </div>
            {preview.diff.conflicts.length > 0 && (
              <small className="warning">
                Conflicts detected ({preview.diff.conflicts.length}):{" "}
                {preview.diff.conflicts.slice(0, 6).join(", ")}
                {preview.diff.conflicts.length > 6 ? "…" : ""}
              </small>
            )}
            <label>
              Restore strategy
              <select
                value={strategy}
                onChange={(ev) => {
                  const next = ev.target.value as "merge" | "replace";
                  setStrategy(next);
                  setConfirmReplace(false);
                  if (rawBackup !== undefined) {
                    void runPreview(rawBackup, next);
                  }
                }}
              >
                <option value="merge">Merge (default — keep unrelated data)</option>
                <option value="replace">Replace existing workspace scope</option>
              </select>
            </label>
            {strategy === "replace" && (
              <label className="check">
                <input
                  required
                  type="checkbox"
                  checked={confirmReplace}
                  onChange={(ev) => setConfirmReplace(ev.target.checked)}
                />
                I confirm replacing my current workspace with this backup
              </label>
            )}
          </div>
        )}
      </div>
      <div className="actions">
        {children}
        <button
          className="primary"
          disabled={
            loading || !preview || (strategy === "replace" && !confirmReplace)
          }
        >
          {loading
            ? "Restoring…"
            : strategy === "replace"
              ? "Replace workspace"
              : "Merge backup"}
        </button>
      </div>
    </form>
  );
}
