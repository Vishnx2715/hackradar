import { getDb } from "../db/index.js";
import { sessions, users } from "../db/schema.js";
import { eq, lt } from "drizzle-orm";

export const SESSION_COOKIE = "hackradar_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    HASH_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derived)}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < 10_000 ||
    iterations > PBKDF2_ITERATIONS
  )
    return false;
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (
    !/^[0-9a-f]+$/i.test(saltHex) ||
    !/^[0-9a-f]+$/i.test(expectedHex) ||
    saltHex.length % 2 !== 0 ||
    expectedHex.length % 2 !== 0
  ) {
    return false;
  }
  const actual = await deriveKey(password, fromHex(saltHex), iterations);
  return constantTimeEqual(actual, fromHex(expectedHex));
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return toHex(new Uint8Array(digest));
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const value = part.slice(idx + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : "";
    }
  }
  return "";
}

function isSecureRequest(request: Request): boolean {
  const url = new URL(request.url);
  return (
    url.protocol === "https:" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

export function sessionCookieHeader(
  token: string,
  request: Request,
  maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000),
): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(request)) parts.push("Secure");
  return parts.join("; ");
}

export async function createSession(
  userId: string,
  request: Request,
): Promise<string> {
  const rawToken = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await hashToken(rawToken);
  const now = Date.now();
  const db = getDb();
  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt: now + SESSION_TTL_MS,
    createdAt: new Date(now).toISOString(),
  });
  return sessionCookieHeader(rawToken, request);
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  college: string;
  team: string;
};

export async function getSessionUser(
  request: Request,
): Promise<SessionUser | null> {
  const rawToken = readCookie(request, SESSION_COOKIE);
  if (!rawToken) return null;
  const tokenHash = await hashToken(rawToken);
  const db = getDb();
  const now = Date.now();
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      college: users.college,
      team: users.team,
      expiresAt: sessions.expiresAt,
      issuedAt: sessions.createdAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.tokenHash, tokenHash));
  const row = rows[0];
  if (!row) return null;
  if (
    row.expiresAt <= now ||
    !Number.isFinite(Date.parse(row.issuedAt)) ||
    Date.parse(row.issuedAt) + SESSION_TTL_MS <= now
  ) {
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    college: row.college,
    team: row.team,
  };
}

export async function deleteSession(request: Request): Promise<string> {
  const rawToken = readCookie(request, SESSION_COOKIE);
  if (rawToken) {
    const tokenHash = await hashToken(rawToken);
    const db = getDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    await db.delete(sessions).where(lt(sessions.expiresAt, Date.now()));
  }
  return sessionCookieHeader("", request, 0);
}

export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "Please sign in to access your workspace." },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
