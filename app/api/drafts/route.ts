import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { jsonInput, problem, take } from "../../security.js";

const DRAFT_SCOPES = ["project", "task", "note", "profile", "event"] as const;
const MAX_DRAFT_BYTES = 200_000;
const DRAFT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days server-side retention
const FORBIDDEN_KEYS =
  /(?:password|passwordhash|password_hash|token|secret|invite|cookie|session|credential)/i;

const draftKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(140)
  .regex(/^[A-Za-z0-9_:-]+$/, "Invalid draft key.");

const putDraftSchema = z
  .object({
    scope: z.enum(DRAFT_SCOPES),
    key: draftKeySchema,
    data: z.record(z.string().max(100), z.unknown()),
  })
  .strict();

const deleteDraftSchema = z
  .object({
    scope: z.enum(DRAFT_SCOPES).optional(),
    key: draftKeySchema.optional(),
    clearAll: z.boolean().optional(),
  })
  .strict();

type DraftEntry = {
  scope: (typeof DRAFT_SCOPES)[number];
  key: string;
  data: Record<string, unknown>;
  updatedAt: string;
};

type DraftStore = Record<string, DraftEntry>;

function hasForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || !value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((v) => hasForbiddenKey(v, depth + 1));
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.test(k)) return true;
    if (hasForbiddenKey(v, depth + 1)) return true;
  }
  return false;
}

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function readDrafts(userId: string) {
  const id = "draft:" + userId;
  const [row] = await getDb().select().from(boards).where(eq(boards.id, id));
  if (!row) return { id, revision: 0, drafts: {} as DraftStore };
  try {
    const parsed = JSON.parse(row.payload) as DraftStore;
    return {
      id,
      revision: row.revision,
      drafts: parsed && typeof parsed === "object" ? parsed : {},
    };
  } catch {
    return { id, revision: row.revision, drafts: {} as DraftStore };
  }
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const { drafts } = await readDrafts(user.id);
  const cutoff = Date.now() - DRAFT_RETENTION_MS;
  const active: DraftStore = {};
  for (const [k, v] of Object.entries(drafts)) {
    const ts = Date.parse(v.updatedAt);
    if (!Number.isFinite(ts) || ts >= cutoff) active[k] = v;
  }
  return reply({ drafts: active });
}

export async function PUT(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, MAX_DRAFT_BYTES);
  if (body instanceof Response) return body;
  const parsed = putDraftSchema.safeParse(body);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Invalid draft payload." },
      400,
    );
  }
  if (hasForbiddenKey(parsed.data.data)) {
    return problem(400, "Drafts must not contain passwords, tokens, or secrets.");
  }
  if (!(await take("draft:" + user.id, 60, 60))) {
    return problem(429, "Too many draft saves. Please slow down.");
  }

  const db = getDb();
  const entryId = `${parsed.data.scope}:${parsed.data.key}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readDrafts(user.id);
    const cutoff = Date.now() - DRAFT_RETENTION_MS;
    const pruned: DraftStore = {};
    for (const [k, v] of Object.entries(cur.drafts)) {
      const ts = Date.parse(v.updatedAt);
      if (!Number.isFinite(ts) || ts >= cutoff) pruned[k] = v;
    }
    const next: DraftStore = {
      ...pruned,
      [entryId]: {
        scope: parsed.data.scope,
        key: parsed.data.key,
        data: parsed.data.data,
        updatedAt: new Date().toISOString(),
      },
    };
    const payload = JSON.stringify(next);
    if (new TextEncoder().encode(payload).length > MAX_DRAFT_BYTES) {
      return problem(413, "Draft storage limit reached.");
    }
    const saved =
      cur.revision === 0
        ? await db
            .insert(boards)
            .values({ id: cur.id, revision: 1, payload })
            .onConflictDoNothing()
            .returning({ r: boards.revision })
        : await db
            .update(boards)
            .set({ revision: cur.revision + 1, payload })
            .where(
              and(eq(boards.id, cur.id), eq(boards.revision, cur.revision)),
            )
            .returning({ r: boards.revision });
    if (saved.length > 0) {
      return reply({ ok: true, id: entryId, draft: next[entryId] });
    }
  }
  return problem(409, "Draft update conflicted. Please retry.");
}

export async function DELETE(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 4096);
  if (body instanceof Response) return body;
  const parsed = deleteDraftSchema.safeParse(body);
  if (!parsed.success) return problem(400, "Invalid delete request.");

  const db = getDb();
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readDrafts(user.id);
    if (cur.revision === 0) return reply({ ok: true });
    let next: DraftStore;
    if (parsed.data.clearAll) {
      next = {};
    } else if (parsed.data.scope && parsed.data.key) {
      next = { ...cur.drafts };
      delete next[`${parsed.data.scope}:${parsed.data.key}`];
    } else {
      return problem(400, "Specify scope and key or clearAll: true.");
    }
    const payload = JSON.stringify(next);
    const saved = await db
      .update(boards)
      .set({ revision: cur.revision + 1, payload })
      .where(and(eq(boards.id, cur.id), eq(boards.revision, cur.revision)))
      .returning({ r: boards.revision });
    if (saved.length > 0) return reply({ ok: true });
  }
  return problem(409, "Draft delete conflicted. Please retry.");
}
