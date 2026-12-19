import { jsonInput, problem } from "../../security.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { readCache } from "../../sync.js";
import { upgrade, mergeFeed } from "../../catalog.js";
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { and, eq } from "drizzle-orm";
import { initial, schema, hasDuplicate, invalid } from "../../data.js";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const key = "user:" + user.id;
  const [row] = await getDb().select().from(boards).where(eq(boards.id, key));
  const { cache } = await readCache();
  const { name, role, college, email, team } = user;
  const board = upgrade(
    row
      ? JSON.parse(row.payload)
      : { ...initial, profile: { name, role, college, email, team } },
  );
  return reply({
    owner: user.id,
    accountEmail: email,
    revision: row?.revision || 0,
    board: mergeFeed(board, cache.events),
    report: cache.report,
  });
}
export async function PUT(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const key = "user:" + user.id;
  const input = await jsonInput(req, 1400000);
  if (input instanceof Response) return input;
  // Prevent an old tab writing its previous workspace after an account switch.
  if (input.owner !== user.id)
    return problem(409, "Account changed. Reload before saving.");
  const { revision, board } = input;
  if (
    typeof revision !== "number" ||
    revision < 0 ||
    revision >= Number.MAX_SAFE_INTEGER
  )
    return problem(400, "Invalid revision.");
  const result = schema.safeParse(board);
  if (!result.success || !Number.isSafeInteger(revision))
    return reply(
      { error: "Check required fields, links and text lengths." },
      400,
    );
  const { events, projects } = result.data;
  const ids = new Set(events.map((e) => e.id));
  if (
    ids.size !== events.length ||
    events.some((e) => invalid(e)) ||
    hasDuplicate(events) ||
    new Set(result.data.members.map((m) => m.id)).size !==
      result.data.members.length ||
    projects.some(
      (p) =>
        !ids.has(p.eventId) ||
        new Set(p.members.map((m) => m.id)).size !== p.members.length ||
        new Set(p.tasks.map((t) => t.id)).size !== p.tasks.length,
    ) ||
    new Set(projects.map((p) => p.eventId)).size !== projects.length
  )
    return reply(
      { error: "Check for duplicates, invalid dates or missing events." },
      400,
    );
  const db = getDb(),
    next = { revision: revision + 1, payload: JSON.stringify(result.data) };
  if (new TextEncoder().encode(next.payload).length > 1400000)
    return problem(413, "Workspace too large.");
  const saved =
    revision === 0
      ? await db
          .insert(boards)
          .values({ id: key, ...next })
          .onConflictDoNothing()
          .returning({ r: boards.revision })
      : await db
          .update(boards)
          .set(next)
          .where(and(eq(boards.id, key), eq(boards.revision, revision)))
          .returning({ r: boards.revision });
  return saved.length
    ? reply({ revision: next.revision })
    : reply(
        {
          error:
            "A newer version exists. Reload before saving. Copy unsaved edits first.",
        },
        409,
      );
}
