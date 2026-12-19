import { sameOrigin } from "../../../security.js";
import { deleteSession } from "../../../auth.js";

export async function POST(req: Request) {
  if (!sameOrigin(req)) {
    return Response.json({ error: "Invalid request." }, { status: 403 });
  }
  const cookie = await deleteSession(req);
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": cookie,
      },
    },
  );
}
