import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  cpSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { loadSource } from "../server/source.js";
import { CollectionStore } from "../server/store.js";
import { parseJSON, draft, hash } from "../server/contracts.js";
const root = resolve("."),
  source = loadSource(resolve("source/met"));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "rest-collection-"));
  const path = join(dir, "collection.db");
  const store = new CollectionStore(path, source);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { store, path, dir };
}
test("Frozen source reconciles all 80 requested IDs and 64 eligible images", () => {
  assert.equal(source.catalog.size, 64);
  assert.equal(source.images.size, 64);
  assert.equal(source.manifest.excluded.length, 16);
  assert.equal(source.manifest.unique_requested, 80);
});
test("Duplicate keys, trailing tokens, nonfinite numbers, deep nesting and malformed JSON are rejected", () => {
  for (const raw of [
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    "{} {}",
    "1e999",
    "[1,]",
    '{"a":}',
    "\u00a0{}",
    "[".repeat(22) + "0" + "]".repeat(22),
  ])
    assert.throws(() => parseJSON(raw));
  assert.deepEqual(
    [...parseJSON('[true,null,"x",1.2]')],
    [true, null, "x", 1.2],
  );
});
test("Content rejects client URLs, unknown or duplicate objects, missing alt and unsafe text", () => {
  const good = {
    title: "Collection",
    introduction: "",
    items: [{ objectId: 202191, caption: "", alt: "Vase" }],
  };
  assert.equal(draft(good, source.catalog).items.length, 1);
  for (const mutate of [
    (x) => (x.items[0].url = "https://evil.invalid"),
    (x) => (x.items[0].objectId = 0),
    (x) => x.items.push({ ...x.items[0] }),
    (x) => (x.items[0].alt = ""),
    (x) => (x.title = "\ud800"),
    (x) => (x.items = []),
    (x) => (x.title = 42),
  ]) {
    const value = structuredClone(good);
    mutate(value);
    assert.throws(() => draft(value, source.catalog));
  }
});
test("Strong preconditions reject missing, weak, wildcard and stale versions", (t) => {
  const { store } = fixture(t),
    w = store.workspace();
  for (const tag of [undefined, "*", `W/${w.etag}`, `${w.etag},${w.etag}`])
    assert.throws(() => store.save(w.content, tag));
  const changed = { ...w.content, title: "Edited" };
  const next = store.save(changed, w.etag);
  assert.equal(next.version, 2);
  assert.throws(
    () => store.save(w.content, w.etag),
    (e) => e.status === 412,
  );
  assert.equal(store.workspace().content.title, "Edited");
});
test("Two SQLite connections serialize optimistic writes; stale connection cannot overwrite", (t) => {
  const { store, path } = fixture(t);
  const second = new CollectionStore(path, source);
  try {
    const initial = store.workspace();
    store.save({ ...initial.content, title: "First editor" }, initial.etag);
    assert.throws(
      () =>
        second.save(
          { ...initial.content, title: "Second editor" },
          initial.etag,
        ),
      (e) => e.status === 412,
    );
    assert.equal(second.workspace().content.title, "First editor");
  } finally {
    second.close();
  }
});
test("Publish replay binds exact expected revision, normalized body and operation", (t) => {
  const { store } = fixture(t),
    w = store.workspace(),
    key = "test-publish-key-0001";
  const accepted = store.publish({ note: "Initial review" }, w.etag, key);
  assert.equal(accepted.publication.id, 1);
  assert.equal(accepted.workspace.version, 2);
  const retry = store.publish({ note: "Initial review" }, w.etag, key);
  assert.equal(retry.replayed, true);
  assert.equal(retry.publication.id, 1);
  assert.equal(store.history().length, 1);
  for (const args of [
    [{ note: "Changed" }, w.etag, key],
    [{ note: "Initial review" }, accepted.workspace.etag, key],
    [{ note: "Initial review", publicationId: 1 }, w.etag, key, true],
  ])
    assert.throws(
      () => store.publish(...args),
      (e) => e.status === 409,
    );
});
test("Publication is immutable, rollback appends previous content without modifying current draft", (t) => {
  const { store } = fixture(t);
  let w = store.workspace();
  const first = store.publish(
    { note: "First" },
    w.etag,
    "first-publication-key",
  );
  w = store.save(
    { ...first.workspace.content, title: "Second title" },
    first.workspace.etag,
  );
  const second = store.publish(
    { note: "Second" },
    w.etag,
    "second-publication-key",
  );
  const restored = store.publish(
    { publicationId: 1, note: "Restore initial" },
    second.workspace.etag,
    "restore-publication-key",
    true,
  );
  assert.equal(restored.publication.id, 3);
  assert.equal(restored.publication.restoredFrom, 1);
  assert.equal(restored.publication.contentHash, first.publication.contentHash);
  assert.equal(restored.workspace.content.title, "Second title");
  assert.equal(store.publication(2).content.title, "Second title");
  assert.equal(store.current().id, 3);
  assert.throws(
    () => store.db.exec("UPDATE publications SET note='changed' WHERE id=1"),
    /Immutable/,
  );
  assert.throws(
    () => store.db.exec("DELETE FROM drafts WHERE id=1"),
    /Immutable/,
  );
  assert.equal(store.history().length, 3);
});
test("Injected failure before commit rolls back publication, workspace and retry together", (t) => {
  const { store } = fixture(t);
  const w = store.workspace();
  store.checkpoint = (phase) => {
    if (phase === "publication-inserted") throw new Error("Controlled failure");
  };
  assert.throws(
    () => store.publish({ note: "Interrupted" }, w.etag, "interrupted-key-123"),
    /Controlled/,
  );
  assert.equal(store.history().length, 0);
  assert.equal(store.workspace().etag, w.etag);
  assert.equal(store.db.prepare("SELECT count(*) n FROM retries").get().n, 0);
  store.checkpoint = () => {};
  assert.equal(
    store.publish({ note: "Interrupted" }, w.etag, "interrupted-key-123")
      .publication.id,
    1,
  );
});
test("Abrupt child exit inside write transaction is recovered by SQLite; retry commits once", (t) => {
  const { store, path } = fixture(t),
    w = store.workspace();
  const script = `import{loadSource}from'./server/source.js';import{CollectionStore}from'./server/store.js';let s=new CollectionStore(process.argv[1],loadSource('source/met'));s.checkpoint=p=>{if(p==='publication-inserted')process.exit(91)};s.publish({note:'Crash fixture'},s.workspace().etag,'crash-fixture-key-001');`;
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", script, path],
    { cwd: root, encoding: "utf8", timeout: 10000 },
  );
  assert.equal(result.status, 91, result.stderr);
  assert.equal(store.history().length, 0);
  assert.equal(store.workspace().etag, w.etag);
  assert.equal(
    store.publish({ note: "Crash fixture" }, w.etag, "crash-fixture-key-001")
      .publication.id,
    1,
  );
});
test("No-op save is stable; source snapshot cannot be substituted for existing database", (t) => {
  const { store, path } = fixture(t),
    w = store.workspace();
  assert.equal(store.save(w.content, w.etag).etag, w.etag);
  assert.throws(
    () => new CollectionStore(path, { ...source, hash: "f".repeat(64) }),
    /different source/,
  );
});
test("Corrupt retained metadata fails closed before serving", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rest-source-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync("source/met", dir, { recursive: true });
  writeFileSync(join(dir, "raw/202191.json"), "{}");
  assert.throws(() => loadSource(dir), /integrity/);
});
