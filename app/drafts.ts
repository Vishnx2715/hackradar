"use client";
import { useEffect, useRef, useState } from "react";

export type DraftScope = "project" | "task" | "note" | "profile" | "event";

export type SaveState =
  | "idle"
  | "unsaved"
  | "saving"
  | "saved"
  | "offline"
  | "error"
  | "conflict"
  | "recovered";

export type ServerDraftEntry<T = Record<string, unknown>> = {
  scope: DraftScope;
  key: string;
  data: T;
  updatedAt: string;
};

const safeKey = (raw: string) =>
  raw.replace(/[^A-Za-z0-9_:-]/g, "_").slice(0, 120) || "default";

const entryId = (scope: DraftScope, key: string) => `${scope}:${safeKey(key)}`;

let cacheOwner = "";
let cachePromise: Promise<Record<string, ServerDraftEntry>> | null = null;
let cacheData: Record<string, ServerDraftEntry> = {};

export function clearDraftClientCache() {
  cacheOwner = "";
  cachePromise = null;
  cacheData = {};
}

async function fetchDraftMap(ownerId: string) {
  if (cacheOwner === ownerId && cachePromise) return cachePromise;
  cacheOwner = ownerId;
  cachePromise = fetch("/api/drafts", { cache: "no-store" })
    .then(async (res) => {
      if (res.status === 401) {
        window.location.replace("/login");
        return {};
      }
      if (!res.ok) return {};
      const body = (await res.json()) as {
        drafts?: Record<string, ServerDraftEntry>;
      };
      cacheData = body.drafts && typeof body.drafts === "object" ? body.drafts : {};
      return cacheData;
    })
    .catch(() => {
      cachePromise = null;
      return {};
    });
  return cachePromise;
}

export function useServerDraft<T extends Record<string, unknown>>(opts: {
  ownerId: string;
  scope: DraftScope;
  key: string;
  value: T;
  dirty: boolean;
  onRestore: (data: T) => void;
  delayMs?: number;
}) {
  const { ownerId, scope, key, value, dirty, onRestore, delayMs = 800 } = opts;
  const k = safeKey(key);
  const id = entryId(scope, k);
  const [available, setAvailable] = useState<ServerDraftEntry<T> | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    if (!ownerId) return;
    let alive = true;
    void fetchDraftMap(ownerId).then((map) => {
      if (!alive) return;
      const found = map[id] as ServerDraftEntry<T> | undefined;
      if (found && found.data) setAvailable(found);
      else setAvailable(null);
    });
    return () => {
      alive = false;
    };
  }, [ownerId, id]);

  useEffect(() => {
    const onOffline = () => {
      if (dirty) setSaveState("offline");
    };
    const onOnline = () => {
      if (dirty) void flush();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  });

  async function flush() {
    if (!ownerId) return;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSaveState("offline");
      setErrorMsg("Offline — draft not yet saved to server.");
      return;
    }
    const mine = ++seq.current;
    setSaveState("saving");
    setErrorMsg("");
    try {
      const res = await fetch("/api/drafts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, key: k, data: latest.current }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (mine !== seq.current) return;
      const data = (await res.json().catch(() => ({}))) as {
        draft?: ServerDraftEntry<T>;
        error?: string;
      };
      if (res.status === 409) {
        setSaveState("conflict");
        setErrorMsg(data.error || "Draft conflict detected.");
        return;
      }
      if (!res.ok) {
        setSaveState("error");
        setErrorMsg(data.error || "Draft save failed.");
        return;
      }
      const savedAt = data.draft?.updatedAt || new Date().toISOString();
      setLastSavedAt(savedAt);
      setSaveState("saved");
      if (data.draft) cacheData[id] = data.draft;
    } catch {
      if (mine !== seq.current) return;
      setSaveState(
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "offline"
          : "error",
      );
      setErrorMsg("Could not save draft to server.");
    }
  }

  useEffect(() => {
    if (!ownerId || !dirty) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSaveState("offline");
      setErrorMsg("Offline — draft not yet saved to server.");
      return;
    }
    setSaveState("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush();
    }, delayMs);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [ownerId, dirty, JSON.stringify(value)]);

  async function clear() {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    seq.current++;
    setAvailable(null);
    delete cacheData[id];
    if (!ownerId) return;
    try {
      await fetch("/api/drafts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, key: k }),
      });
    } catch {
      // Non-fatal cleanup failure; server retention policy will age it out.
    }
  }

  function restore() {
    if (!available) return;
    onRestore(available.data);
    setAvailable(null);
    setSaveState("recovered");
    setLastSavedAt(available.updatedAt);
    setErrorMsg("");
  }

  async function discard() {
    await clear();
    setSaveState("idle");
    setErrorMsg("");
  }

  return {
    available,
    saveState,
    lastSavedAt,
    errorMsg,
    restore,
    discard,
    clear,
    retry: () => void flush(),
  };
}

export function statusLabel(state: SaveState, lastSavedAt?: string) {
  const time = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      })
    : "";
  switch (state) {
    case "saving":
      return "Saving draft…";
    case "saved":
      return time ? `Draft saved · ${time}` : "Draft saved";
    case "unsaved":
      return "Unsaved changes";
    case "offline":
      return "Offline — not saved to server";
    case "error":
      return "Save failed";
    case "conflict":
      return "Conflict detected";
    case "recovered":
      return time ? `Draft recovered · ${time}` : "Draft recovered";
    default:
      return "";
  }
}
