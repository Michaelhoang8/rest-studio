import { DatabaseSync } from "node:sqlite";
import { canonical, draft, hash, object, Problem, text } from "./contracts.js";

export class CollectionStore {
  constructor(path, source, { checkpoint = () => {} } = {}) {
    this.source = source;
    this.checkpoint = checkpoint;
    this.db = new DatabaseSync(path);
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS drafts(id INTEGER PRIMARY KEY, content TEXT NOT NULL, content_hash TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS publications(id INTEGER PRIMARY KEY, draft_id INTEGER NOT NULL REFERENCES drafts(id), note TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('publish','rollback')), restored_from INTEGER REFERENCES publications(id), created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, draft_id INTEGER NOT NULL REFERENCES drafts(id), publication_id INTEGER REFERENCES publications(id));
      CREATE TABLE IF NOT EXISTS retries(key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, response TEXT NOT NULL, etag TEXT NOT NULL);`);
    for (const table of ["drafts", "publications", "retries"]) {
      for (const action of ["UPDATE", "DELETE"])
        this.db.exec(
          `CREATE TRIGGER IF NOT EXISTS immutable_${table}_${action} BEFORE ${action} ON ${table} BEGIN SELECT RAISE(ABORT,'Immutable history'); END;`,
        );
    }
    try {
      this.transaction(() => {
        const binding = this.db
          .prepare("SELECT value FROM metadata WHERE key='source'")
          .get();
        if (binding && binding.value !== source.hash)
          throw new Error("Database belongs to a different source snapshot");
        if (!binding) {
          const items = [...source.catalog.values()].slice(0, 6).map((r) => ({
            objectId: r.id,
            caption: "",
            alt: [r.title, r.artist, r.date]
              .filter(Boolean)
              .join(", ")
              .slice(0, 300),
          }));
          const content = canonical(
            draft(
              { title: "Vases & bowls", introduction: "", items },
              source.catalog,
            ),
          );
          this.db
            .prepare("INSERT INTO metadata VALUES('source',?)")
            .run(source.hash);
          this.db
            .prepare("INSERT INTO drafts VALUES(1,?,?,?)")
            .run(content, hash(content), this.now());
          this.db.prepare("INSERT INTO workspace VALUES(1,1,1,NULL)").run();
        }
      });
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  now() {
    return new Date().toISOString();
  }
  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.checkpoint("before-commit");
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  workspace() {
    const row = this.db
      .prepare(
        "SELECT w.*,d.content,d.content_hash FROM workspace w JOIN drafts d ON d.id=w.draft_id WHERE w.id=1",
      )
      .get();
    return {
      version: row.version,
      draftRevision: row.draft_id,
      publicationId: row.publication_id,
      content: JSON.parse(row.content),
      contentHash: row.content_hash,
      sourceHash: this.source.hash,
      etag: `"workspace-${row.version}-${row.content_hash.slice(0, 16)}"`,
    };
  }
  requireMatch(tag) {
    if (!tag) throw new Problem(428, "If-Match is required");
    if (!/^"workspace-[1-9]\d*-[0-9a-f]{16}"$/u.test(tag))
      throw new Problem(400, "Provide one exact strong workspace ETag");
    const current = this.workspace();
    if (tag !== current.etag)
      throw new Problem(
        412,
        "Workspace changed. Your draft has been retained; reload the accepted version before retrying.",
        { currentEtag: current.etag },
      );
    return current;
  }
  save(value, tag) {
    const content = canonical(draft(value, this.source.catalog));
    return this.transaction(() => {
      const current = this.requireMatch(tag);
      if (current.contentHash === hash(content)) return current;
      const inserted = this.db
        .prepare(
          "INSERT INTO drafts(content,content_hash,created_at) VALUES(?,?,?)",
        )
        .run(content, hash(content), this.now());
      this.db
        .prepare("UPDATE workspace SET version=version+1,draft_id=? WHERE id=1")
        .run(Number(inserted.lastInsertRowid));
      return this.workspace();
    });
  }
  publication(id) {
    const row = this.db
      .prepare(
        "SELECT p.*,d.content,d.content_hash FROM publications p JOIN drafts d ON d.id=p.draft_id WHERE p.id=?",
      )
      .get(id);
    if (!row) throw new Problem(404, "Publication not found");
    return {
      id: row.id,
      draftRevision: row.draft_id,
      kind: row.kind,
      restoredFrom: row.restored_from,
      note: row.note,
      createdAt: row.created_at,
      content: JSON.parse(row.content),
      contentHash: row.content_hash,
      sourceHash: this.source.hash,
      etag: `"publication-${row.id}-${row.content_hash.slice(0, 16)}"`,
    };
  }
  publish(value, tag, key, restore = false) {
    object(value, restore ? ["note", "publicationId"] : ["note"]);
    const note = text(value.note, 300, "publication note");
    if (
      restore &&
      (!Number.isSafeInteger(value.publicationId) || value.publicationId < 1)
    )
      throw new Problem(422, "Invalid publication ID");
    if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{16,100}$/u.test(key))
      throw new Problem(
        400,
        "Provide an Idempotency-Key of 16–100 letters, digits, underscores or hyphens",
      );
    const fingerprint = hash(
      canonical({
        operation: restore ? "rollback" : "publish",
        tag,
        body: restore ? { note, publicationId: value.publicationId } : { note },
      }),
    );
    return this.transaction(() => {
      const previous = this.db
        .prepare("SELECT * FROM retries WHERE key=?")
        .get(key);
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw new Problem(
            409,
            "Idempotency key was already used with a different body, operation or expected revision",
          );
        return { ...JSON.parse(previous.response), replayed: true };
      }
      const current = this.requireMatch(tag);
      const target = restore
        ? this.publication(value.publicationId).draftRevision
        : current.draftRevision;
      const result = this.db
        .prepare(
          "INSERT INTO publications(draft_id,note,kind,restored_from,created_at) VALUES(?,?,?,?,?)",
        )
        .run(
          target,
          note,
          restore ? "rollback" : "publish",
          restore ? value.publicationId : null,
          this.now(),
        );
      const id = Number(result.lastInsertRowid);
      this.db
        .prepare(
          "UPDATE workspace SET version=version+1,publication_id=? WHERE id=1",
        )
        .run(id);
      this.checkpoint("publication-inserted");
      const response = {
        publication: this.publication(id),
        workspace: this.workspace(),
        replayed: false,
      };
      this.db
        .prepare("INSERT INTO retries VALUES(?,?,?,?)")
        .run(key, fingerprint, canonical(response), response.workspace.etag);
      return response;
    });
  }
  history() {
    return this.db
      .prepare(
        "SELECT id,draft_id AS draftRevision,note,kind,restored_from AS restoredFrom,created_at AS createdAt FROM publications ORDER BY id DESC",
      )
      .all();
  }
  current() {
    const id = this.workspace().publicationId;
    return id === null ? null : this.publication(id);
  }
  close() {
    this.db.close();
  }
}
