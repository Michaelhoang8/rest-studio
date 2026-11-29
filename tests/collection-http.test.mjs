import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connect } from "node:net";
import { once } from "node:events";
import { createServer } from "node:http";
import { loadSource } from "../server/source.js";
import { CollectionStore } from "../server/store.js";
import { makeServer } from "../server/http.js";
import { startLegacy } from "../server/legacy.js";
const source = loadSource(resolve("source/met"));
test("Legacy drip response cannot extend the absolute gateway deadline", async () => {
  const upstream = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.write("a");
    const drip = setInterval(() => res.write("a"), 25);
    res.on("close", () => clearInterval(drip));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const dir = mkdtempSync(join(tmpdir(), "rest-drip-"));
  const store = new CollectionStore(join(dir, "store.db"), source);
  const gateway = makeServer(store, resolve("."), {
    legacyPort: upstream.address().port,
    legacyResponseDeadline: 160,
  });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  try {
    const start = performance.now();
    const response = await fetch(
      `http://127.0.0.1:${gateway.address().port}/legacy/drip`,
    );
    assert.equal(response.status, 500);
    assert.ok(performance.now() - start < 1500);
  } finally {
    gateway.closeAllConnections();
    upstream.closeAllConnections();
    await Promise.all([
      new Promise((r) => gateway.close(r)),
      new Promise((r) => upstream.close(r)),
    ]);
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
async function fixture(t, legacy = false) {
  const dir = mkdtempSync(join(tmpdir(), "rest-http-"));
  const store = new CollectionStore(join(dir, "store.db"), source);
  let child;
  if (legacy) {
    process.env.PORTFOLIO_API_KEY = "test-legacy-key";
    child = await startLegacy(resolve("."), join(dir, "notes.db"));
  }
  const server = makeServer(store, resolve("."), {
    legacyPort: child?.port,
    bodyDeadline: 180,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    if (child) await child.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    port: server.address().port,
    store,
  };
}
test("Real HTTP draft save, publish, conditional GET, immutable download and replay", async (t) => {
  const { base } = await fixture(t);
  let response = await fetch(base + "/api/workspace");
  const initial = await response.json(),
    tag = response.headers.get("etag");
  assert.equal(tag, initial.etag);
  response = await fetch(base + "/api/workspace", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": tag },
    body: JSON.stringify({ ...initial.content, title: "HTTP collection" }),
  });
  assert.equal(response.status, 200);
  const saved = await response.json();
  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "If-Match": saved.etag,
      "Idempotency-Key": "http-publish-00001",
    },
    body: '{"note":"HTTP proof"}',
  };
  response = await fetch(base + "/api/publications", options);
  assert.equal(response.status, 201);
  const receipt = await response.json();
  response = await fetch(base + "/api/publications", options);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).publication.id, 1);
  response = await fetch(base + "/api/public/collection", {
    headers: { "If-None-Match": receipt.publication.etag },
  });
  assert.equal(response.status, 304);
  for (const tag of [
    "*",
    `W/${receipt.publication.etag}`,
    `"another", W/${receipt.publication.etag}`,
  ]) {
    const conditional = await fetch(base + "/api/public/collection", {
      headers: { "If-None-Match": tag },
    });
    assert.equal(conditional.status, 304);
  }
  const get = await fetch(base + "/api/workspace");
  const head = await fetch(base + "/api/workspace", { method: "HEAD" });
  assert.equal(
    head.headers.get("content-length"),
    get.headers.get("content-length"),
  );
  assert.equal(await head.text(), "");
  response = await fetch(base + "/api/public/publications/1");
  assert.equal(response.headers.get("content-disposition"), null);
  assert.equal((await response.json()).content.title, "HTTP collection");
  response = await fetch(base + "/api/public/publications/1?download=1");
  assert.equal(
    response.headers.get("content-disposition"),
    'attachment; filename="collection-1.json"',
  );
  assert.deepEqual(await response.json(), receipt.publication);
  response = await fetch(base + "/api/workspace", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": tag },
    body: JSON.stringify(initial.content),
  });
  assert.equal(response.status, 412);
});
test("HTTP rejects duplicate JSON, malformed bodies, foreign origin and unknown media", async (t) => {
  const { base } = await fixture(t);
  for (const body of ['{"title":"x","title":"y"}', "{}{}", '{"x":1e999}']) {
    const response = await fetch(base + "/api/workspace", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body,
    });
    assert.equal(response.status, 400);
  }
  assert.equal(
    (
      await fetch(base + "/api/catalog", {
        headers: { Origin: "https://unrelated.invalid" },
      })
    ).status,
    403,
  );
  assert.equal((await fetch(base + "/media/1.jpg")).status, 404);
  assert.equal(
    (
      await fetch(base + "/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      })
    ).status,
    415,
  );
});
test("Slow body has an absolute deadline even while bytes continue arriving", async (t) => {
  const { port } = await fixture(t);
  const socket = connect(port, "127.0.0.1");
  await once(socket, "connect");
  let received = "";
  socket.on("data", (b) => (received += b.toString()));
  socket.write(
    `PUT /api/workspace HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{`,
  );
  const interval = setInterval(() => socket.write(" "), 40);
  await once(socket, "close");
  clearInterval(interval);
  assert.match(received, /408/);
});
test("Owned Python legacy route preserves Notes API and API-key contract", async (t) => {
  const { base } = await fixture(t, true);
  const redirect = await fetch(base + "/legacy", { redirect: "manual" });
  assert.equal(redirect.status, 308);
  const html = await (await fetch(base + "/legacy/")).text();
  assert.match(html, /src="\/legacy\/rest.js"/);
  assert.match(html, /legacy-theme/);
  for (const path of ["/legacy/", "/legacy/rest.js", "/legacy/openapi.json"]) {
    const head = await fetch(base + path, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), null);
    assert.equal(await head.text(), "");
  }
  const js = await (await fetch(base + "/legacy/rest.js")).text();
  assert.match(js, /let path = "\/legacy\/api\/v1\/notes"/);
  assert.equal((await fetch(base + "/legacy/api/v1/notes")).status, 401);
  const response = await fetch(base + "/legacy/api/v1/notes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": "test-legacy-key",
      "Idempotency-Key": "legacy-proxy-proof",
    },
    body: JSON.stringify({
      title: "Preserved API",
      content: "Actual Python Notes request",
      status: "draft",
    }),
  });
  assert.equal(response.status, 201, await response.clone().text());
  assert.ok(
    response.headers.get("location").startsWith("/legacy/api/v1/notes/"),
  );
  const location = response.headers.get("location");
  const etag = response.headers.get("etag");
  const head = await fetch(base + location, {
    method: "HEAD",
    headers: { "X-API-Key": "test-legacy-key" },
  });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("etag"), etag);
  const conditional = await fetch(base + location, {
    headers: { "X-API-Key": "test-legacy-key", "If-None-Match": etag },
  });
  assert.equal(conditional.status, 304);
  assert.equal(conditional.headers.get("content-length"), null);
  const deleted = await fetch(base + location, {
    method: "DELETE",
    headers: { "X-API-Key": "test-legacy-key", "If-Match": etag },
  });
  assert.equal(deleted.status, 204);
  assert.equal(deleted.headers.get("content-length"), null);
  const options = await fetch(base + location, {
    method: "OPTIONS",
    headers: { "X-API-Key": "test-legacy-key" },
  });
  assert.equal(options.status, 204);
  const contract = await (await fetch(base + "/legacy/openapi.json")).json();
  assert.equal(contract.servers[0].url, "/legacy");
});
