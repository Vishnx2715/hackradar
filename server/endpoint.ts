import { problem } from "../app/security.js";
type Handler = (request: Request) => Promise<Response>;
export function endpoint(actions: Record<string, Handler>, manual = false) {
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
        if (
          url.search &&
          !(manual && request.method === "POST" && url.search === "?manual=1")
        )
          return problem(400, "Unexpected query.");
        return await actions[request.method](request);
      } catch (err) {
        const e = err as {
          name?: string;
          code?: string;
          message?: string;
          cause?: { name?: string; code?: string; message?: string };
        };
        const safe = (msg?: string) =>
          msg
            ? msg
                .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-url]")
                .replace(/\s+/g, " ")
                .slice(0, 160)
            : undefined;
        console.error("HackRadar API request failed", {
          name: e?.name,
          code: e?.code,
          causeName: e?.cause?.name,
          causeCode: e?.cause?.code,
          causeMessage: safe(e?.cause?.message),
          message: safe(e?.message),
        });
        return problem(
          503,
          "Service unavailable. Check database setup or retry.",
        );
      }
    },
  };
}
