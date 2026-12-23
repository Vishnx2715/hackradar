import { problem } from "../app/security.js";
type Handler = (request: Request) => Promise<Response>;
export function endpoint(
  actions: Record<string, Handler>,
  manual = false,
  allowChannelQuery = false,
  allowScopeQuery = false,
) {
  return {
    async fetch(request: Request) {
      try {
        const url = new URL(request.url);
        if (
          url.protocol !== "https:" &&
          !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        )
          return problem(403, "HTTPS required.");
        if (request.headers.get("sec-fetch-site") === "cross-site")
          return problem(403, "Forbidden.");
        if (!Object.hasOwn(actions, request.method))
          return problem(405, "Method not allowed.");
        const validQuery =
          !url.search ||
          (manual && request.method === "POST" && url.search === "?manual=1") ||
          (manual &&
            request.method === "GET" &&
            url.searchParams.size === 1 &&
            url.searchParams.has("eventId")) ||
          (allowChannelQuery &&
            request.method === "GET" &&
            url.searchParams.size === 1 &&
            url.searchParams.has("channel")) ||
          (allowScopeQuery &&
            request.method === "GET" &&
            url.searchParams.size === 1 &&
            url.searchParams.has("scope"));
        if (!validQuery) return problem(400, "Unexpected query.");
        return await actions[request.method](request);
      } catch (err) {
        const e = err as {
          name?: string;
          code?: string;
          cause?: { name?: string; code?: string };
        };
        console.error("HackRadar API request failed", {
          name: e?.name,
          code: e?.code,
          causeName: e?.cause?.name,
          causeCode: e?.cause?.code,
        });
        return problem(
          503,
          "Service unavailable. Check database setup or retry.",
        );
      }
    },
  };
}
