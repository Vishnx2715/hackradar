"use client";
import React, { useEffect, useRef, useState } from "react";
import {
  Hash,
  MessageSquare,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import type { Hack, Project } from "./data";

type ChatMessage = {
  id: string;
  userId: string;
  name: string;
  email: string;
  isAdmin: boolean;
  text: string;
  createdAt: string;
};

function fmtTime(iso: string) {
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

function initialsOf(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "?"
  );
}

export function eventChannelId(eventId: string) {
  return "event:" + eventId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 140);
}

export function TeamChat({
  events,
  projects,
  initialChannel = "team",
}: {
  events: Hack[];
  projects: Project[];
  initialChannel?: string;
}) {
  const [channel, setChannel] = useState(initialChannel);
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const [pinned, setPinned] = useState<string[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);

  async function loadPins() {
    try {
      const res = await fetch("/api/hub", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { pinnedChats?: string[] };
      if (Array.isArray(data.pinnedChats)) {
        setPinned(data.pinnedChats);
      }
    } catch {
      // Best-effort sync.
    }
  }

  async function togglePin(eventId: string) {
    try {
      const res = await fetch("/api/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "togglePinnedChat", eventId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { pinnedChats?: string[] };
      if (Array.isArray(data.pinnedChats)) {
        setPinned(data.pinnedChats);
      }
    } catch {
      setErr("Could not update pinned chat.");
    }
  }

  useEffect(() => {
    setChannel(initialChannel);
  }, [initialChannel]);

  const pinnedSet = new Set(pinned);
  const projectIds = new Set(projects.map((p) => p.eventId));
  const sortedEvents = [...events].sort((a, b) => {
    const api = pinnedSet.has(a.id) ? 0 : 1;
    const bpi = pinnedSet.has(b.id) ? 0 : 1;
    if (api !== bpi) return api - bpi;
    const ap = projectIds.has(a.id) ? 0 : 1;
    const bp = projectIds.has(b.id) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    return a.name.localeCompare(b.name);
  });
  const q = query.trim().toLowerCase();
  const visibleEvents = sortedEvents.filter(
    (e) => !q || e.name.toLowerCase().includes(q),
  );

  const activeEvent =
    channel === "team"
      ? undefined
      : events.find((e) => eventChannelId(e.id) === channel);

  async function load(silent = false) {
    if (silent && inFlight.current) return;
    inFlight.current = true;
    if (!silent) {
      setLoading(true);
      setErr("");
    }
    try {
      const res = await fetch(
        "/api/chat?channel=" + encodeURIComponent(channel),
        { cache: "no-store" },
      );
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        messages?: ChatMessage[];
        currentUserId?: string;
        isAdmin?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not load chat.");
      const next = data.messages || [];
      setMessages((prev) => {
        if (
          prev.length === next.length &&
          prev[prev.length - 1]?.id === next[next.length - 1]?.id
        ) {
          return prev;
        }
        return next;
      });
      if (data.currentUserId) setCurrentUserId(data.currentUserId);
      setIsAdmin(Boolean(data.isAdmin));
    } catch (e) {
      if (!silent) {
        setErr(e instanceof Error ? e.message : "Could not load chat.");
      }
    } finally {
      inFlight.current = false;
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void load(false);
    void loadPins();
    const tick = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    const pinTick = () => {
      if (document.visibilityState === "visible") void loadPins();
    };
    const id = setInterval(tick, 1500);
    const pinId = setInterval(pinTick, 10000);
    window.addEventListener("focus", tick);
    window.addEventListener("focus", pinTick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      clearInterval(pinId);
      window.removeEventListener("focus", tick);
      window.removeEventListener("focus", pinTick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [channel]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, channel]);

  async function sendMessage(ev?: React.FormEvent) {
    ev?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setErr("");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          eventName: activeEvent?.name || "",
          text,
        }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        messages?: ChatMessage[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not send message.");
      setMessages(data.messages || []);
      setDraft("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function removeMessage(id: string) {
    setErr("");
    try {
      const res = await fetch("/api/chat", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: ChatMessage[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Could not delete message.");
      setMessages(data.messages || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not delete message.");
    }
  }

  return (
    <section className="chatShell" aria-label="Team and event chat">
      <aside className="chatSide">
        <div className="chatSideHead">
          <strong>Channels</strong>
          <small>Team &amp; events</small>
        </div>
        <button
          type="button"
          className={"chatChan " + (channel === "team" ? "active" : "")}
          onClick={() => setChannel("team")}
        >
          <Users />
          <span>
            <b>Team General</b>
            <small>All team members</small>
          </span>
        </button>

        <div className="chatSideDivider">Event chats</div>
        <div className="search chatSearch">
          <Search />
          <input
            type="search"
            placeholder="Find event chat…"
            aria-label="Search event chats"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
        </div>
        <div className="chatChanList">
          {visibleEvents.map((e) => {
            const cid = eventChannelId(e.id);
            const active = channel === cid;
            const hasProject = projectIds.has(e.id);
            const isPinned = pinnedSet.has(e.id);
            return (
              <div
                key={e.id}
                className={
                  "chatChanRow " +
                  (active ? "active " : "") +
                  (isPinned ? "pinned" : "")
                }
              >
                <button
                  type="button"
                  className={"chatChan " + (active ? "active" : "")}
                  onClick={() => setChannel(cid)}
                >
                  {isPinned ? <Pin className="chatPinMark" /> : <Hash />}
                  <span>
                    <b>{e.name}</b>
                    <small>
                      {isPinned
                        ? "Pinned"
                        : hasProject
                          ? "Registered / project"
                          : e.mode}
                    </small>
                  </span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    className="chatPinBtn"
                    title={isPinned ? "Unpin chat for everyone" : "Pin chat for everyone"}
                    aria-label={isPinned ? `Unpin ${e.name}` : `Pin ${e.name}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      void togglePin(e.id);
                    }}
                  >
                    {isPinned ? <PinOff /> : <Pin />}
                  </button>
                )}
              </div>
            );
          })}
          {!visibleEvents.length && (
            <small className="chatEmptySide">No matching events.</small>
          )}
        </div>
      </aside>

      <div className="chatMain">
        <div className="chatHead">
          <div>
            <h2>
              {channel === "team" ? (
                <>
                  <Users /> Team General
                </>
              ) : (
                <>
                  <Hash /> {activeEvent?.name || "Event chat"}
                </>
              )}
            </h2>
            <small>
              {channel === "team"
                ? "Group chat for everyone on the team"
                : "Dedicated discussion for this hackathon event"}
              {" · "}
              {messages.length} {messages.length === 1 ? "message" : "messages"}
            </small>
          </div>
          <button
            type="button"
            className="icon"
            title="Refresh chat"
            aria-label="Refresh chat"
            onClick={() => void load(false)}
          >
            <RefreshCw />
          </button>
        </div>

        {err && (
          <div className="authAlert" role="alert" style={{ margin: "12px 16px 0" }}>
            {err}
          </div>
        )}

        <div className="chatMessages">
          {loading ? (
            <p className="chatEmpty">Loading messages…</p>
          ) : !messages.length ? (
            <div className="chatEmpty">
              <MessageSquare />
              <p>
                No messages yet in{" "}
                <strong>
                  {channel === "team"
                    ? "Team General"
                    : activeEvent?.name || "this event"}
                </strong>
                . Start the conversation!
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.userId === currentUserId;
              const canDelete = mine || isAdmin;
              return (
                <article
                  key={m.id}
                  className={"chatMsg " + (mine ? "mine" : "")}
                >
                  <span className="chatAvatar">{initialsOf(m.name)}</span>
                  <div className="chatBubble">
                    <div className="chatMeta">
                      <strong>{mine ? "You" : m.name}</strong>
                      {m.isAdmin && <span className="chatBadge">Lead</span>}
                      <time>{fmtTime(m.createdAt)}</time>
                      {canDelete && (
                        <button
                          type="button"
                          className="chatDel"
                          aria-label="Delete message"
                          title="Delete message"
                          onClick={() => void removeMessage(m.id)}
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
                    <p>{m.text}</p>
                  </div>
                </article>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form className="chatComposer" onSubmit={sendMessage}>
          <textarea
            rows={1}
            maxLength={2000}
            placeholder={
              channel === "team"
                ? "Message Team General…"
                : `Message ${activeEvent?.name || "event chat"}…`
            }
            value={draft}
            onChange={(ev) => setDraft(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" && !ev.shiftKey) {
                ev.preventDefault();
                void sendMessage();
              }
            }}
            disabled={sending}
          />
          <button
            type="submit"
            className="primary"
            disabled={sending || !draft.trim()}
          >
            <Send />
            {sending ? "Sending…" : "Send"}
          </button>
        </form>
      </div>
    </section>
  );
}
