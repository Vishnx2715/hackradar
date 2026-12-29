import crypto from "node:crypto";
import { z } from "zod";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { jsonInput, problem, requireReviewer } from "../../security.js";
import { readCache, writeCache } from "../../sync.js";
import { blank, nowIST } from "../../data.js";
import {
  inferThemes,
  isDuplicateSubmission,
  validateSubmittedUrl,
  type SubmittedOpportunity,
} from "../../discovery.js";
import { getAccessContext, canManagePlatform } from "../../permissions.js";

const submitSchema = z.object({
  url: z.string().trim().min(8).max(1000),
  title: z.string().trim().max(140).optional(),
  note: z.string().trim().max(500).optional(),
});

const reviewActionSchema = z.object({
  id: z.string().min(1).max(120),
  action: z.enum(["approve", "reject"]),
});

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const ctx = await getAccessContext(user.id);
  const canSeeAll = canManagePlatform(ctx) || ctx.isReviewer;
  const { cache } = await readCache();
  const list = (cache.submissions || []).filter(
    (s) => canSeeAll || s.submittedBy === user.id,
  );
  return reply({
    submissions: list,
    canReview: canSeeAll,
    pendingCount: list.filter((s) => s.status === "PENDING_REVIEW").length,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 4000);
  if (body instanceof Response) return body;
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return problem(400, parsed.error.issues[0]?.message || "Invalid submission.");
  }
  const urlCheck = validateSubmittedUrl(parsed.data.url);
  if (!urlCheck.ok) {
    return problem(400, urlCheck.error);
  }
  const { revision, cache } = await readCache();
  const existingSubs = cache.submissions || [];
  if (
    isDuplicateSubmission(
      urlCheck.canonicalUrl,
      cache.events,
      cache.pending || [],
      existingSubs,
    )
  ) {
    return problem(409, "This event URL is already in HackRadar or pending review.");
  }
  const now = nowIST();
  const submission: SubmittedOpportunity = {
    id: `sub-${crypto.randomUUID().slice(0, 12)}`,
    url: urlCheck.url,
    canonicalUrl: urlCheck.canonicalUrl,
    title: parsed.data.title || undefined,
    sourceType: urlCheck.sourceType,
    submittedBy: user.id,
    submittedAt: now,
    status: "PENDING_REVIEW",
    note: parsed.data.note || undefined,
  };
  const pendingEntry = {
    ...blank,
    id: submission.id,
    name: parsed.data.title || new URL(urlCheck.url).hostname.replace(/^www\./, ""),
    link: urlCheck.url,
    source: urlCheck.url,
    officialUrl: urlCheck.sourceType === "social_post" ? "" : urlCheck.url,
    providerId: "manual_submission",
    registration: "Unknown" as const,
    mode: "Unknown" as const,
    themes: inferThemes(`${parsed.data.title || ""} ${parsed.data.note || ""}`),
    verified: false,
    verificationStatus: "PENDING_REVIEW" as const,
    discoveredAt: now,
  };
  const next = {
    ...cache,
    submissions: [submission, ...existingSubs].slice(0, 200),
    pending: [pendingEntry, ...(cache.pending || [])].slice(0, 120),
  };
  if (!(await writeCache(revision, next))) {
    return problem(409, "Feed changed concurrently. Please retry your submission.");
  }
  return reply(
    {
      submission: {
        id: submission.id,
        url: submission.url,
        sourceType: submission.sourceType,
        status: submission.status,
        submittedAt: submission.submittedAt,
      },
    },
    201,
  );
}

export async function PATCH(req: Request) {
  const denied = await requireReviewer(req);
  if (denied) return denied;
  const body = await jsonInput(req, 1000);
  if (body instanceof Response) return body;
  const parsed = reviewActionSchema.safeParse(body);
  if (!parsed.success) {
    return problem(400, "Invalid review action.");
  }
  const { revision, cache } = await readCache();
  const subs = [...(cache.submissions || [])];
  const idx = subs.findIndex((s) => s.id === parsed.data.id);
  if (idx < 0) return problem(404, "Submission not found.");
  const nextStatus = parsed.data.action === "approve" ? "APPROVED" : "REJECTED";
  subs[idx] = { ...subs[idx], status: nextStatus };
  const nextPending = (cache.pending || []).filter((p) => p.id !== parsed.data.id);
  const next = { ...cache, submissions: subs, pending: nextPending };
  if (!(await writeCache(revision, next))) {
    return problem(409, "Feed changed concurrently. Please retry.");
  }
  return reply({ id: parsed.data.id, status: nextStatus });
}
