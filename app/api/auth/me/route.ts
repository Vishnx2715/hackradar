import { getSessionUser, unauthorizedResponse } from "../../../auth.js";
import { isAdminEmail } from "../../../security.js";

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  return Response.json(
    { user, isAdmin: isAdminEmail(user.email) },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
