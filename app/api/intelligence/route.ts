import { z } from "zod";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { jsonInput, problem, requireReviewer } from "../../security.js";
import { readCache, writeCache } from "../../sync.js";
import { nowIST } from "../../data.js";
import {
  buildMergeRecord,
  resolveCanonicalId,
  reverseMerge,
  scoreMatch,
} from "../../deduplication.js";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approveMerge"),
    canonicalEventId: z.string().min(1).max(140),
    mergedEventId: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("rejectDuplicate"),
    reviewId: z.string().min(1).max(200),
  }),
  z.object({
    action: z.literal("confirmDistinct"),
    eventA: z.string().min(1).max(140),
    eventB: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("reverseMerge"),
    mergeId: z.string().min(1).max(200),
  }),
]);

import { getAccessContext, canManagePlatform } from "../../permissions.js";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const ctx = await getAccessContext(user.id);
  const canSeeInternal = canManagePlatform(ctx) || ctx.isReviewer;
  const { revision, cache } = await readCache();
  const merges = (cache.merges || []).map((m) =>
    canSeeInternal ? m : { ...m, reviewer: undefined },
  );
  return reply({
    revision,
    aliases: cache.aliases || {},
    merges,
    duplicateQueue: canSeeInternal ? cache.duplicateQueue || [] : [],
    blockedPairs: canSeeInternal ? cache.blockedPairs || [] : [],
    changes: cache.changes || [],
  });
}

export async function POST(req: Request) {
  const denied = await requireReviewer(req);
  if (denied) return denied;
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const input = await jsonInput(req, 8000);
  if (input instanceof Response) return input;
  const parsed = actionSchema.safeParse(input);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Invalid intelligence action." },
      400,
    );
  }

  const { revision, cache } = await readCache();
  const now = nowIST();
  const aliases = { ...(cache.aliases || {}) };
  const merges = [...(cache.merges || [])];
  const duplicateQueue = [...(cache.duplicateQueue || [])];
  const blockedPairs = new Set(cache.blockedPairs || []);
  const act = parsed.data;

  if (act.action === "approveMerge") {
    if (act.canonicalEventId === act.mergedEventId) {
      return problem(400, "Cannot merge an event with itself.");
    }
    const targetCanonical = resolveCanonicalId(act.canonicalEventId, aliases);
    if (targetCanonical === act.mergedEventId) {
      return problem(400, "Merge would create an alias cycle.");
    }
    const evA = cache.events.find((e) => e.id === targetCanonical);
    const evB = cache.events.find((e) => e.id === act.mergedEventId);
    const evaluation =
      evA && evB
        ? scoreMatch(evA, evB, { blockedPairs })
        : {
            score: 100,
            decision: "HIGH_CONFIDENCE_MATCH" as const,
            matchingSignals: ["Authorized reviewer approved merge"],
            conflictingSignals: [],
            hardConflict: false,
            automaticMergeAllowed: false,
          };
    const rec = buildMergeRecord({
      canonicalEventId: targetCanonical,
      mergedEventIds: [act.mergedEventId],
      sourceUrls: [evA?.link || "", evB?.link || ""],
      method: "manual",
      evaluation,
      now,
      reviewer: user.id,
    });
    aliases[act.mergedEventId] = targetCanonical;
    merges.unshift(rec);
    const pairKey = [targetCanonical, act.mergedEventId].sort().join("::");
    for (let i = 0; i < duplicateQueue.length; i++) {
      if (
        [duplicateQueue[i].candidateEventId, duplicateQueue[i].matchedEventId]
          .sort()
          .join("::") === pairKey
      ) {
        duplicateQueue[i] = { ...duplicateQueue[i], status: "APPROVED_MERGE" };
      }
    }
  } else if (act.action === "rejectDuplicate") {
    const idx = duplicateQueue.findIndex((q) => q.id === act.reviewId);
    if (idx === -1) return problem(404, "Duplicate review item not found.");
    duplicateQueue[idx] = { ...duplicateQueue[idx], status: "REJECTED" };
  } else if (act.action === "confirmDistinct") {
    const pairKey = [act.eventA, act.eventB].sort().join("::");
    blockedPairs.add(pairKey);
    for (let i = 0; i < duplicateQueue.length; i++) {
      if (
        [duplicateQueue[i].candidateEventId, duplicateQueue[i].matchedEventId]
          .sort()
          .join("::") === pairKey
      ) {
        duplicateQueue[i] = { ...duplicateQueue[i], status: "CONFIRMED_DISTINCT" };
      }
    }
  } else if (act.action === "reverseMerge") {
    const idx = merges.findIndex((m) => m.mergeId === act.mergeId);
    if (idx === -1) return problem(404, "Merge record not found.");
    if (merges[idx].reversed) return problem(409, "Merge already reversed.");
    const undone = reverseMerge(merges[idx], aliases, blockedPairs, now);
    merges[idx] = undone.record;
    for (const k of Object.keys(aliases)) delete aliases[k];
    Object.assign(aliases, undone.aliases);
    blockedPairs.clear();
    for (const bp of undone.blockedPairs) blockedPairs.add(bp);
  }

  const next = {
    ...cache,
    aliases,
    merges: merges.slice(0, 100),
    duplicateQueue: duplicateQueue.slice(0, 100),
    blockedPairs: [...blockedPairs].slice(0, 200),
  };
  if (!(await writeCache(revision, next))) {
    return problem(409, "Feed changed during operation. Please retry.");
  }
  return reply({
    ok: true,
    revision: revision + 1,
    aliases: next.aliases,
    merges: next.merges,
    duplicateQueue: next.duplicateQueue,
    blockedPairs: next.blockedPairs,
  });
}
