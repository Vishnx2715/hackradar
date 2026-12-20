import { eq } from "drizzle-orm";
import { getDb } from "../../../../db/index.js";
import { sessions } from "../../../../db/schema.js";
import {
  getSessionUser,
  sessionCookieHeader,
  unauthorizedResponse,
} from "../../../auth.js";
import { sameOrigin, problem } from "../../../security.js";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return problem(403, "Same-origin request required.");
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  await getDb().delete(sessions).where(eq(sessions.userId, user.id));
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": sessionCookieHeader("", req, 0),
      },
    },
  );
}
