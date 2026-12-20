"use client";
import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  Check,
  ExternalLink,
  Lightbulb,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import type { Hack, Member, Project } from "./data";
import { days } from "./data";
import type { Report } from "./feed";
import type {
  Announcement,
  AuditEntry,
  ExpenseItem,
  HubState,
  IdeaItem,
  ParticipationRequest,
  VaultItem,
} from "./api/hub/route";

type HubPayload = HubState & {
  isAdmin: boolean;
  currentUserId: string;
  leadingEvents: string[];
  requestCounts: Record<string, number>;
};

type SubTab =
  | "overview"
  | "requests"
  | "ideas"
  | "vault"
  | "expenses"
  | "audit";

const vaultCats = [
  "PPT template",
  "Previous project",
  "Reusable code",
  "Abstract",
  "Certificate",
  "Design asset",
  "Registration doc",
] as const;

const expenseCats = [
  "Registration fee",
  "Travel",
  "Accommodation",
  "Food",
  "Other",
  "Prize money",
] as const;

function fmtWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function findConflicts(events: Hack[]) {
  const dated = events.filter((e) => e.start && e.end && e.start <= e.end);
  const pairs: [Hack, Hack][] = [];
  for (let i = 0; i < dated.length; i++) {
    for (let j = i + 1; j < dated.length; j++) {
      const a = dated[i],
        b = dated[j];
      if (a.start <= b.end && b.start <= a.end) {
        pairs.push([a, b]);
      }
    }
  }
  return pairs.slice(0, 6);
}

export function HubView({
  events,
  members,
  projects,
  now,
  report,
  isAdmin,
  onPendingChange,
}: {
  events: Hack[];
  members: Member[];
  projects: Project[];
  now: string;
  report?: Report;
  isAdmin: boolean;
  onPendingChange?: (count: number) => void;
}) {
  const [sub, setSub] = useState<SubTab>("overview");
  const [hub, setHub] = useState<HubPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // Forms
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [ideaEvent, setIdeaEvent] = useState(events[0]?.id || "");
  const [ideaTitle, setIdeaTitle] = useState("");
  const [ideaProblem, setIdeaProblem] = useState("");
  const [ideaSolution, setIdeaSolution] = useState("");
  const [ideaTech, setIdeaTech] = useState("");
  const [vTitle, setVTitle] = useState("");
  const [vCat, setVCat] = useState<(typeof vaultCats)[number]>("PPT template");
  const [vUrl, setVUrl] = useState("");
  const [vNote, setVNote] = useState("");
  const [eEvent, setEEvent] = useState(events[0]?.name || "");
  const [eCat, setECat] = useState<(typeof expenseCats)[number]>(
    "Registration fee",
  );
  const [eAmount, setEAmount] = useState("");
  const [ePaidBy, setEPaidBy] = useState("");
  const [eNote, setENote] = useState("");

  async function load() {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch("/api/hub", { cache: "no-store" });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as HubPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not load Hub.");
      setHub(data);
      onPendingChange?.(
        (data.requests || []).filter((r) => r.status === "Pending").length,
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load Hub.");
    } finally {
      setLoading(false);
    }
  }

  async function act(payload: Record<string, unknown>, onOk?: () => void) {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as HubPayload & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Action failed.");
      setHub(data);
      onPendingChange?.(
        (data.requests || []).filter((r) => r.status === "Pending").length,
      );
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

  const availableMembers = members.filter(
    (m) => (m.availability || "Available") === "Available",
  ).length;
  const activeProjects = projects.filter(
    (p) => !["Completed", "Not selected"].includes(p.status),
  ).length;
  const today = now.slice(0, 10);
  const overdueTasks = projects.reduce(
    (sum, p) =>
      sum + p.tasks.filter((t) => !t.done && t.due && t.due < today).length,
    0,
  );
  const pendingRequests = (hub?.requests || []).filter(
    (r) => r.status === "Pending",
  ).length;

  const next7 = [
    ...events
      .map((e) => {
        const d = days(e.deadline || e.submission, now);
        return d >= 0 && d <= 7
          ? {
              key: "ev-" + e.id,
              kind: e.deadline ? "Registration" : "Submission",
              title: e.name,
              date: e.deadline || e.submission,
              daysLeft: d,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x),
    ...projects.flatMap((p) => {
      const items = [];
      if (p.due) {
        const d = days(p.due, now);
        if (d >= 0 && d <= 7) {
          items.push({
            key: "prj-" + p.eventId,
            kind: "Project due",
            title: p.title || "Untitled project",
            date: p.due,
            daysLeft: d,
          });
        }
      }
      for (const t of p.tasks) {
        if (!t.done && t.due) {
          const d = days(t.due, now);
          if (d >= 0 && d <= 7) {
            items.push({
              key: "tsk-" + t.id,
              kind: "Task",
              title: t.name + (t.owner ? ` (${t.owner})` : ""),
              date: t.due,
              daysLeft: d,
            });
          }
        }
      }
      return items;
    }),
  ].sort((a, b) => a.daysLeft - b.daysLeft);

  const conflicts = findConflicts(events.filter((e) => e.saved));
  const totalSpent = (hub?.expenses || [])
    .filter((x) => x.category !== "Prize money")
    .reduce((sum, x) => sum + x.amount, 0);
  const totalPrize = (hub?.expenses || [])
    .filter((x) => x.category === "Prize money")
    .reduce((sum, x) => sum + x.amount, 0);

  const tabs: { id: SubTab; label: string; icon: React.ElementType }[] = [
    { id: "overview", label: "Next 7 Days", icon: CalendarClock },
    {
      id: "requests",
      label: `Requests${pendingRequests ? ` (${pendingRequests})` : ""}`,
      icon: Users,
    },
    { id: "ideas", label: "Ideas & Voting", icon: Lightbulb },
    { id: "vault", label: "Knowledge Vault", icon: Archive },
    { id: "expenses", label: "Expenses", icon: Wallet },
    ...(isAdmin
      ? [{ id: "audit" as SubTab, label: "Activity Log", icon: ShieldCheck }]
      : []),
  ];

  return (
    <section className="hubShell">
      <div className="workspaceHead">
        <div>
          <div className="eyebrow">
            {isAdmin ? "Admin control center" : "Team coordination hub"}
          </div>
          <h1>Team Hub</h1>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}>
          <RefreshCw />
          Refresh
        </button>
      </div>

      <div className="hubKpis">
        <div className="hubKpi">
          <small>Team members</small>
          <strong>{members.length}</strong>
          <span>{availableMembers} available</span>
        </div>
        <div className="hubKpi">
          <small>Active projects</small>
          <strong>{activeProjects}</strong>
          <span>{projects.length} total</span>
        </div>
        <div className="hubKpi">
          <small>Next 7 days</small>
          <strong>{next7.length}</strong>
          <span>upcoming deadlines</span>
        </div>
        <div className="hubKpi">
          <small>Overdue tasks</small>
          <strong>{overdueTasks}</strong>
          <span>{pendingRequests} pending requests</span>
        </div>
        {isAdmin && (
          <div className="hubKpi">
            <small>Feed health</small>
            <strong>{report?.verified ?? 0}</strong>
            <span>{report?.unavailable ?? 0} unavailable</span>
          </div>
        )}
      </div>

      <div className="hubTabs" role="tablist">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={sub === t.id}
              className={sub === t.id ? "active" : ""}
              onClick={() => setSub(t.id)}
            >
              <Icon />
              {t.label}
            </button>
          );
        })}
      </div>

      {err && (
        <div className="authAlert" role="alert">
          {err}
        </div>
      )}

      {loading && !hub ? (
        <p className="loading">Loading hub…</p>
      ) : sub === "overview" ? (
        <div className="hubGrid">
          <div className="panel">
            <h2>
              <CalendarClock /> My Next 7 Days
            </h2>
            {!next7.length ? (
              <p className="teamMuted">No deadlines due in the next 7 days.</p>
            ) : (
              <ul className="hubList">
                {next7.map((item) => (
                  <li key={item.key}>
                    <span className="tag t0">{item.kind}</span>
                    <strong>{item.title}</strong>
                    <span className="hubRight">
                      {item.daysLeft === 0 ? "Today" : `${item.daysLeft}d`} ·{" "}
                      {item.date}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {conflicts.length > 0 && (
              <div className="hubWarn">
                <AlertTriangle />
                <div>
                  <strong>Schedule conflicts detected (saved events)</strong>
                  {conflicts.map(([a, b]) => (
                    <div key={a.id + b.id}>
                      {a.name} overlaps with {b.name}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="panel">
            <h2>
              <Megaphone /> Team Announcements
            </h2>
            {isAdmin && (
              <form
                className="hubForm"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void act(
                    {
                      action: "addAnnouncement",
                      title: annTitle,
                      body: annBody,
                    },
                    () => {
                      setAnnTitle("");
                      setAnnBody("");
                    },
                  );
                }}
              >
                <input
                  required
                  placeholder="Announcement title"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                />
                <textarea
                  required
                  rows={2}
                  placeholder="Share an update with the team…"
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                />
                <button className="primary" disabled={busy}>
                  <Plus /> Post announcement
                </button>
              </form>
            )}
            {!(hub?.announcements || []).length ? (
              <p className="teamMuted">No announcements yet.</p>
            ) : (
              <ul className="hubList">
                {(hub?.announcements || []).map((a: Announcement) => (
                  <li key={a.id} className="hubCol">
                    <div className="hubRowHead">
                      <strong>{a.title}</strong>
                      <span>{fmtWhen(a.createdAt)}</span>
                      {isAdmin && (
                        <button
                          type="button"
                          className="icon danger"
                          aria-label="Delete announcement"
                          onClick={() =>
                            void act({ action: "deleteAnnouncement", id: a.id })
                          }
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
                    <p>{a.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : sub === "requests" ? (
        <div className="panel">
          <h2>
            <Users /> Participation Requests &amp; Project Leaders
          </h2>
          <p className="teamMuted">
            Members click <strong>Interested</strong> inside any event's Details
            modal.{" "}
            {isAdmin
              ? "Assign optional Project Leaders per hackathon to delegate approvals while keeping overall control."
              : (hub?.leadingEvents || []).length > 0
                ? "You are a Project Leader for assigned events below and can review requests for them."
                : "Track your request statuses below."}
          </p>
          {isAdmin && events.length > 0 && (
            <div className="hubForm">
              <strong>Assign Project Leaders (optional)</strong>
              <div className="teamTableWrap">
                <table className="teamTable">
                  <thead>
                    <tr>
                      <th>Hackathon</th>
                      <th>Current Leader</th>
                      <th>Change Leader</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => {
                      const currentLeader = hub?.leaders?.[ev.id];
                      return (
                        <tr key={ev.id}>
                          <td>
                            <strong>{ev.name}</strong>
                          </td>
                          <td>
                            {currentLeader ? (
                              <span className="chatBadge">
                                {currentLeader.name}
                              </span>
                            ) : (
                              <span className="teamMuted">Admin only</span>
                            )}
                          </td>
                          <td>
                            <select
                              aria-label={`Project leader for ${ev.name}`}
                              value={currentLeader?.email || ""}
                              onChange={(e) => {
                                const email = e.target.value;
                                const match = members.find(
                                  (m) =>
                                    m.email.trim().toLowerCase() ===
                                    email.trim().toLowerCase(),
                                );
                                void act({
                                  action: "setProjectLeader",
                                  eventId: ev.id,
                                  email,
                                  name: match?.name || email,
                                });
                              }}
                            >
                              <option value="">None (Admin only)</option>
                              {members
                                .filter((m) => m.email.trim())
                                .map((m) => (
                                  <option
                                    key={m.id}
                                    value={m.email.trim().toLowerCase()}
                                  >
                                    {m.name} ({m.email})
                                  </option>
                                ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="teamTableWrap">
            <table className="teamTable">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Member</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Requested</th>
                  {(isAdmin || (hub?.leadingEvents || []).length > 0) && (
                    <th className="teamActCol">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {(hub?.requests || []).map((r: ParticipationRequest) => {
                  const canReview =
                    isAdmin ||
                    (hub?.leadingEvents || []).includes(r.eventId);
                  return (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.eventName}</strong>
                      </td>
                      <td>{r.userName}</td>
                      <td className="teamMuted">{r.userEmail}</td>
                      <td>
                        <span className="tag t0">{r.status}</span>
                      </td>
                      <td className="teamMuted">{fmtWhen(r.createdAt)}</td>
                      {(isAdmin || (hub?.leadingEvents || []).length > 0) && (
                        <td className="teamActCol">
                          {canReview && (
                            <div className="teamRowBtns">
                              <button
                                type="button"
                                className="icon"
                                title="Approve"
                                onClick={() =>
                                  void act({
                                    action: "reviewRequest",
                                    id: r.id,
                                    status: "Approved",
                                  })
                                }
                              >
                                <Check />
                              </button>
                              <button
                                type="button"
                                className="icon danger"
                                title="Decline"
                                onClick={() =>
                                  void act({
                                    action: "reviewRequest",
                                    id: r.id,
                                    status: "Declined",
                                  })
                                }
                              >
                                <Trash2 />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {!(hub?.requests || []).length && (
                  <tr>
                    <td
                      colSpan={
                        isAdmin || (hub?.leadingEvents || []).length > 0 ? 6 : 5
                      }
                      className="teamEmpty"
                    >
                      No participation requests yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : sub === "ideas" ? (
        <div className="panel">
          <h2>
            <Lightbulb /> Ideas &amp; Voting
          </h2>
          <form
            className="hubForm"
            onSubmit={(ev) => {
              ev.preventDefault();
              const evObj = events.find((e) => e.id === ideaEvent) || events[0];
              if (!evObj) return;
              void act(
                {
                  action: "addIdea",
                  eventId: evObj.id,
                  eventName: evObj.name,
                  title: ideaTitle,
                  problem: ideaProblem,
                  solution: ideaSolution,
                  tech: ideaTech,
                },
                () => {
                  setIdeaTitle("");
                  setIdeaProblem("");
                  setIdeaSolution("");
                  setIdeaTech("");
                },
              );
            }}
          >
            <div className="formGrid">
              <select
                value={ideaEvent}
                onChange={(e) => setIdeaEvent(e.target.value)}
              >
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Idea title"
                value={ideaTitle}
                onChange={(e) => setIdeaTitle(e.target.value)}
              />
              <input
                placeholder="Problem statement"
                value={ideaProblem}
                onChange={(e) => setIdeaProblem(e.target.value)}
              />
              <input
                placeholder="Tech stack (e.g. Next.js, FastAPI)"
                value={ideaTech}
                onChange={(e) => setIdeaTech(e.target.value)}
              />
            </div>
            <textarea
              rows={2}
              placeholder="Proposed solution…"
              value={ideaSolution}
              onChange={(e) => setIdeaSolution(e.target.value)}
            />
            <button className="primary" disabled={busy}>
              <Plus /> Submit idea
            </button>
          </form>
          <ul className="hubList">
            {(hub?.ideas || []).map((idea: IdeaItem) => {
              const voted = idea.votes.includes(hub?.currentUserId || "");
              const isEventLeader = (hub?.leadingEvents || []).includes(
                idea.eventId,
              );
              const canDel =
                isAdmin || isEventLeader || idea.authorId === hub?.currentUserId;
              return (
                <li key={idea.id} className="hubCol">
                  <div className="hubRowHead">
                    <strong>
                      {idea.title}{" "}
                      {idea.finalized && (
                        <span className="chatBadge">Finalized</span>
                      )}
                    </strong>
                    <span className="tag t0">{idea.eventName}</span>
                    <button
                      type="button"
                      className={voted ? "primary" : ""}
                      onClick={() =>
                        void act({ action: "voteIdea", id: idea.id })
                      }
                    >
                      <ThumbsUp /> {idea.votes.length}
                    </button>
                    {(isAdmin || isEventLeader) && (
                      <button
                        type="button"
                        onClick={() =>
                          void act({ action: "finalizeIdea", id: idea.id })
                        }
                      >
                        <Check /> {idea.finalized ? "Unfinalize" : "Finalize"}
                      </button>
                    )}
                    {canDel && (
                      <button
                        type="button"
                        className="icon danger"
                        onClick={() =>
                          void act({ action: "deleteIdea", id: idea.id })
                        }
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                  {idea.problem && <p><b>Problem:</b> {idea.problem}</p>}
                  {idea.solution && <p><b>Solution:</b> {idea.solution}</p>}
                  <small className="teamMuted">
                    By {idea.authorName}
                    {idea.tech ? ` · ${idea.tech}` : ""}
                  </small>
                </li>
              );
            })}
            {!(hub?.ideas || []).length && (
              <p className="teamMuted">No ideas submitted yet.</p>
            )}
          </ul>
        </div>
      ) : sub === "vault" ? (
        <div className="panel">
          <h2>
            <Archive /> Team Knowledge Vault
          </h2>
          <form
            className="hubForm"
            onSubmit={(ev) => {
              ev.preventDefault();
              void act(
                {
                  action: "addVault",
                  title: vTitle,
                  category: vCat,
                  url: vUrl,
                  note: vNote,
                },
                () => {
                  setVTitle("");
                  setVUrl("");
                  setVNote("");
                },
              );
            }}
          >
            <div className="formGrid">
              <input
                required
                placeholder="Resource title (e.g. SIH Pitch Deck)"
                value={vTitle}
                onChange={(e) => setVTitle(e.target.value)}
              />
              <select
                value={vCat}
                onChange={(e) =>
                  setVCat(e.target.value as (typeof vaultCats)[number])
                }
              >
                {vaultCats.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                required
                type="url"
                placeholder="https://drive.google.com/..."
                value={vUrl}
                onChange={(e) => setVUrl(e.target.value)}
              />
              <input
                placeholder="Short note (optional)"
                value={vNote}
                onChange={(e) => setVNote(e.target.value)}
              />
            </div>
            <button className="primary" disabled={busy}>
              <Plus /> Add resource
            </button>
          </form>
          <div className="teamTableWrap">
            <table className="teamTable">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Added by</th>
                  <th>Link</th>
                  <th className="teamActCol">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(hub?.vault || []).map((v: VaultItem) => (
                  <tr key={v.id}>
                    <td>
                      <strong>{v.title}</strong>
                      {v.note && <div className="teamMuted">{v.note}</div>}
                    </td>
                    <td>
                      <span className="tag t0">{v.category}</span>
                    </td>
                    <td className="teamMuted">{v.addedByName}</td>
                    <td>
                      <a href={v.url} target="_blank" rel="noreferrer">
                        Open <ExternalLink />
                      </a>
                    </td>
                    <td className="teamActCol">
                      {(isAdmin || v.addedBy === hub?.currentUserId) && (
                        <button
                          type="button"
                          className="icon danger"
                          onClick={() =>
                            void act({ action: "deleteVault", id: v.id })
                          }
                        >
                          <Trash2 />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!(hub?.vault || []).length && (
                  <tr>
                    <td colSpan={5} className="teamEmpty">
                      No reusable resources yet. Add PPT templates, repos, or
                      certificates above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : sub === "expenses" ? (
        <div className="panel">
          <h2>
            <Wallet /> Expense Tracker
          </h2>
          <div className="hubKpis" style={{ marginBottom: 14 }}>
            <div className="hubKpi">
              <small>Total spent</small>
              <strong>₹{totalSpent.toLocaleString("en-IN")}</strong>
            </div>
            <div className="hubKpi">
              <small>Prize earnings</small>
              <strong>₹{totalPrize.toLocaleString("en-IN")}</strong>
            </div>
            <div className="hubKpi">
              <small>Net</small>
              <strong>
                ₹{(totalPrize - totalSpent).toLocaleString("en-IN")}
              </strong>
            </div>
          </div>
          <form
            className="hubForm"
            onSubmit={(ev) => {
              ev.preventDefault();
              const amount = Number(eAmount);
              if (!Number.isFinite(amount) || amount < 0) return;
              void act(
                {
                  action: "addExpense",
                  eventName: eEvent || "General",
                  category: eCat,
                  amount,
                  currency: "INR",
                  paidBy: ePaidBy || "Team",
                  note: eNote,
                },
                () => {
                  setEAmount("");
                  setENote("");
                },
              );
            }}
          >
            <div className="formGrid">
              <input
                required
                placeholder="Event name"
                value={eEvent}
                onChange={(e) => setEEvent(e.target.value)}
              />
              <select
                value={eCat}
                onChange={(e) =>
                  setECat(e.target.value as (typeof expenseCats)[number])
                }
              >
                {expenseCats.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                placeholder="Amount (INR)"
                value={eAmount}
                onChange={(e) => setEAmount(e.target.value)}
              />
              <input
                required
                placeholder="Paid by / contributed by"
                value={ePaidBy}
                onChange={(e) => setEPaidBy(e.target.value)}
              />
            </div>
            <input
              placeholder="Note (optional)"
              value={eNote}
              onChange={(e) => setENote(e.target.value)}
            />
            <button className="primary" disabled={busy}>
              <Plus /> Add entry
            </button>
          </form>
          <div className="teamTableWrap">
            <table className="teamTable">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Category</th>
                  <th>Amount</th>
                  <th>Paid by</th>
                  <th>Status</th>
                  {isAdmin && <th className="teamActCol">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {(hub?.expenses || []).map((x: ExpenseItem) => (
                  <tr key={x.id}>
                    <td>
                      <strong>{x.eventName}</strong>
                      {x.note && <div className="teamMuted">{x.note}</div>}
                    </td>
                    <td>
                      <span className="tag t0">{x.category}</span>
                    </td>
                    <td>₹{x.amount.toLocaleString("en-IN")}</td>
                    <td>{x.paidBy}</td>
                    <td>{x.status}</td>
                    {isAdmin && (
                      <td className="teamActCol">
                        <div className="teamRowBtns">
                          <button
                            type="button"
                            className="icon"
                            title="Mark settled"
                            onClick={() =>
                              void act({
                                action: "updateExpenseStatus",
                                id: x.id,
                                status: "Settled",
                              })
                            }
                          >
                            <Check />
                          </button>
                          <button
                            type="button"
                            className="icon danger"
                            title="Delete"
                            onClick={() =>
                              void act({ action: "deleteExpense", id: x.id })
                            }
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {!(hub?.expenses || []).length && (
                  <tr>
                    <td colSpan={isAdmin ? 6 : 5} className="teamEmpty">
                      No expenses or prizes logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="panel">
          <h2>
            <ShieldCheck /> Admin Activity Log
          </h2>
          <div className="teamTableWrap">
            <table className="teamTable">
              <thead>
                <tr>
                  <th>Time (IST)</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {(hub?.audit || []).map((a: AuditEntry) => (
                  <tr key={a.id}>
                    <td className="teamMuted">{fmtWhen(a.at)}</td>
                    <td>
                      <strong>{a.actor}</strong>
                    </td>
                    <td>
                      <span className="tag t0">{a.action}</span>
                    </td>
                    <td>{a.detail}</td>
                  </tr>
                ))}
                {!(hub?.audit || []).length && (
                  <tr>
                    <td colSpan={4} className="teamEmpty">
                      No activity recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
