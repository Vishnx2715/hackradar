import {
  jsonInput,
  authBudget,
  throttle,
  inviteAccepted,
} from "../../../security.js";
import { getDb } from "../../../../db/index.js";
import { users } from "../../../../db/schema.js";

import { z } from "zod";
import { createSession, hashPassword, normalizeEmail } from "../../../auth.js";

const registerSchema = z
  .object({
    invite: z.string().max(128),
    name: z
      .string()
      .trim()
      .min(2, "Enter your full name.")
      .max(100, "Name is too long."),
    email: z.string().trim().email("Enter a valid email address.").max(254),
    role: z
      .string()
      .trim()
      .max(80, "Role is too long.")
      .refine(
        (v) => !/^(?:admin|administrator|superadmin|reviewer|root)$/i.test(v),
        "Use your project role.",
      )
      .optional()
      .default(""),
    college: z
      .string()
      .trim()
      .max(140, "College / organization is too long.")
      .optional()
      .default(""),
    team: z
      .string()
      .trim()
      .max(80, "Team name is too long.")
      .optional()
      .default(""),
    password: z
      .string()
      .min(15, "Password must be at least 15 characters.")
      .refine(
        (s) => s.trim().length >= 15,
        "Use at least 15 characters excluding outer spaces.",
      )
      .max(128, "Password is too long."),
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
  if (!(await authBudget(req, "join"))) return throttle();
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Check your details." },
      400,
    );
  }

  const email = normalizeEmail(parsed.data.email);
  const { name, role, college, team, password } = parsed.data;
  const db = getDb();
  if (!(await inviteAccepted(parsed.data.invite))) {
    return reply(
      { error: "Valid invitation required. Ask the workspace operator." },
      403,
    );
  }
  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  const createdAt = new Date().toISOString();

  const [created] = await db
    .insert(users)
    .values({
      id,
      email,
      name,
      role,
      college,
      team,
      passwordHash,
      createdAt,
    })
    .onConflictDoNothing()
    .returning({ id: users.id });
  if (!created)
    return reply({ error: "Unable to register. Try signing in." }, 409);

  const cookie = await createSession(id, req);
  return reply({ user: { id, email, name, role, college, team } }, 201, cookie);
}
