import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};

http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const file = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
    // 正規化後のパスを確認し、公開ディレクトリの外は返さない。
    if (!file.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    const content = await readFile(file);
    response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
    response.end(content);
  } catch (error) {
    const statusCode = error.code === "ENOENT" || error.code === "EISDIR" ? 404 : 500;
    response.writeHead(statusCode).end(statusCode === 404 ? "Not found" : "Server error");
    if (statusCode === 500) console.error(error);
  }
}).listen(4173, "127.0.0.1", () => console.log("http://localhost:4173"));
