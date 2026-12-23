import { jsonInput, problem } from "../../security.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import {
  canAccessTeamData,
  canManagePlatform,
  canManageTeam,
  getAccessContext,
} from "../../permissions.js";
import { readCache } from "../../sync.js";
import { upgrade, mergeFeed } from "../../catalog.js";
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { and, eq } from "drizzle-orm";
import { initial, schema, hasDuplicate, invalid } from "../../data.js";
import type { Board } from "../../data.js";

const SHARED_KEY = "shared-workspace-v1";
type SharedWorkspace = {
  events: Board["events"];
  members: Board["members"];
  muted: Board["muted"];
};

async function readShared(): Promise<{
  revision: number;
  data: SharedWorkspace | null;
}> {
  const [row] = await getDb()
    .select()
    .from(boards)
    .where(eq(boards.id, SHARED_KEY));
  if (!row) return { revision: 0, data: null };
  try {
    return {
      revision: row.revision,
      data: JSON.parse(row.payload) as SharedWorkspace,
    };
  } catch {
    return { revision: row.revision, data: null };
  }
}

async function writeShared(data: SharedWorkspace): Promise<boolean> {
  const db = getDb();
  const payload = JSON.stringify({
    events: data.events.map((e) => ({ ...e, saved: false, notes: "" })),
    members: data.members,
    muted: data.muted,
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await db
      .select({ revision: boards.revision })
      .from(boards)
      .where(eq(boards.id, SHARED_KEY));
    if (!existing) {
      const inserted = await db
        .insert(boards)
        .values({ id: SHARED_KEY, revision: 1, payload })
        .onConflictDoNothing()
        .returning({ r: boards.revision });
      if (inserted.length > 0) return true;
      continue;
    }
    const updated = await db
      .update(boards)
      .set({ revision: existing.revision + 1, payload })
      .where(
        and(eq(boards.id, SHARED_KEY), eq(boards.revision, existing.revision)),
      )
      .returning({ r: boards.revision });
    if (updated.length > 0) return true;
  }
  return false;
}

function applyShared(
  board: Board,
  shared: SharedWorkspace | null,
  includeTeamMembers: boolean,
): Board {
  if (!shared) {
    return includeTeamMembers ? board : { ...board, members: [] };
  }
  const personal = new Map(
    board.events.map((e) => [e.id, { saved: e.saved, notes: e.notes }]),
  );
  return {
    ...board,
    events: shared.events.map((e) => {
      const own = personal.get(e.id);
      return own ? { ...e, saved: own.saved, notes: own.notes } : { ...e };
    }),
    // Only authorized active team members receive the shared team directory.
    members: includeTeamMembers ? shared.members.map((m) => ({ ...m })) : [],
    muted: [...shared.muted],
  };
}

const stable = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(obj)
        .sort()
        .filter((k) => obj[k] !== undefined)
        .map((k) => JSON.stringify(k) + ":" + stable(obj[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
};

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const key = "user:" + user.id;
  const [[row], { cache }, sharedRes, ctx] = await Promise.all([
    getDb().select().from(boards).where(eq(boards.id, key)),
    readCache(),
    readShared(),
    getAccessContext(user.id),
  ]);
  const { name, role, college, email, team } = user;
  const raw = upgrade(
    row
      ? JSON.parse(row.payload)
      : {
          ...initial,
          profile: { ...initial.profile, name, role, college, email, team },
        },
  );
  const canSeeTeam = canAccessTeamData(ctx);
  const base = applyShared(raw, sharedRes.data, canSeeTeam);
  return reply({
    owner: user.id,
    accountEmail: email,
    isAdmin: canManagePlatform(ctx),
    isReviewer: ctx.isReviewer,
    isTeamMember: canSeeTeam,
    teamRole: ctx.teamRole,
    revision: row?.revision || 0,
    board: mergeFeed(base, cache.events),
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

  const db = getDb();
  const ctx = await getAccessContext(user.id);
  const canEditCatalog = canManagePlatform(ctx);
  const canEditTeam = canManageTeam(ctx);
  const canSeeTeam = canAccessTeamData(ctx);

  const [[existingRow], { cache }, sharedRes] = await Promise.all([
    db.select().from(boards).where(eq(boards.id, key)),
    readCache(),
    readShared(),
  ]);
  const baseline = schema.parse(
    mergeFeed(
      applyShared(
        upgrade(existingRow ? JSON.parse(existingRow.payload) : initial),
        sharedRes.data,
        canSeeTeam,
      ),
      cache.events,
    ),
  );

  const stripPersonal = (ev: (typeof events)[number]) => {
    const { saved: _s, notes: _n, ...rest } = ev;
    return rest;
  };
  const sameEvents =
    events.length === baseline.events.length &&
    events.every(
      (ev, idx) =>
        stable(stripPersonal(ev)) ===
        stable(stripPersonal(baseline.events[idx])),
    );
  const sameMembers =
    stable(result.data.members) === stable(baseline.members);
  const sameMuted = stable(result.data.muted) === stable(baseline.muted);

  if (!canEditCatalog && (!sameEvents || !sameMuted)) {
    return problem(
      403,
      "Only a platform administrator can edit shared event listings.",
    );
  }
  if (!canEditTeam && !sameMembers) {
    return problem(
      403,
      "Only the team owner or administrator can manage the team directory.",
    );
  }

  // Keep shared members isolated out of personal rows for non-team members.
  const storedPayload = canSeeTeam
    ? result.data
    : { ...result.data, members: [] };
  const next = {
    revision: revision + 1,
    payload: JSON.stringify(storedPayload),
  };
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

  if (!saved.length) {
    return reply(
      {
        error:
          "A newer version exists. Reload before saving. Copy unsaved edits first.",
      },
      409,
    );
  }

  if (canEditCatalog || canEditTeam) {
    const prevShared = sharedRes.data;
    const updatedShared: SharedWorkspace = {
      events: canEditCatalog
        ? result.data.events
        : prevShared?.events || baseline.events,
      muted: canEditCatalog
        ? result.data.muted
        : prevShared?.muted || baseline.muted,
      members: canEditTeam
        ? result.data.members
        : prevShared?.members || [],
    };
    const sharedSaved = await writeShared(updatedShared);
    if (!sharedSaved) {
      return reply(
        {
          error:
            "Personal board saved, but shared workspace update conflicted. Reload and retry.",
        },
        409,
      );
    }
  }

  return reply({ revision: next.revision });
}
