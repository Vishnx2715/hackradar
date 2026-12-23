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

// Database-backed preview store revisions (safe across serverless instances).
const previewKey = (userId: string) => "backup-preview:" + userId;

async function readSavedPreviewStores(
  db: ReturnType<typeof getDb>,
  userId: string,
): Promise<Record<string, number> | undefined> {
  const [row] = await db
    .select({ payload: boards.payload })
    .from(boards)
    .where(eq(boards.id, previewKey(userId)));
  if (!row) return undefined;
  try {
    return JSON.parse(row.payload) as Record<string, number>;
  } catch {
    return undefined;
  }
}

async function savePreviewStores(
  db: ReturnType<typeof getDb>,
  userId: string,
  map: Record<string, number>,
) {
  const id = previewKey(userId);
  const payload = JSON.stringify(map);
  const [existing] = await db
    .select({ revision: boards.revision })
    .from(boards)
    .where(eq(boards.id, id));
  if (!existing) {
    await db
      .insert(boards)
      .values({ id, revision: 1, payload })
      .onConflictDoNothing();
  } else {
    await db
      .update(boards)
      .set({ revision: existing.revision + 1, payload })
      .where(eq(boards.id, id));
  }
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

function diffBoards(current: Board, incoming: Board) {
  const curEvents = new Set(current.events.map((e) => e.id));
  const curProjects = new Set(current.projects.map((p) => p.eventId));
  const addEvents = incoming.events.filter((e) => !curEvents.has(e.id)).length;
  const updateEvents = incoming.events.filter((e) => curEvents.has(e.id)).length;
  const addProjects = incoming.projects.filter(
    (p) => !curProjects.has(p.eventId),
  ).length;
  const updateProjects = incoming.projects.filter((p) =>
    curProjects.has(p.eventId),
  ).length;
  const conflicts: string[] = [];
  for (const p of incoming.projects) {
    const existing = current.projects.find((x) => x.eventId === p.eventId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(p)) {
      conflicts.push(`project:${p.eventId}`);
    }
  }
  return {
    add: { events: addEvents, projects: addProjects },
    update: { events: updateEvents, projects: updateProjects },
    skip: {
      events: incoming.events.length - addEvents - updateEvents,
    },
    conflicts,
  };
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
  const diff = diffBoards(currentBoard, parsedBackup.board);

  if (parsedReq.data.mode === "preview") {
    const storeRevisions =
      parsedBackup.scope === "admin" && admin
        ? await snapshotAdminStoreRevisions(db)
        : undefined;
    if (storeRevisions) {
      await savePreviewStores(db, user.id, storeRevisions);
    }
    return reply({
      mode: "preview",
      version: parsedBackup.version,
      scope: parsedBackup.scope,
      revision: existingRow?.revision || 0,
      ...(storeRevisions ? { storeRevisions } : {}),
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

  const expectedStores =
    parsedReq.data.storeRevisions ??
    (parsedBackup.scope === "admin" && admin
      ? await readSavedPreviewStores(db, user.id)
      : undefined);

  // Genuine atomic multi-store transaction: any revision conflict or DB error
  // rolls back personal board, chat, and hub restores together.
  const txResult = await db.transaction(async (tx) => {
    const [curUserRow] = await tx
      .select()
      .from(boards)
      .where(eq(boards.id, key));
    if (
      typeof parsedReq.data.expectedRevision === "number" &&
      parsedReq.data.expectedRevision !== (curUserRow?.revision || 0)
    ) {
      return {
        conflict:
          "Workspace changed since preview. Run preview again before restoring.",
      };
    }
    if (parsedBackup.scope === "admin" && admin && expectedStores) {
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
        ...Object.keys(expectedStores),
        ...Object.keys(currentStores),
      ]);
      for (const k of keys) {
        if ((expectedStores[k] || 0) !== (currentStores[k] || 0)) {
          return {
            conflict:
              "Chat or hub records changed since preview. Run preview again before restoring.",
          };
        }
      }
    }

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
          if (!curChat) {
            await tx
              .insert(boards)
              .values({ id: chatKey, revision: 1, payload: chatPayload })
              .onConflictDoNothing();
          } else {
            await tx
              .update(boards)
              .set({ revision: curChat.revision + 1, payload: chatPayload })
              .where(eq(boards.id, chatKey));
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
          await tx
            .insert(boards)
            .values({ id: "hub-v1", revision: 1, payload: hubPayload })
            .onConflictDoNothing();
        } else if (parsedReq.data.strategy === "replace") {
          await tx
            .update(boards)
            .set({ revision: curHub.revision + 1, payload: hubPayload })
            .where(eq(boards.id, "hub-v1"));
        }
      }
    }

    return { revision: saved[0].r };
  });

  if ("conflict" in txResult && txResult.conflict) {
    return problem(409, txResult.conflict);
  }

  return reply({
    mode: "apply",
    strategy: parsedReq.data.strategy,
    revision: txResult.revision,
    diff,
  });
}
