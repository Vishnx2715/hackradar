import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
const config = JSON.parse(await readFile("vercel.json", "utf8"));
const headers = Object.fromEntries(
  config.headers[0].headers.map((x) => [x.key, x.value]),
);
const routes = new Map();
for (const path of [
  "auth/login",
  "auth/register",
  "auth/policy",
  "auth/logout",
  "auth/logout-all",
  "auth/password",
  "auth/me",
  "board",
  "backup",
  "chat",
  "drafts",
  "hub",
  "intelligence",
  "discover",
  "review",
]) {
  const fn = await import(
    pathToFileURL(process.cwd() + "/api/" + path + ".ts")
  );
  routes.set("/api/" + path, fn.default);
}
export async function serve(req) {
  const { pathname } = new URL(req.url);
  const api = routes.get(pathname);
  if (api) return api.fetch(req);
  const path = ["/", "/login"].includes(pathname) ? "/index.html" : pathname;
  if (
    !/^\/(index\.html|favicon\.svg|skyline\.svg|geist\.woff2|manifest\.json|sw\.js|assets\/[\w-]+\.(js|css))$/.test(
      path,
    )
  )
    return new Response(null, { status: 404 });
  const type = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".json": "application/manifest+json",
  }[extname(path)];
  try {
    return new Response(await readFile("dist/client" + path), {
      headers: { ...headers, "Content-Type": type },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
