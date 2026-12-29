import { problem } from "../../app/security.js";
import { POST as loginPOST } from "../../app/api/auth/login/route.js";
import { POST as registerPOST } from "../../app/api/auth/register/route.js";
import { POST as logoutPOST } from "../../app/api/auth/logout/route.js";
import { POST as logoutAllPOST } from "../../app/api/auth/logout-all/route.js";
import { POST as passwordPOST } from "../../app/api/auth/password/route.js";
import { GET as meGET } from "../../app/api/auth/me/route.js";
import { GET as policyGET } from "../../app/api/auth/policy/route.js";

type Handler = (request: Request) => Promise<Response>;

const routes: Record<string, Record<string, Handler>> = {
  login: { POST: loginPOST },
  register: { POST: registerPOST },
  logout: { POST: logoutPOST },
  "logout-all": { POST: logoutAllPOST },
  password: { POST: passwordPOST },
  me: { GET: meGET },
  policy: { GET: policyGET },
};

// Consolidated single Vercel Function for all /api/auth/* routes to stay within the Hobby 12-function limit.
export default {
  async fetch(request: Request) {
    try {
      const url = new URL(request.url);
      if (
        url.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ) {
        return problem(403, "HTTPS required.");
      }
      if (request.headers.get("sec-fetch-site") === "cross-site") {
        return problem(403, "Forbidden.");
      }
      const fromQuery = url.searchParams.get("action") || "";
      const fromPath = url.pathname.replace(/^\/api\/auth\/?/, "").replace(/\/+$/, "");
      const action = fromQuery || fromPath;
      const methods = Object.hasOwn(routes, action) ? routes[action] : undefined;
      if (!methods) return problem(404, "Not found.");
      if (!Object.hasOwn(methods, request.method)) {
        return problem(405, "Method not allowed.");
      }
      // Reject unexpected query parameters (ignoring internal rewrite param `action`).
      const extraKeys = [...url.searchParams.keys()].filter((k) => k !== "action");
      if (extraKeys.length > 0) return problem(400, "Unexpected query.");
      return await methods[request.method](request);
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
      return problem(503, "Service unavailable. Check database setup or retry.");
    }
  },
};
