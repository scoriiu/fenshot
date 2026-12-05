// What both smoke checks share: dist/ served the way the host serves it
// (a missing file is a 404, not the app).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const DIST = new URL("../dist/", import.meta.url).pathname;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".jpg": "image/jpeg", ".onnx": "application/octet-stream" };

/** Serve dist/ on a free port. Answers with its origin and a way to stop. */
export async function serveDist() {
  const server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(req.url.split("?")[0]));
    if (path.endsWith("/")) path += "index.html";
    const file = join(DIST, path);
    try {
      if (!file.startsWith(DIST) || !(await stat(file)).isFile()) throw new Error("missing");
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
    } catch {
      res.writeHead(404, { "content-type": "text/html" }).end("<style>body{background:#f1f1f1}li{display:table-cell}</style>not found");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
