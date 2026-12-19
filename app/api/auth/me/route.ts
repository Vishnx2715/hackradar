import { getSessionUser, unauthorizedResponse } from "../../../auth.js";

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  return Response.json(
    { user },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
