// 노래 시험 페이지용 임시 서버. 이 폴더 안의 파일만 보여 준다.
// 실행: node spikes/music/serve.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const port = 4100;
const types = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
};

function fileFor(url) {
  let path;
  try {
    path = decodeURIComponent(url.split("?")[0]);
  } catch {
    return null;
  }
  if (path.includes("\0") || path.includes("\\") || path.split("/").includes("..")) return null;
  const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
  return file.startsWith(root + sep) ? file : null;
}

const server = createServer(async (req, res) => {
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store");
  const file = fileFor(req.url ?? "/");
  try {
    if (!file) throw new Error("outside");
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("없는 주소예요");
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log("같은 와이파이에 연결한 폰에서 아래 주소를 열어 주세요.");
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) console.log(`  http://${net.address}:${port}`);
    }
  }
});
