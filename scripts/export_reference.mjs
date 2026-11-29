import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadSource } from "../server/source.js";
import { CollectionStore } from "../server/store.js";
const directory = mkdtempSync(join(tmpdir(), "rest-reference-"));
const source = loadSource(resolve("source/met"));
const store = new CollectionStore(join(directory, "study.sqlite3"), source);
try {
  const initial = store.workspace();
  const saved = store.save(
    {
      ...initial.content,
      title: "Vases & bowls",
      items: initial.content.items.map((item, index) => ({
        ...item,
        caption:
          index === 0
            ? "Workflow fixture: a source object with an authored caption."
            : "",
      })),
    },
    initial.etag,
  );
  const first = store.publish(
    { note: "Controlled first publication" },
    saved.etag,
    "reference-first-publication",
  );
  const edited = store.save(
    {
      ...first.workspace.content,
      title: "Selected vessels",
      items: [...first.workspace.content.items].reverse(),
    },
    first.workspace.etag,
  );
  const second = store.publish(
    { note: "Controlled reordered publication" },
    edited.etag,
    "reference-second-publication",
  );
  const restored = store.publish(
    { note: "Controlled restoration", publicationId: 1 },
    second.workspace.etag,
    "reference-restore-publication",
    true,
  );
  const replay = store.publish(
    { note: "Controlled first publication" },
    saved.etag,
    "reference-first-publication",
  );
  const tables = Object.fromEntries(
    ["metadata", "drafts", "publications", "workspace", "retries"].map(
      (name) => [
        name,
        store.db.prepare(`SELECT * FROM ${name} ORDER BY 1`).all(),
      ],
    ),
  );
  const evidence = {
    schema: 1,
    kind: "Controlled local API/store workflow; editorial changes are authored fixtures, museum records remain real",
    sourceHash: source.hash,
    catalog: [...source.catalog.values()],
    initial,
    saved,
    first,
    edited,
    second,
    restored,
    replay,
    final: store.workspace(),
    tables,
  };
  mkdirSync("evidence", { recursive: true });
  writeFileSync(
    "evidence/lifecycle.json",
    JSON.stringify(evidence, null, 2) + "\n",
  );
  console.log(
    "Retained actual 3-publication / 3-draft / 3-idempotency-record workflow",
  );
} finally {
  store.close();
  rmSync(directory, { recursive: true, force: true });
}
