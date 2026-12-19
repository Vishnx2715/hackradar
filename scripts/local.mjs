import { createServer } from "node:http";
import { Readable } from "node:stream";
import { mkdir } from "node:fs/promises";
import { serve } from "./router.mjs";
if (!process.env.DATABASE_URL) {
  await mkdir(".local", { recursive: true });
  await (await import("./database.mjs")).localDb(".local/postgres");
  console.log("Local-only Postgres data in .local/postgres");
}
const port = Number(process.env.PORT || 3000);
createServer(async (req, res) => {
  try {
    if (
      !["localhost:" + port, "127.0.0.1:" + port].includes(req.headers.host)
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    const init = { headers: req.headers, method: req.method };
    if (!["GET", "HEAD"].includes(req.method))
      Object.assign(init, { body: Readable.toWeb(req), duplex: "half" });
    const out = await serve(
      new Request("http://" + req.headers.host + req.url, init),
    );
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end();
  }
}).listen(port, "127.0.0.1", () =>
  console.log("HackRadar ready on http://127.0.0.1:" + port),
);
