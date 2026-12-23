import { z } from "zod";
import { jsonInput, problem } from "../../security.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import {
  canAccessTeamData,
  canManagePlatform,
  canManageTeam,
  getAccessContext,
} from "../../permissions.js";
import { readCache } from "../../sync.js";
import {
  initialCatalog,
  mergeFeed,
  repairCatalog,
  upgrade,
} from "../../catalog.js";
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

const patchMetaSchema = z
  .object({
    owner: z.string().min(1).max(140),
    eventId: z.string().trim().min(1).max(140),
    saved: z.boolean().optional(),
    category: z.string().max(1000).optional(),
    notes: z.string().max(20000).optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.saved !== undefined ||
      d.category !== undefined ||
      d.notes !== undefined,
    "Provide at least one personal field to update.",
  );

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
    events: data.events.map((e) => ({
      ...e,
      saved: false,
      category: "",
      notes: "",
    })),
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

// Merge shared catalog + team directory while preserving personal fields
// (saved, category, notes) from both board.events and board.personalMeta.
function applyShared(
  board: Board,
  shared: SharedWorkspace | null,
  includeTeamMembers: boolean,
): Board {
  const personal = new Map<
    string,
    { saved: boolean; category: string; notes: string }
  >();
  for (const e of board.events) {
    personal.set(e.id, {
      saved: e.saved,
      category: e.category || "",
      notes: e.notes || "",
    });
  }
  if (board.personalMeta) {
    for (const [eid, meta] of Object.entries(board.personalMeta)) {
      const prev = personal.get(eid) || {
        saved: false,
        category: "",
        notes: "",
      };
      personal.set(eid, {
        saved: meta.saved ?? prev.saved,
        category: meta.category ?? prev.category,
        notes: meta.notes ?? prev.notes,
      });
    }
  }

  const baseEvents = shared
    ? shared.events.map((e) => {
        const own = personal.get(e.id);
        return own
          ? { ...e, saved: own.saved, category: own.category, notes: own.notes }
          : { ...e, saved: false, category: "", notes: "" };
      })
    : board.events.map((e) => {
        const own = personal.get(e.id);
        return own
          ? { ...e, saved: own.saved, category: own.category, notes: own.notes }
          : e;
      });

  const muted = shared ? [...shared.muted] : [...board.muted];
  // Repair legacy incomplete workspaces (e.g. 6-event snapshots) without resurrecting muted items.
  const repaired = repairCatalog(
    {
      ...board,
      events: baseEvents,
      members: shared
        ? includeTeamMembers
          ? shared.members.map((m) => ({ ...m }))
          : []
        : includeTeamMembers
          ? board.members
          : [],
      muted,
    },
    muted,
  );
  return repaired;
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

const seenSharedKey = (userId: string) => "seen-shared:" + userId;

async function readSeenShared(
  db: ReturnType<typeof getDb>,
  userId: string,
): Promise<number | undefined> {
  const [row] = await db
    .select({ payload: boards.payload })
    .from(boards)
    .where(eq(boards.id, seenSharedKey(userId)));
  if (!row) return undefined;
  const n = Number(row.payload);
  return Number.isFinite(n) ? n : undefined;
}

async function saveSeenShared(
  db: ReturnType<typeof getDb>,
  userId: string,
  rev: number,
) {
  const id = seenSharedKey(userId);
  const payload = String(rev);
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
  const raw = row
    ? upgrade(JSON.parse(row.payload))
    : {
        ...initialCatalog(),
        profile: { ...initial.profile, name, role, college, email, team },
      };
  const canSeeTeam = canAccessTeamData(ctx);
  const base = applyShared(raw, sharedRes.data, canSeeTeam);
  await saveSeenShared(getDb(), user.id, sharedRes.revision);
  const verificationSummary: Record<
    string,
    {
      eventStatus: string;
      availability: string;
      linkStatus: string;
      conflictCount: number;
      legacy?: boolean;
      updatedAt: string;
    }
  > = {};
  for (const [eid, vr] of Object.entries(cache.verification || {})) {
    verificationSummary[eid] = {
      eventStatus: vr.eventStatus,
      availability: vr.availability,
      linkStatus: vr.linkStatus,
      conflictCount: vr.conflicts.filter((c) => c.status === "UNRESOLVED").length,
      legacy: vr.legacy,
      updatedAt: vr.updatedAt,
    };
  }
  const mergedBoard = mergeFeed(base, cache.events);
  // Ensure personalMeta (saved, category, notes) also applies to newly discovered
  // feed events that were not in the starter/shared catalog yet.
  if (raw.personalMeta) {
    mergedBoard.events = mergedBoard.events.map((ev) => {
      const meta = raw.personalMeta?.[ev.id];
      return meta
        ? {
            ...ev,
            saved: meta.saved ?? ev.saved,
            category: meta.category ?? ev.category,
            notes: meta.notes ?? ev.notes,
          }
        : ev;
    });
  }
  // Apply approved canonical aliases so merged duplicates collapse to one listing on read.
  const activeAliases = cache.aliases || {};
  if (Object.keys(activeAliases).length > 0) {
    const resolveId = (eid: string) => {
      let cur = eid;
      const seen = new Set<string>();
      while (activeAliases[cur] && !seen.has(cur)) {
        seen.add(cur);
        cur = activeAliases[cur];
      }
      return cur;
    };
    const kept = new Set<string>();
    mergedBoard.events = mergedBoard.events.filter((ev) => {
      const canon = resolveId(ev.id);
      if (canon !== ev.id && mergedBoard.events.some((x) => x.id === canon)) {
        return false;
      }
      if (kept.has(canon)) return false;
      kept.add(canon);
      return true;
    });
  }
  return reply({
    owner: user.id,
    accountEmail: email,
    isAdmin: canManagePlatform(ctx),
    isReviewer: ctx.isReviewer,
    isTeamMember: canSeeTeam,
    teamRole: ctx.teamRole,
    revision: row?.revision || 0,
    sharedRevision: sharedRes.revision,
    board: mergedBoard,
    report: cache.report,
    verificationSummary,
  });
}

// Narrowly scoped personal event metadata mutation (bookmarks, categories, notes).
// Never depends on shared-workspace-v1 members or concurrent unrelated updates,
// eliminating false 403 failures when saving bookmarks or personal categories.
export async function PATCH(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const input = await jsonInput(req, 32000);
  if (input instanceof Response) return input;
  const parsed = patchMetaSchema.safeParse(input);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Invalid update." },
      400,
    );
  }
  if (parsed.data.owner !== user.id) {
    return problem(409, "Account changed. Reload before saving.");
  }

  const db = getDb();
  const key = "user:" + user.id;
  const [{ cache }, sharedRes] = await Promise.all([
    readCache(),
    readShared(),
  ]);

  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await db.select().from(boards).where(eq(boards.id, key));
    const current: Board = row
      ? upgrade(JSON.parse(row.payload))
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
    const knownIds = new Set<string>([
      ...initialCatalog().events.map((e) => e.id),
      ...(sharedRes.data?.events || []).map((e) => e.id),
      ...cache.events.map((e) => e.id),
      ...current.events.map((e) => e.id),
      ...current.projects.map((p) => p.eventId),
    ]);
    if (!knownIds.has(parsed.data.eventId)) {
      return problem(404, "Event not found.");
    }

    const existingEvent = current.events.find(
      (e) => e.id === parsed.data.eventId,
    );
    const prevMeta = current.personalMeta?.[parsed.data.eventId] || {};
    const nextEntry = {
      saved:
        parsed.data.saved ?? prevMeta.saved ?? existingEvent?.saved ?? false,
      category:
        parsed.data.category ??
        prevMeta.category ??
        existingEvent?.category ??
        "",
      notes:
        parsed.data.notes ?? prevMeta.notes ?? existingEvent?.notes ?? "",
    };

    const nextBoard: Board = {
      ...current,
      events: existingEvent
        ? current.events.map((e) =>
            e.id === parsed.data.eventId ? { ...e, ...nextEntry } : e,
          )
        : current.events,
      personalMeta: {
        ...(current.personalMeta || {}),
        [parsed.data.eventId]: nextEntry,
      },
    };
    const payload = JSON.stringify(nextBoard);
    if (new TextEncoder().encode(payload).length > 1400000) {
      return problem(413, "Workspace too large.");
    }
    const nextRevision = (row?.revision || 0) + 1;
    const saved = !row
      ? await db
          .insert(boards)
          .values({ id: key, revision: 1, payload })
          .onConflictDoNothing()
          .returning({ r: boards.revision })
      : await db
          .update(boards)
          .set({ revision: nextRevision, payload })
          .where(and(eq(boards.id, key), eq(boards.revision, row.revision)))
          .returning({ r: boards.revision });
    if (saved.length > 0) {
      return reply({
        revision: saved[0].r,
        eventId: parsed.data.eventId,
        ...nextEntry,
      });
    }
  }
  return problem(409, "Workspace busy. Please retry.");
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

  // Check revision mismatch BEFORE shared-field permission checks so stale tabs
  // always receive HTTP 409 Conflict instead of a misleading HTTP 403.
  const currentRevision = existingRow?.revision || 0;
  if (revision !== currentRevision) {
    return reply(
      {
        error:
          "A newer version exists. Reload before saving. Copy unsaved edits first.",
      },
      409,
    );
  }

  const baseline = schema.parse(
    mergeFeed(
      applyShared(
        existingRow ? upgrade(JSON.parse(existingRow.payload)) : initialCatalog(),
        sharedRes.data,
        canSeeTeam,
      ),
      cache.events,
    ),
  );

  const stripPersonal = (ev: (typeof events)[number]) => {
    const { saved: _s, category: _c, notes: _n, ...rest } = ev;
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

  // Sync personalMeta so personal bookmarks/categories/notes survive future shared merges.
  const mergedMeta = { ...(result.data.personalMeta || {}) };
  for (const ev of events) {
    if (ev.saved || ev.category || ev.notes) {
      mergedMeta[ev.id] = {
        saved: ev.saved,
        category: ev.category || "",
        notes: ev.notes || "",
      };
    }
  }

  // Check sharedRevision BEFORE writing personal board so a shared conflict
  // never leaves a partial personal revision bump behind.
  const willTouchShared =
    (canEditCatalog && (!sameEvents || !sameMuted)) ||
    (canEditTeam && !sameMembers);
  // Require explicit sharedRevision on shared writes; never substitute a later read
  // by another tab of the same account.
  const observedSharedRev =
    typeof (input as { sharedRevision?: unknown }).sharedRevision === "number"
      ? (input as { sharedRevision: number }).sharedRevision
      : undefined;

  if (willTouchShared && typeof observedSharedRev !== "number") {
    return reply(
      {
        error:
          "Shared workspace revision is required. Reload before saving shared changes.",
      },
      409,
    );
  }

  // Keep shared members isolated out of personal rows for non-team members.
  const storedPayload: Board = {
    ...result.data,
    members: canSeeTeam ? result.data.members : [],
    personalMeta: Object.keys(mergedMeta).length > 0 ? mergedMeta : undefined,
  };
  const next = {
    revision: revision + 1,
    payload: JSON.stringify(storedPayload),
  };
  if (new TextEncoder().encode(next.payload).length > 1400000)
    return problem(413, "Workspace too large.");

  const txOut = await db.transaction(async (tx) => {
    const [curSharedRow] = await tx
      .select()
      .from(boards)
      .where(eq(boards.id, SHARED_KEY));
    const curSharedRev = curSharedRow?.revision || 0;
    const prevShared: SharedWorkspace | null = curSharedRow
      ? (JSON.parse(curSharedRow.payload) as SharedWorkspace)
      : null;

    if (
      willTouchShared &&
      typeof observedSharedRev === "number" &&
      curSharedRev !== observedSharedRev
    ) {
      return {
        conflict:
          "Shared workspace was updated by another administrator. Reload before saving.",
      };
    }

    const saved =
      revision === 0
        ? await tx
            .insert(boards)
            .values({ id: key, ...next })
            .onConflictDoNothing()
            .returning({ r: boards.revision })
        : await tx
            .update(boards)
            .set(next)
            .where(and(eq(boards.id, key), eq(boards.revision, revision)))
            .returning({ r: boards.revision });

    if (!saved.length) {
      return {
        conflict:
          "A newer version exists. Reload before saving. Copy unsaved edits first.",
      };
    }

    let nextSharedRev = curSharedRev;
    if (willTouchShared) {
      const baseById = new Map(
        baseline.events.map((ev) => [ev.id, stripPersonal(ev)]),
      );
      const nextById = new Map(
        result.data.events.map((ev) => [ev.id, stripPersonal(ev)]),
      );
      const curEvents = (prevShared?.events || baseline.events).slice();
      let mergedEvents = curEvents;
      if (canEditCatalog && !sameEvents) {
        const patches = new Map<string, Record<string, unknown>>();
        const added: typeof result.data.events = [];
        const removed = new Set<string>();
        for (const [eid, nextEv] of nextById) {
          const prevEv = baseById.get(eid);
          if (!prevEv) {
            added.push(result.data.events.find((x) => x.id === eid)!);
            continue;
          }
          const patch: Record<string, unknown> = {};
          for (const k of Object.keys(nextEv) as Array<keyof typeof nextEv>) {
            if (stable(nextEv[k]) !== stable(prevEv[k])) patch[k] = nextEv[k];
          }
          if (Object.keys(patch).length > 0) patches.set(eid, patch);
        }
        for (const eid of baseById.keys()) {
          if (!nextById.has(eid)) removed.add(eid);
        }
        const patchedIds = new Set<string>();
        mergedEvents = curEvents
          .filter((ev) => !removed.has(ev.id))
          .map((ev) => {
            const patch = patches.get(ev.id);
            if (patch) {
              patchedIds.add(ev.id);
              return { ...ev, ...patch } as (typeof result.data.events)[number];
            }
            return ev;
          });
        for (const [eid] of patches) {
          if (!patchedIds.has(eid)) {
            const full = result.data.events.find((x) => x.id === eid);
            if (full) mergedEvents.push(full);
          }
        }
        for (const addEv of added) {
          if (!mergedEvents.some((ev) => ev.id === addEv.id)) {
            mergedEvents.unshift(addEv);
          }
        }
      }
      const updatedSharedPayload = JSON.stringify({
        events: mergedEvents.map((e) => ({
          ...e,
          saved: false,
          category: "",
          notes: "",
        })),
        muted:
          canEditCatalog && !sameMuted
            ? result.data.muted
            : prevShared?.muted || baseline.muted,
        members:
          canEditTeam && !sameMembers
            ? result.data.members
            : prevShared?.members || [],
      });
      const sharedWrite = !curSharedRow
        ? await tx
            .insert(boards)
            .values({
              id: SHARED_KEY,
              revision: 1,
              payload: updatedSharedPayload,
            })
            .onConflictDoNothing()
            .returning({ r: boards.revision })
        : await tx
            .update(boards)
            .set({ revision: curSharedRev + 1, payload: updatedSharedPayload })
            .where(
              and(
                eq(boards.id, SHARED_KEY),
                eq(boards.revision, curSharedRev),
              ),
            )
            .returning({ r: boards.revision });
      if (!sharedWrite.length) {
        throw new Error("SHARED_CONFLICT");
      }
      nextSharedRev = sharedWrite[0].r;
    }
    return { revision: next.revision, sharedRevision: nextSharedRev };
  }).catch((err: unknown) => {
    if (err instanceof Error && err.message === "SHARED_CONFLICT") {
      return {
        conflict:
          "Shared workspace changed concurrently. Reload and retry your edit.",
      };
    }
    throw err;
  });

  if ("conflict" in txOut) {
    return reply({ error: txOut.conflict }, 409);
  }
  await saveSeenShared(db, user.id, txOut.sharedRevision);
  return reply({
    revision: txOut.revision,
    sharedRevision: txOut.sharedRevision,
  });
}
