import { jsonInput, authBudget, throttle } from "../../../security.js";
import { getDb } from "../../../../db/index.js";
import { boards, users } from "../../../../db/schema.js";
import { and, eq } from "drizzle-orm";
import { initial } from "../../../data.js";
import type { Board } from "../../../data.js";

import { z } from "zod";
import { createSession, hashPassword, normalizeEmail } from "../../../auth.js";

const registerSchema = z
  .object({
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
      .min(8, "Password must be at least 8 characters.")
      .max(128, "Password is too long.")
      .refine(
        (s) => /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s),
        "Password needs an uppercase letter, a lowercase letter, and a number.",
      ),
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

  // Automatically add newly registered user to the shared Manage team directory
  // (deduplicated by email, preserving existing events/muted/members).
  const SHARED_KEY = "shared-workspace-v1";
  const newMember = {
    id,
    name,
    role: role || "Member",
    email,
    college,
    availability: "Available" as const,
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await db
      .select()
      .from(boards)
      .where(eq(boards.id, SHARED_KEY));
    if (!row) {
      const payload = JSON.stringify({
        events: initial.events.map((e) => ({ ...e, saved: false, notes: "" })),
        members: [newMember],
        muted: [],
      });
      const inserted = await db
        .insert(boards)
        .values({ id: SHARED_KEY, revision: 1, payload })
        .onConflictDoNothing()
        .returning({ r: boards.revision });
      if (inserted.length > 0) break;
      continue;
    }
    const cur = JSON.parse(row.payload) as {
      events: Board["events"];
      members: Board["members"];
      muted: Board["muted"];
    };
    const exists = cur.members.some(
      (m) => m.email.trim().toLowerCase() === email,
    );
    if (exists) break;
    const payload = JSON.stringify({
      events: cur.events,
      members: [...cur.members, newMember],
      muted: cur.muted,
    });
    const updated = await db
      .update(boards)
      .set({ revision: row.revision + 1, payload })
      .where(and(eq(boards.id, SHARED_KEY), eq(boards.revision, row.revision)))
      .returning({ r: boards.revision });
    if (updated.length > 0) break;
  }

  const cookie = await createSession(id, req);
  return reply({ user: { id, email, name, role, college, team } }, 201, cookie);
}
