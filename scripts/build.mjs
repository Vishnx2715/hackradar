import { build } from "esbuild";
import { mkdir, rm, copyFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/client", { recursive: true });

for (const asset of [
  "favicon.svg",
  "skyline.svg",
  "geist.woff2",
  "manifest.json",
  "sw.js",
])
  await copyFile("public/" + asset, "dist/client/" + asset);
const browser = await build({
  entryPoints: ["app/main.tsx"],
  bundle: true,
  entryNames: "assets/[name]-[hash]",
  outdir: "dist/client",
  platform: "browser",
  target: "es2022",
  minify: true,
  metafile: true,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
  external: ["/favicon.svg", "/skyline.svg", "/geist.woff2"],
});
const inputs = Object.keys(browser.metafile.inputs);
if (
  inputs.some((p) =>
    /^(?:server\/|db\/|app\/(?:api\/|(?:auth|security|sync|providers|feed)\.ts$))/.test(
      p,
    ),
  )
)
  throw Error("Server code imported into browser bundle.");
const file = (ext) =>
  "/assets/" +
  basename(Object.keys(browser.metafile.outputs).find((x) => x.endsWith(ext)));
await writeFile(
  "dist/client/index.html",
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>HackRadar</title><link rel="icon" href="/favicon.svg"><link rel="apple-touch-icon" href="/favicon.svg"><link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#6640e9"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="HackRadar">
<link rel="stylesheet" href="${file(".css")}">
<script type="module" src="${file(".js")}"></script></head>
<body><div id="root"></div><noscript>Enable JavaScript to open HackRadar.</noscript></body></html>`,
);
