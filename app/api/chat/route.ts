import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { jsonInput, problem, take } from "../../security.js";
import {
  canAccessEventChat,
  canAccessTeamData,
  canManagePlatform,
  canModerateEventChat,
  getAccessContext,
} from "../../permissions.js";

export type ChatMessage = {
  id: string;
  userId: string;
  name: string;
  isAdmin: boolean;
  text: string;
  createdAt: string;
};

type StoredChatMessage = ChatMessage & { email?: string };

const MAX_MESSAGES = 300;
const CHANNEL_RE = /^(?:team|event:[A-Za-z0-9_-]{1,140})$/;

const postSchema = z
  .object({
    channel: z.string().regex(CHANNEL_RE, "Invalid chat channel."),
    eventName: z.string().trim().max(140).optional().default(""),
    text: z
      .string()
      .trim()
      .min(1, "Type a message first.")
      .max(2000, "Message is too long (max 2000 characters)."),
  })
  .strict();

const deleteSchema = z
  .object({
    channel: z.string().regex(CHANNEL_RE, "Invalid chat channel."),
    id: z.string().min(1).max(140),
  })
  .strict();

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Strip sender email/contact data from all API responses.
function sanitizeMessage(m: StoredChatMessage): ChatMessage {
  return {
    id: m.id,
    userId: m.userId,
    name: m.name,
    isAdmin: Boolean(m.isAdmin),
    text: m.text,
    createdAt: m.createdAt,
  };
}

function authorizeChannel(
  ctx: Awaited<ReturnType<typeof getAccessContext>>,
  channel: string,
): Response | null {
  if (channel === "team") {
    return canAccessTeamData(ctx)
      ? null
      : problem(403, "Active team membership required for Team General chat.");
  }
  const eventId = channel.slice("event:".length);
  return canAccessEventChat(ctx, eventId)
    ? null
    : problem(
        403,
        "Approved project membership required for this event chat.",
      );
}

async function readChannel(channel: string) {
  const key = "chat:" + channel;
  const [row] = await getDb().select().from(boards).where(eq(boards.id, key));
  if (!row) return { key, revision: 0, messages: [] as StoredChatMessage[] };
  try {
    const parsed = JSON.parse(row.payload) as { messages?: StoredChatMessage[] };
    return {
      key,
      revision: row.revision,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { key, revision: row.revision, messages: [] as StoredChatMessage[] };
  }
}

async function saveChannel(
  key: string,
  revision: number,
  messages: StoredChatMessage[],
) {
  const db = getDb();
  const payload = JSON.stringify({ messages: messages.slice(-MAX_MESSAGES) });
  if (revision === 0) {
    const saved = await db
      .insert(boards)
      .values({ id: key, revision: 1, payload })
      .onConflictDoNothing()
      .returning({ r: boards.revision });
    return saved.length > 0;
  }
  const saved = await db
    .update(boards)
    .set({ revision: revision + 1, payload })
    .where(and(eq(boards.id, key), eq(boards.revision, revision)))
    .returning({ r: boards.revision });
  return saved.length > 0;
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const channel = new URL(req.url).searchParams.get("channel") || "team";
  if (!CHANNEL_RE.test(channel)) return problem(400, "Invalid chat channel.");
  const ctx = await getAccessContext(user.id);
  const denied = authorizeChannel(ctx, channel);
  if (denied) return denied;
  const data = await readChannel(channel);
  return reply({
    channel,
    messages: data.messages.map(sanitizeMessage),
    currentUserId: user.id,
    isAdmin: canManagePlatform(ctx),
    canModerate:
      channel === "team"
        ? canManagePlatform(ctx)
        : canModerateEventChat(ctx, channel.slice("event:".length)),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 8000);
  if (body instanceof Response) return body;
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Invalid message." },
      400,
    );
  }
  const ctx = await getAccessContext(user.id);
  const denied = authorizeChannel(ctx, parsed.data.channel);
  if (denied) return denied;
  if (!(await take("chat:" + user.id, 30, 60))) {
    return problem(429, "Slow down — too many messages in a minute.");
  }
  const msg: ChatMessage = {
    id: crypto.randomUUID(),
    userId: user.id,
    name: user.name || "Member",
    isAdmin: canManagePlatform(ctx),
    text: parsed.data.text,
    createdAt: new Date().toISOString(),
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readChannel(parsed.data.channel);
    const next = [...cur.messages, msg].slice(-MAX_MESSAGES);
    if (await saveChannel(cur.key, cur.revision, next)) {
      await pushChatNotification(
        parsed.data.channel,
        parsed.data.eventName,
        msg,
      ).catch(() => {});
      return reply(
        {
          channel: parsed.data.channel,
          message: msg,
          messages: next.map(sanitizeMessage),
        },
        201,
      );
    }
  }
  return problem(409, "Chat busy. Please retry sending.");
}

async function pushChatNotification(
  channel: string,
  eventName: string,
  msg: ChatMessage,
) {
  const HUB_KEY = "hub-v1";
  const db = getDb();
  const isTeam = channel === "team";
  const eventId = isTeam ? "" : channel.slice("event:".length);
  let resolvedName = isTeam ? "Team General" : eventName;
  if (!isTeam && !resolvedName) {
    const [sharedRow] = await db
      .select({ payload: boards.payload })
      .from(boards)
      .where(eq(boards.id, "shared-workspace-v1"));
    if (sharedRow) {
      try {
        const s = JSON.parse(sharedRow.payload) as {
          events?: { id: string; name: string }[];
        };
        resolvedName =
          s.events?.find((e) => e.id === eventId)?.name || eventId;
      } catch {
        resolvedName = eventId;
      }
    } else {
      resolvedName = eventId;
    }
  }
  // Scoped strictly to underlying chat permissions (no isChat bypass!).
  // Team General -> scope: "all" (filtered server-side to active team members).
  // Event chat -> scope: "event" (filtered server-side to approved project members / leader / admin).
  const notice = {
    id: crypto.randomUUID(),
    scope: isTeam ? ("all" as const) : ("event" as const),
    chatMessageId: msg.id,
    eventId,
    eventName: isTeam ? "" : resolvedName,
    title: `${msg.name} in ${resolvedName}`,
    body: msg.text.slice(0, 160),
    authorName: msg.name,
    readBy: [msg.userId],
    createdAt: msg.createdAt,
  };
  for (let i = 0; i < 3; i++) {
    const [row] = await db
      .select()
      .from(boards)
      .where(eq(boards.id, HUB_KEY));
    if (!row) {
      const payload = JSON.stringify({
        requests: [],
        ideas: [],
        vault: [],
        expenses: [],
        announcements: [],
        audit: [],
        leaders: {},
        pinnedChats: [],
        notifications: [notice],
      });
      const ins = await db
        .insert(boards)
        .values({ id: HUB_KEY, revision: 1, payload })
        .onConflictDoNothing()
        .returning({ r: boards.revision });
      if (ins.length > 0) return;
      continue;
    }
    const cur = JSON.parse(row.payload) as Record<string, unknown>;
    const list = Array.isArray(cur.notifications) ? cur.notifications : [];
    const payload = JSON.stringify({
      ...cur,
      notifications: [notice, ...list].slice(0, 100),
    });
    const upd = await db
      .update(boards)
      .set({ revision: row.revision + 1, payload })
      .where(and(eq(boards.id, HUB_KEY), eq(boards.revision, row.revision)))
      .returning({ r: boards.revision });
    if (upd.length > 0) return;
  }
}

async function removeChatNotification(msg: StoredChatMessage) {
  const HUB_KEY = "hub-v1";
  const db = getDb();
  for (let i = 0; i < 3; i++) {
    const [row] = await db
      .select()
      .from(boards)
      .where(eq(boards.id, HUB_KEY));
    if (!row) return;
    const cur = JSON.parse(row.payload) as Record<string, unknown>;
    const list = Array.isArray(cur.notifications)
      ? (cur.notifications as {
          chatMessageId?: string;
          createdAt?: string;
          authorName?: string;
          body?: string;
        }[])
      : [];
    const filtered = list.filter(
      (n) =>
        !(
          n.chatMessageId === msg.id ||
          (n.body === msg.text.slice(0, 160) &&
            n.createdAt === msg.createdAt &&
            n.authorName === msg.name)
        ),
    );
    if (filtered.length === list.length) return;
    const payload = JSON.stringify({ ...cur, notifications: filtered });
    const upd = await db
      .update(boards)
      .set({ revision: row.revision + 1, payload })
      .where(and(eq(boards.id, HUB_KEY), eq(boards.revision, row.revision)))
      .returning({ r: boards.revision });
    if (upd.length > 0) return;
  }
}

export async function DELETE(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 2048);
  if (body instanceof Response) return body;
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) return problem(400, "Invalid request.");
  const ctx = await getAccessContext(user.id);
  const denied = authorizeChannel(ctx, parsed.data.channel);
  if (denied) return denied;
  const canMod =
    parsed.data.channel === "team"
      ? canManagePlatform(ctx)
      : canModerateEventChat(ctx, parsed.data.channel.slice("event:".length));
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readChannel(parsed.data.channel);
    const target = cur.messages.find((m) => m.id === parsed.data.id);
    if (!target) return problem(404, "Message not found.");
    if (target.userId !== user.id && !canMod) {
      return problem(403, "You can only delete your own messages.");
    }
    const next = cur.messages.filter((m) => m.id !== parsed.data.id);
    if (await saveChannel(cur.key, cur.revision, next)) {
      await removeChatNotification(target).catch(() => {});
      return reply({
        channel: parsed.data.channel,
        messages: next.map(sanitizeMessage),
      });
    }
  }
  return problem(409, "Chat busy. Please retry.");
}
