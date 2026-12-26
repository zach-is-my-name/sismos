import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

test("local server serves site files and rejects malformed requests", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d; });
  const base = `http://127.0.0.1:${port}`;
  try {
    const deadline = Date.now() + 10000;
    for (;;) {
      try {
        const r = await fetch(base + "/");
        if (r.ok) break;
      } catch { /* still starting */ }
      if (Date.now() > deadline) throw new Error("server did not start: " + stderr.slice(0, 300));
      await sleep(100);
    }

    let r = await fetch(base + "/");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /Bajo México/);

    r = await fetch(base + "/index.html", { method: "HEAD" });
    assert.equal(r.status, 200);
    assert.ok(Number(r.headers.get("content-length")) > 0);

    r = await fetch(base + "/js/app.js");
    assert.equal(r.status, 200);
    await r.body?.cancel();

    r = await fetch(base + "/..%2f..%2fpackage.json");
    assert.ok([403, 404].includes(r.status));

    r = await fetch(base + "/%00");
    assert.equal(r.status, 400);
    r = await fetch(base + "/");
    assert.equal(r.status, 200, "server died after malformed URL");

    r = await fetch(base + "/missing");
    assert.equal(r.status, 404);
    r = await fetch(base + "/index.html", { method: "POST" });
    assert.equal(r.status, 405);
  } finally {
    child.kill();
    await Promise.race([new Promise((resolve) => child.once("close", resolve)), sleep(2000)]);
  }
});
