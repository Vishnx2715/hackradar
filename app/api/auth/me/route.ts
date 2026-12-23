import { getSessionUser, unauthorizedResponse } from "../../../auth.js";
import { getAccessContext } from "../../../permissions.js";

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const ctx = await getAccessContext(user.id);
  return Response.json(
    {
      user,
      isAdmin: ctx.isAdmin,
      isReviewer: ctx.isReviewer,
      isTeamMember: ctx.isTeamMember,
      teamRole: ctx.teamRole,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
