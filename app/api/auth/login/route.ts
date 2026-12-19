import { jsonInput, authBudget, throttle, take } from "../../../security.js";
import { getDb } from "../../../../db/index.js";
import { users } from "../../../../db/schema.js";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  PBKDF2_ITERATIONS,
  hashPassword,
  createSession,
  normalizeEmail,
  verifyPassword,
} from "../../../auth.js";

const loginSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address.").max(254),
    password: z.string().min(1, "Enter your password.").max(128),
  })
  .strict();

const reply = (data: unknown, status = 200, cookie?: string) => {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json(data, { status, headers });
};

export async function POST(req: Request) {
  const body = await jsonInput(req);
  if (body instanceof Response) return body;
  if (!(await authBudget(req, "login"))) return throttle();
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Check your details." },
      400,
    );
  }

  const email = normalizeEmail(parsed.data.email);
  if (!(await take("login:email:" + email, 12, 900))) return throttle();
  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      college: users.college,
      team: users.team,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.email, email));

  // Keep the password work comparable even for an unknown email.
  const valid = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ??
      [
        "pbkdf2",
        String(PBKDF2_ITERATIONS),
        "0".repeat(32),
        "0".repeat(64),
      ].join("$"),
  );
  if (!user || !valid) {
    return reply({ error: "Invalid email or password." }, 401);
  }

  if (Number(user.passwordHash.split("$")[1]) < PBKDF2_ITERATIONS) {
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(parsed.data.password) })
      .where(
        and(eq(users.id, user.id), eq(users.passwordHash, user.passwordHash)),
      );
  }
  const cookie = await createSession(user.id, req);
  return reply(
    {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        college: user.college,
        team: user.team,
      },
    },
    200,
    cookie,
  );
}
