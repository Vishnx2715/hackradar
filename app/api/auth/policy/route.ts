import { registrationPolicy } from "../../../security.js";

export async function GET() {
  return Response.json(
    { policy: registrationPolicy() },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
