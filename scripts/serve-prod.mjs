// Serves the production build the way IIS will: the security headers from
// public/web.config, index.html for every app route, and /api proxied to the API.
// Use it to check a release build (e.g. the Content-Security-Policy) locally.
//
//   npm run build && node scripts/serve-prod.mjs [port] [apiTarget]
//   defaults: port 4400, apiTarget http://localhost:1005/p (the dev API)
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(process.argv[4] ?? "dist/pos-biopro/browser");
const port = Number(process.argv[2] ?? 4400);
const apiTarget = new URL(process.argv[3] ?? "http://localhost:1005/p");

// Every <add name="…" value="…" /> inside <customHeaders> in web.config.
const config = readFileSync(resolve("public/web.config"), "utf8");
const block = config.match(/<customHeaders>([\s\S]*?)<\/customHeaders>/)?.[1] ?? "";
const headers = Object.fromEntries(
  [...block.matchAll(/<add name="([^"]+)" value="([^"]*)"\s*\/>/g)].map((m) => [m[1], m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&")]),
);

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain",
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://local");
  if (url.pathname.startsWith("/api/")) {
    const target = new URL(apiTarget.pathname.replace(/\/$/, "") + url.pathname.slice(4) + url.search, apiTarget);
    const body = ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : await new Promise((ok) => {
      const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => ok(Buffer.concat(parts)));
    });
    const forward = { ...req.headers, host: target.host };
    delete forward["content-length"];
    try {
      const upstream = await fetch(target, { method: req.method, headers: forward, body, duplex: "half" });
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (error) {
      res.writeHead(502).end(String(error));
    }
    return;
  }
  const file = normalize(join(root, decodeURIComponent(url.pathname)));
  const path = file.startsWith(root) && existsSync(file) && statSync(file).isFile() ? file : join(root, "index.html");
  res.writeHead(200, { ...headers, "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
  createReadStream(path).pipe(res);
}).listen(port, () => console.log(`Serving ${root} on http://localhost:${port} with ${Object.keys(headers).join(", ")}`));
