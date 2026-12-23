import { limitedText } from "./body.js";

import { getDb } from "../db/index.js";
import { rateLimits } from "../db/schema.js";
import { sql, lt } from "drizzle-orm";
import { getSessionUser, hashToken, unauthorizedResponse } from "./auth.js";
import { canReviewCatalog, getAccessContext } from "./permissions.js";

export type RegistrationPolicy = "invite" | "open" | "disabled";

export function registrationPolicy(): RegistrationPolicy {
  const raw = process.env.REGISTRATION_POLICY?.trim().toLowerCase();
  if (raw === "open" || raw === "disabled" || raw === "invite") return raw;
  // Safe private-deployment default when unset or unrecognized.
  return "invite";
}

export async function inviteAccepted(candidate: string) {
  const expected = process.env.SIGNUP_INVITE;
  if (!expected || expected.length < 24 || expected.length > 128) return false;
  const [a, b] = await Promise.all([hashToken(candidate), hashToken(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

export function problem(status: number, error: string) {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function sameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (site && site !== "same-origin") return false;
  if (origin !== null) return origin === new URL(request.url).origin;
  // Non-browser clients must explicitly opt in. No cross-origin CORS grants.
  return site === "same-origin" || request.headers.get("x-hackradar") === "1";
}

export async function jsonInput(request: Request, limit = 4096) {
  if (!sameOrigin(request))
    return problem(403, "Same-origin request required.");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return problem(415, "JSON required.");
  if (Number(request.headers.get("content-length")) > limit)
    return problem(413, "Request too large.");
  try {
    const text = await limitedText(request.body, limit);
    if (text === null) return problem(413, "Request too large.");
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    return data as Record<string, unknown>;
  } catch {
    return problem(400, "Invalid JSON object.");
  }
}

// One conditional UPSERT per bucket, including concurrent requests to different isolates.
export async function take(key: string, count: number, seconds: number) {
  const now = Date.now(),
    expiresAt = now + seconds * 1000;
  const bucket = await hashToken(key);
  const [row] = await getDb()
    .insert(rateLimits)
    .values({ bucket, hits: 1, expiresAt })
    .onConflictDoUpdate({
      target: rateLimits.bucket,
      set: {
        hits: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN 1 ELSE ${rateLimits.hits} + 1 END`,
        expiresAt: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN ${expiresAt} ELSE ${rateLimits.expiresAt} END`,
      },
      setWhere: sql`${rateLimits.expiresAt} <= ${now} OR ${rateLimits.hits} < ${count}`,
    })
    .returning({ hits: rateLimits.hits });
  return !!row;
}

export function throttle() {
  return Response.json(
    { error: "Too many attempts. Try again in 15 minutes." },
    {
      status: 429,
      headers: { "Retry-After": "900", "Cache-Control": "no-store" },
    },
  );
}

export async function authBudget(request: Request, type: "login" | "join") {
  const ip = process.env.VERCEL
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown"
    : "local";
  return take(type + ":ip:" + ip, type === "login" ? 40 : 12, 900);
}

export async function requireReviewer(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return unauthorizedResponse();
  const ctx = await getAccessContext(user.id);
  return canReviewCatalog(ctx)
    ? null
    : problem(403, "Reviewer access required.");
}

export async function cleanup() {
  const { sessions } = await import("../db/schema.js");
  const db = getDb();
  await db.delete(rateLimits).where(lt(rateLimits.expiresAt, Date.now()));
  await db.delete(sessions).where(lt(sessions.expiresAt, Date.now()));
}
