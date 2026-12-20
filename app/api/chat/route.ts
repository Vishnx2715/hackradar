import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { isAdminEmail, jsonInput, problem, take } from "../../security.js";

export type ChatMessage = {
  id: string;
  userId: string;
  name: string;
  email: string;
  isAdmin: boolean;
  text: string;
  createdAt: string;
};

const MAX_MESSAGES = 300;
const CHANNEL_RE = /^(?:team|event:[A-Za-z0-9_-]{1,140})$/;

const postSchema = z
  .object({
    channel: z.string().regex(CHANNEL_RE, "Invalid chat channel."),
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

async function readChannel(channel: string) {
  const key = "chat:" + channel;
  const [row] = await getDb().select().from(boards).where(eq(boards.id, key));
  if (!row) return { key, revision: 0, messages: [] as ChatMessage[] };
  try {
    const parsed = JSON.parse(row.payload) as { messages?: ChatMessage[] };
    return {
      key,
      revision: row.revision,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { key, revision: row.revision, messages: [] as ChatMessage[] };
  }
}

async function saveChannel(
  key: string,
  revision: number,
  messages: ChatMessage[],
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
  const data = await readChannel(channel);
  return reply({
    channel,
    messages: data.messages,
    currentUserId: user.id,
    isAdmin: isAdminEmail(user.email),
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
  if (!(await take("chat:" + user.id, 30, 60))) {
    return problem(429, "Slow down — too many messages in a minute.");
  }
  const msg: ChatMessage = {
    id: crypto.randomUUID(),
    userId: user.id,
    name: user.name || user.email.split("@")[0] || "Member",
    email: user.email,
    isAdmin: isAdminEmail(user.email),
    text: parsed.data.text,
    createdAt: new Date().toISOString(),
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readChannel(parsed.data.channel);
    const next = [...cur.messages, msg].slice(-MAX_MESSAGES);
    if (await saveChannel(cur.key, cur.revision, next)) {
      return reply(
        {
          channel: parsed.data.channel,
          message: msg,
          messages: next,
        },
        201,
      );
    }
  }
  return problem(409, "Chat busy. Please retry sending.");
}

export async function DELETE(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 2048);
  if (body instanceof Response) return body;
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) return problem(400, "Invalid request.");
  const admin = isAdminEmail(user.email);
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readChannel(parsed.data.channel);
    const target = cur.messages.find((m) => m.id === parsed.data.id);
    if (!target) return problem(404, "Message not found.");
    if (target.userId !== user.id && !admin) {
      return problem(403, "You can only delete your own messages.");
    }
    const next = cur.messages.filter((m) => m.id !== parsed.data.id);
    if (await saveChannel(cur.key, cur.revision, next)) {
      return reply({ channel: parsed.data.channel, messages: next });
    }
  }
  return problem(409, "Chat busy. Please retry.");
}
