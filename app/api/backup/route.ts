import crypto from "node:crypto";
import { z } from "zod";
import { and, eq, like } from "drizzle-orm";
import pkg from "../../../package.json" with { type: "json" };
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { jsonInput, problem } from "../../security.js";
import {
  canAccessEventChat,
  canAccessTeamData,
  canManagePlatform,
  getAccessContext,
} from "../../permissions.js";
import { initial, schema } from "../../data.js";
import type { Board } from "../../data.js";
import { initialCatalog, repairCatalog, upgrade } from "../../catalog.js";

// Independent per-preview server record (safe across tabs & serverless instances).
const PREVIEW_TTL_MS = 15 * 60 * 1000;
const previewKey = (previewId: string) => "backup-preview:" + previewId;

type SavedPreview = {
  userId: string;
  scope: "personal" | "admin";
  strategy: "merge" | "replace";
  backupHash: string;
  revision: number;
  storeRevisions: Record<string, number>;
  expiresAt: number;
};

const hashBackup = (raw: unknown) =>
  crypto.createHash("sha256").update(JSON.stringify(raw)).digest("hex");

async function savePreviewRecord(
  db: ReturnType<typeof getDb>,
  previewId: string,
  record: SavedPreview,
) {
  await db
    .insert(boards)
    .values({
      id: previewKey(previewId),
      revision: 1,
      payload: JSON.stringify(record),
    })
    .onConflictDoNothing();
}

async function snapshotAdminStoreRevisions(
  db: ReturnType<typeof getDb>,
): Promise<Record<string, number>> {
  const [chatRows, hubRows] = await Promise.all([
    db
      .select({ id: boards.id, revision: boards.revision })
      .from(boards)
      .where(like(boards.id, "chat:%")),
    db
      .select({ id: boards.id, revision: boards.revision })
      .from(boards)
      .where(eq(boards.id, "hub-v1")),
  ]);
  const map: Record<string, number> = {};
  for (const r of chatRows) map[r.id] = r.revision;
  for (const r of hubRows) map[r.id] = r.revision;
  return map;
}

const APP_VERSION = pkg.version;
const EXCLUDED_FIELDS = [
  "password_hashes",
  "sessions",
  "authentication_tokens",
  "database_credentials",
  "invitation_secrets",
  "role_grants",
  "environment_variables",
];

const backupV2Schema = z.object({
  format: z.literal("hackradar-backup"),
  version: z.literal(2),
  appVersion: z.string().max(40).optional(),
  exportedAt: z.string().max(60).optional(),
  scope: z.enum(["personal", "admin"]),
  board: schema,
  hub: z.record(z.string(), z.unknown()).optional(),
  chats: z.record(z.string(), z.array(z.unknown())).optional(),
});

const restoreReqSchema = z
  .object({
    mode: z.enum(["preview", "apply"]),
    strategy: z.enum(["merge", "replace"]).optional().default("merge"),
    confirm: z.boolean().optional().default(false),
    expectedRevision: z.number().int().min(0).optional(),
    previewId: z.string().min(1).max(140).optional(),
    storeRevisions: z.record(z.string(), z.number().int().min(0)).optional(),
    backup: z.unknown(),
  })
  .strict();

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

function stripChatEmails(messages: unknown[]) {
  return messages.map((raw) => {
    if (!raw || typeof raw !== "object") return raw;
    const { email: _e, ...rest } = raw as Record<string, unknown>;
    return rest;
  });
}

function parseIncomingBackup(raw: unknown): {
  version: 1 | 2;
  scope: "personal" | "admin";
  board: Board;
  hub?: Record<string, unknown>;
  chats?: Record<string, unknown[]>;
} {
  if (
    raw &&
    typeof raw === "object" &&
    (raw as Record<string, unknown>).format === "hackradar-backup"
  ) {
    const v2 = backupV2Schema.safeParse(raw);
    if (!v2.success) {
      throw new Error("Unsupported or invalid v2 backup format.");
    }
    return {
      version: 2,
      scope: v2.data.scope,
      board: upgrade(v2.data.board),
      hub: v2.data.hub,
      chats: v2.data.chats,
    };
  }
  // Backward compatibility: legacy v1 raw Board export.
  const v1 = schema.safeParse(raw);
  if (!v1.success) {
    throw new Error("Invalid backup JSON or unsupported format version.");
  }
  return { version: 1, scope: "personal", board: upgrade(v1.data) };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(obj)
        .sort()
        .filter((k) => obj[k] !== undefined)
        .map((k) => JSON.stringify(k) + ":" + stableJson(obj[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}

function diffBoards(
  current: Board,
  incoming: Board,
  strategy: "merge" | "replace" = "merge",
  scope: "personal" | "admin" = "personal",
) {
  const curEventsMap = new Map(current.events.map((e) => [e.id, e]));
  const incEventsMap = new Map(incoming.events.map((e) => [e.id, e]));
  const curProjectsMap = new Map(current.projects.map((p) => [p.eventId, p]));
  const incProjectsMap = new Map(incoming.projects.map((p) => [p.eventId, p]));

  let addEvents = 0;
  let updateEvents = 0;
  let unchangedEvents = 0;
  for (const [id, ev] of incEventsMap) {
    const prev = curEventsMap.get(id);
    if (!prev) addEvents++;
    else if (stableJson(prev) === stableJson(ev)) unchangedEvents++;
    else updateEvents++;
  }
  const removedEvents =
    strategy === "replace"
      ? [...curEventsMap.keys()].filter((id) => !incEventsMap.has(id)).length
      : 0;

  let addProjects = 0;
  let updateProjects = 0;
  let unchangedProjects = 0;
  const conflicts: string[] = [];
  for (const [eid, p] of incProjectsMap) {
    const prev = curProjectsMap.get(eid);
    if (!prev) addProjects++;
    else if (stableJson(prev) === stableJson(p)) unchangedProjects++;
    else {
      updateProjects++;
      conflicts.push(`project:${eid}`);
    }
  }
  const removedProjects =
    strategy === "replace"
      ? [...curProjectsMap.keys()].filter((id) => !incProjectsMap.has(id)).length
      : 0;

  return {
    add: { events: addEvents, projects: addProjects },
    update: { events: updateEvents, projects: updateProjects },
    unchanged: { events: unchangedEvents, projects: unchangedProjects },
    removed: { events: removedEvents, projects: removedProjects },
    skip: { events: unchangedEvents },
    exportOnly: scope === "personal" ? ["authorized_chats"] : ["shared_events"],
    conflicts,
  };
}

async function cleanupExpiredPreviews(db: ReturnType<typeof getDb>) {
  const rows = await db
    .select({ id: boards.id, payload: boards.payload })
    .from(boards)
    .where(like(boards.id, "backup-preview:%"));
  const now = Date.now();
  let removed = 0;
  for (const r of rows) {
    if (removed >= 25) break;
    try {
      const pv = JSON.parse(r.payload) as { expiresAt?: number };
      if (!pv.expiresAt || pv.expiresAt <= now) {
        await db.delete(boards).where(eq(boards.id, r.id));
        removed++;
      }
    } catch {
      await db.delete(boards).where(eq(boards.id, r.id));
      removed++;
    }
  }
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const ctx = await getAccessContext(user.id);
  const admin = canManagePlatform(ctx);
  const isTeam = canAccessTeamData(ctx);
  const requestedScope =
    new URL(req.url).searchParams.get("scope") || "personal";
  if (!["personal", "admin"].includes(requestedScope)) {
    return problem(400, "Invalid backup scope.");
  }
  if (requestedScope === "admin" && !admin) {
    return problem(403, "Administrator access required for team/admin backup.");
  }

  const db = getDb();
  const [[userRow], [sharedRow], [hubRow], chatRows] = await Promise.all([
    db.select().from(boards).where(eq(boards.id, "user:" + user.id)),
    db.select().from(boards).where(eq(boards.id, "shared-workspace-v1")),
    db.select().from(boards).where(eq(boards.id, "hub-v1")),
    db.select().from(boards).where(like(boards.id, "chat:%")),
  ]);

  const personalBoard = userRow
    ? upgrade(JSON.parse(userRow.payload))
    : {
        ...initialCatalog(),
        profile: {
          ...initial.profile,
          name: user.name,
          role: user.role,
          college: user.college,
          email: user.email,
          team: user.team,
        },
      };

  const exportedBoard: Board =
    requestedScope === "admin" && sharedRow
      ? repairCatalog(
          {
            ...personalBoard,
            events: (JSON.parse(sharedRow.payload) as Board).events,
            members: (JSON.parse(sharedRow.payload) as Board).members,
            muted: (JSON.parse(sharedRow.payload) as Board).muted,
          },
          (JSON.parse(sharedRow.payload) as Board).muted,
        )
      : { ...personalBoard, members: isTeam ? personalBoard.members : [] };

  const chats: Record<string, unknown[]> = {};
  for (const row of chatRows) {
    const channel = row.id.slice("chat:".length);
    const allowed =
      requestedScope === "admin" ||
      (channel === "team" && isTeam) ||
      (channel.startsWith("event:") &&
        canAccessEventChat(ctx, channel.slice("event:".length)));
    if (!allowed) continue;
    try {
      const parsed = JSON.parse(row.payload) as { messages?: unknown[] };
      chats[channel] = Array.isArray(parsed.messages)
        ? stripChatEmails(parsed.messages)
        : [];
    } catch {
      chats[channel] = [];
    }
  }

  const exportedHub =
    requestedScope === "admin" && hubRow
      ? (JSON.parse(hubRow.payload) as Record<string, unknown>)
      : undefined;

  return reply({
    format: "hackradar-backup",
    version: 2,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    scope: requestedScope,
    counts: {
      events: exportedBoard.events.length,
      projects: exportedBoard.projects.length,
      members: exportedBoard.members.length,
      chatChannels: Object.keys(chats).length,
      chatMessages: Object.values(chats).reduce((s, a) => s + a.length, 0),
    },
    included: [
      "profile",
      "bookmarks_notes_categories",
      "projects_and_tasks",
      "authorized_chats",
      ...(requestedScope === "admin"
        ? ["shared_events", "team_directory", "hub_collaboration_records"]
        : []),
    ],
    restorable: [
      "profile",
      "bookmarks_notes_categories",
      "projects_and_tasks",
      ...(requestedScope === "admin"
        ? ["team_directory", "authorized_chats", "hub_collaboration_records"]
        : []),
    ],
    exportOnly: requestedScope === "personal" ? ["authorized_chats"] : ["shared_events"],
    excluded: EXCLUDED_FIELDS,
    board: exportedBoard,
    ...(exportedHub ? { hub: exportedHub } : {}),
    chats,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 1_400_000);
  if (body instanceof Response) return body;
  const parsedReq = restoreReqSchema.safeParse(body);
  if (!parsedReq.success) {
    return reply(
      { error: parsedReq.error.issues[0]?.message || "Invalid restore request." },
      400,
    );
  }

  let parsedBackup: ReturnType<typeof parseIncomingBackup>;
  try {
    parsedBackup = parseIncomingBackup(parsedReq.data.backup);
  } catch (e) {
    return problem(400, e instanceof Error ? e.message : "Invalid backup.");
  }

  const ctx = await getAccessContext(user.id);
  const admin = canManagePlatform(ctx);
  if (parsedBackup.scope === "admin" && !admin) {
    return problem(403, "Administrator access required to restore admin backup.");
  }

  const db = getDb();
  const key = "user:" + user.id;
  const [existingRow] = await db.select().from(boards).where(eq(boards.id, key));
  const currentBoard = existingRow
    ? upgrade(JSON.parse(existingRow.payload))
    : initialCatalog();
  const diff = diffBoards(
    currentBoard,
    parsedBackup.board,
    parsedReq.data.strategy,
    parsedBackup.scope,
  );

  if (parsedReq.data.mode === "preview") {
    await cleanupExpiredPreviews(db).catch(() => {});
    const storeRevisions =
      parsedBackup.scope === "admin" && admin
        ? await snapshotAdminStoreRevisions(db)
        : {};
    const previewId = crypto.randomUUID();
    await savePreviewRecord(db, previewId, {
      userId: user.id,
      scope: parsedBackup.scope,
      strategy: parsedReq.data.strategy,
      backupHash: hashBackup(parsedReq.data.backup),
      revision: existingRow?.revision || 0,
      storeRevisions,
      expiresAt: Date.now() + PREVIEW_TTL_MS,
    });
    return reply({
      mode: "preview",
      previewId,
      version: parsedBackup.version,
      scope: parsedBackup.scope,
      revision: existingRow?.revision || 0,
      ...(parsedBackup.scope === "admin" && admin ? { storeRevisions } : {}),
      diff,
      invalid: [],
    });
  }

  if (parsedReq.data.strategy === "replace" && !parsedReq.data.confirm) {
    return problem(400, "Explicit confirmation required before replacing data.");
  }

  const nextPersonalBoard: Board =
    parsedReq.data.strategy === "replace"
      ? {
          ...parsedBackup.board,
          members: admin ? parsedBackup.board.members : [],
        }
      : {
          ...currentBoard,
          profile: {
            ...currentBoard.profile,
            ...Object.fromEntries(
              Object.entries(parsedBackup.board.profile).filter(([, v]) => v),
            ),
          },
          personalMeta: {
            ...(currentBoard.personalMeta || {}),
            ...(parsedBackup.board.personalMeta || {}),
          },
          projects: [
            ...currentBoard.projects.filter(
              (p) =>
                !parsedBackup.board.projects.some(
                  (np) => np.eventId === p.eventId,
                ),
            ),
            ...parsedBackup.board.projects,
          ],
          members: admin ? parsedBackup.board.members : currentBoard.members,
        };

  const payload = JSON.stringify(nextPersonalBoard);
  if (new TextEncoder().encode(payload).length > 1_400_000) {
    return problem(413, "Restored workspace exceeds 1.4 MB limit.");
  }

  // Never accept caller-supplied storeRevisions as authoritative; validate the
  // independent server-stored preview record inside the transaction.
  if (!parsedReq.data.previewId) {
    return problem(
      409,
      "Backup preview is required. Run preview before applying restore.",
    );
  }
  const incomingHash = hashBackup(parsedReq.data.backup);

  // Genuine atomic multi-store transaction: any revision conflict or DB error
  // rolls back personal board, chat, and hub restores together.
  const txResult = await db.transaction(async (tx) => {
    const [pvRow] = await tx
      .select()
      .from(boards)
      .where(eq(boards.id, previewKey(parsedReq.data.previewId!)));
    if (!pvRow) {
      return { conflict: "Backup preview not found or already used." };
    }
    let pv: SavedPreview;
    try {
      pv = JSON.parse(pvRow.payload) as SavedPreview;
    } catch {
      return { conflict: "Invalid backup preview record." };
    }
    if (
      pv.expiresAt <= Date.now() ||
      pv.userId !== user.id ||
      pv.scope !== parsedBackup.scope ||
      pv.strategy !== parsedReq.data.strategy ||
      pv.backupHash !== incomingHash
    ) {
      return {
        conflict:
          "Backup preview expired or does not match request. Run preview again.",
      };
    }

    const [curUserRow] = await tx
      .select()
      .from(boards)
      .where(eq(boards.id, key));
    if (
      pv.revision !== (curUserRow?.revision || 0) ||
      (typeof parsedReq.data.expectedRevision === "number" &&
        parsedReq.data.expectedRevision !== (curUserRow?.revision || 0))
    ) {
      return {
        conflict:
          "Workspace changed since preview. Run preview again before restoring.",
      };
    }
    if (parsedBackup.scope === "admin" && admin) {
      const [chatRows, hubRows] = await Promise.all([
        tx
          .select({ id: boards.id, revision: boards.revision })
          .from(boards)
          .where(like(boards.id, "chat:%")),
        tx
          .select({ id: boards.id, revision: boards.revision })
          .from(boards)
          .where(eq(boards.id, "hub-v1")),
      ]);
      const currentStores: Record<string, number> = {};
      for (const r of chatRows) currentStores[r.id] = r.revision;
      for (const r of hubRows) currentStores[r.id] = r.revision;
      const keys = new Set([
        ...Object.keys(pv.storeRevisions),
        ...Object.keys(currentStores),
      ]);
      for (const k of keys) {
        if ((pv.storeRevisions[k] || 0) !== (currentStores[k] || 0)) {
          return {
            conflict:
              "Chat or hub records changed since preview. Run preview again before restoring.",
          };
        }
      }
    }

    // Consume previewId inside the transaction so it cannot be replayed.
    await tx
      .delete(boards)
      .where(eq(boards.id, previewKey(parsedReq.data.previewId!)));

    const nextRev = (curUserRow?.revision || 0) + 1;
    const saved = !curUserRow
      ? await tx
          .insert(boards)
          .values({ id: key, revision: 1, payload })
          .onConflictDoNothing()
          .returning({ r: boards.revision })
      : await tx
          .update(boards)
          .set({ revision: nextRev, payload })
          .where(
            and(eq(boards.id, key), eq(boards.revision, curUserRow.revision)),
          )
          .returning({ r: boards.revision });
    if (!saved.length) {
      return { conflict: "Workspace changed during restore. Please retry." };
    }

    if (parsedBackup.scope === "admin" && admin) {
      if (parsedBackup.chats && typeof parsedBackup.chats === "object") {
        for (const [channel, msgs] of Object.entries(parsedBackup.chats)) {
          if (!Array.isArray(msgs)) continue;
          const chatKey = "chat:" + channel;
          const [curChat] = await tx
            .select()
            .from(boards)
            .where(eq(boards.id, chatKey));
          let nextMessages = msgs;
          if (parsedReq.data.strategy === "merge" && curChat) {
            try {
              const existing = (
                JSON.parse(curChat.payload) as { messages?: unknown[] }
              ).messages;
              if (Array.isArray(existing)) {
                const seen = new Set(
                  existing.map((m) =>
                    m && typeof m === "object" && "id" in m
                      ? String((m as { id?: unknown }).id)
                      : JSON.stringify(m),
                  ),
                );
                nextMessages = [
                  ...existing,
                  ...msgs.filter((m) => {
                    const id =
                      m && typeof m === "object" && "id" in m
                        ? String((m as { id?: unknown }).id)
                        : JSON.stringify(m);
                    return !seen.has(id);
                  }),
                ];
              }
            } catch {
              nextMessages = msgs;
            }
          }
          const chatPayload = JSON.stringify({ messages: nextMessages });
          const chatWrite = !curChat
            ? await tx
                .insert(boards)
                .values({ id: chatKey, revision: 1, payload: chatPayload })
                .onConflictDoNothing()
                .returning({ r: boards.revision })
            : await tx
                .update(boards)
                .set({ revision: curChat.revision + 1, payload: chatPayload })
                .where(
                  and(
                    eq(boards.id, chatKey),
                    eq(boards.revision, curChat.revision),
                  ),
                )
                .returning({ r: boards.revision });
          if (!chatWrite.length) {
            throw new Error("RESTORE_CONFLICT");
          }
        }
      }
      if (parsedBackup.hub && typeof parsedBackup.hub === "object") {
        const [curHub] = await tx
          .select()
          .from(boards)
          .where(eq(boards.id, "hub-v1"));
        const hubPayload = JSON.stringify(parsedBackup.hub);
        if (!curHub) {
          const hubInsert = await tx
            .insert(boards)
            .values({ id: "hub-v1", revision: 1, payload: hubPayload })
            .onConflictDoNothing()
            .returning({ r: boards.revision });
          if (!hubInsert.length) {
            throw new Error("RESTORE_CONFLICT");
          }
        } else if (parsedReq.data.strategy === "replace") {
          const hubUpdate = await tx
            .update(boards)
            .set({ revision: curHub.revision + 1, payload: hubPayload })
            .where(
              and(eq(boards.id, "hub-v1"), eq(boards.revision, curHub.revision)),
            )
            .returning({ r: boards.revision });
          if (!hubUpdate.length) {
            throw new Error("RESTORE_CONFLICT");
          }
        }
      }
    }

    return { revision: saved[0].r };
  }).catch((err: unknown) => {
    if (err instanceof Error && err.message === "RESTORE_CONFLICT") {
      return {
        conflict:
          "Chat or hub records changed during restore. Run preview again before retrying.",
      };
    }
    throw err;
  });

  if ("conflict" in txResult) {
    return problem(409, txResult.conflict || "Restore conflict. Please retry.");
  }

  return reply({
    mode: "apply",
    strategy: parsedReq.data.strategy,
    revision: txResult.revision,
    diff,
  });
}
