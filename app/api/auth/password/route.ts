import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../db/index.js";
import { sessions, users } from "../../../../db/schema.js";
import {
  createSession,
  getSessionUser,
  hashPassword,
  unauthorizedResponse,
  verifyPassword,
} from "../../../auth.js";
import { jsonInput, problem, take, throttle } from "../../../security.js";

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password.").max(128),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters.")
      .max(128, "Password is too long.")
      .refine(
        (s) => /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s),
        "Password needs an uppercase letter, a lowercase letter, and a number.",
      ),
  })
  .strict();

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req);
  if (body instanceof Response) return body;
  if (!(await take("pw:" + user.id, 10, 900))) return throttle();
  const parsed = passwordSchema.safeParse(body);
  if (!parsed.success) {
    return problem(
      400,
      parsed.error.issues[0]?.message || "Check your password fields.",
    );
  }
  const db = getDb();
  const [row] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id));
  if (
    !row ||
    !(await verifyPassword(parsed.data.currentPassword, row.passwordHash))
  ) {
    return problem(401, "Current password is incorrect.");
  }
  const nextHash = await hashPassword(parsed.data.newPassword);
  await db
    .update(users)
    .set({ passwordHash: nextHash })
    .where(eq(users.id, user.id));
  // Revoke all old sessions, then issue a fresh one for this device.
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  const cookie = await createSession(user.id, req);
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: { "Cache-Control": "no-store", "Set-Cookie": cookie },
    },
  );
}
