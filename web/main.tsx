import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type ObjectRecord = {
  id: number;
  title: string;
  artist: string;
  date: string;
  medium: string;
  culture: string;
  department: string;
  dimensions: string;
  credit: string;
  accession: string;
  objectURL: string;
  image: string;
  sourceImageURL: string;
  metadataSha256: string;
  imageSha256: string;
  imageDimensions: number[];
};
type Item = { objectId: number; caption: string; alt: string };
type Content = { title: string; introduction: string; items: Item[] };
type Workspace = {
  version: number;
  draftRevision: number;
  publicationId: number | null;
  content: Content;
  contentHash: string;
  sourceHash: string;
  etag: string;
};
type Publication = {
  id: number;
  draftRevision: number;
  kind: string;
  restoredFrom: number | null;
  note: string;
  createdAt: string;
  content: Content;
  contentHash: string;
  sourceHash: string;
  etag: string;
};
type Trace = {
  method: string;
  path: string;
  status: number;
  milliseconds: number;
  request: unknown;
  response: unknown;
  etag: string | null;
  precondition?: string;
  key?: string;
};
class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const short = (hash: string) => hash.slice(0, 16);
function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} onCancel={onClose}>
      <header className="dialog-header">
        <h2>{title}</h2>
        <button onClick={onClose} aria-label="Close dialog">
          Close
        </button>
      </header>
      {children}
    </dialog>
  );
}
function App() {
  const gallery = location.pathname === "/gallery";
  const [catalog, setCatalog] = useState<ObjectRecord[]>([]),
    [workspace, setWorkspace] = useState<Workspace | null>(null),
    [content, setContent] = useState<Content | null>(null),
    [publication, setPublication] = useState<Publication | null>(null),
    [history, setHistory] = useState<Publication[]>([]);
  const [selected, setSelected] = useState(0),
    [modal, setModal] = useState(""),
    [query, setQuery] = useState(""),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [conflict, setConflict] = useState(false),
    [traces, setTraces] = useState<Trace[]>([]),
    [retry, setRetry] = useState<{
      path: string;
      body: unknown;
      etag: string;
      key: string;
    } | null>(null);
  const [restored, setRestored] = useState(false),
    [draftBase, setDraftBase] = useState("");
  const dirty =
    !!workspace &&
    !!content &&
    JSON.stringify(content) !== JSON.stringify(workspace.content);
  const item = content?.items.find((i) => i.objectId === selected),
    object = catalog.find((o) => o.id === selected);
  async function api(
    path: string,
    method = "GET",
    body?: unknown,
    etag?: string,
    key?: string,
    signal?: AbortSignal,
  ) {
    const start = performance.now();
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (etag) headers["If-Match"] = etag;
    if (key) headers["Idempotency-Key"] = key;
    const response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    const result = await response.json();
    setTraces((previous) =>
      [
        {
          method,
          path,
          status: response.status,
          milliseconds: Math.round((performance.now() - start) * 10) / 10,
          request: body ?? null,
          response: result,
          etag: response.headers.get("etag"),
          precondition: etag,
          key,
        },
        ...previous,
      ].slice(0, 12),
    );
    if (!response.ok)
      throw new ApiError(response.status, result.error ?? "Request failed");
    return result;
  }
  useEffect(() => {
    const controller = new AbortController();
    async function boot() {
      try {
        const c = await api(
          "/api/catalog",
          "GET",
          undefined,
          undefined,
          undefined,
          controller.signal,
        );
        setCatalog(c.objects);
        if (gallery) {
          try {
            setPublication(
              await api(
                "/api/public/collection",
                "GET",
                undefined,
                undefined,
                undefined,
                controller.signal,
              ),
            );
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 404)) throw e;
          }
          return;
        }
        const [w, h] = await Promise.all([
          api(
            "/api/workspace",
            "GET",
            undefined,
            undefined,
            undefined,
            controller.signal,
          ),
          api(
            "/api/publications",
            "GET",
            undefined,
            undefined,
            undefined,
            controller.signal,
          ),
        ]);
        setWorkspace(w);
        setHistory(h);
        let draft = w.content;
        let base = w.etag;
        try {
          const saved = JSON.parse(
            sessionStorage.getItem("rest-studio-draft") ?? "null",
          );
          if (
            saved &&
            saved.sourceHash === w.sourceHash &&
            typeof saved.etag === "string" &&
            typeof saved.content?.title === "string" &&
            typeof saved.content?.introduction === "string" &&
            Array.isArray(saved.content.items) &&
            saved.content.items.length > 0 &&
            saved.content.items.length <= 24 &&
            saved.content.items.every(
              (i: Item) =>
                c.objects.some((o: ObjectRecord) => o.id === i.objectId) &&
                typeof i.alt === "string" &&
                typeof i.caption === "string",
            )
          ) {
            draft = saved.content;
            base = saved.etag;
            setRestored(true);
            if (saved.etag !== w.etag) setConflict(true);
          }
        } catch {
          /* Session recovery is optional. */
        }
        setDraftBase(base);
        setContent(copy(draft));
        setSelected(draft.items[0].objectId);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      }
    }
    void boot();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!workspace || !content) return;
    try {
      if (dirty)
        sessionStorage.setItem(
          "rest-studio-draft",
          JSON.stringify({
            sourceHash: workspace.sourceHash,
            etag: draftBase,
            content,
          }),
        );
      else sessionStorage.removeItem("rest-studio-draft");
    } catch {
      /* Storage can be disabled. */
    }
  }, [content, workspace, dirty, draftBase]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status === 412) setConflict(true);
    } finally {
      setBusy(false);
    }
  }
  function editItem(patch: Partial<Item>) {
    setContent((current) =>
      current
        ? {
            ...current,
            items: current.items.map((i) =>
              i.objectId === selected ? { ...i, ...patch } : i,
            ),
          }
        : current,
    );
    setNotice("");
  }
  function move(direction: number) {
    if (!content) return;
    const items = [...content.items],
      index = items.findIndex((i) => i.objectId === selected),
      target = index + direction;
    if (target < 0 || target >= items.length) return;
    [items[index], items[target]] = [items[target], items[index]];
    setContent({ ...content, items });
  }
  async function save() {
    await action(async () => {
      const result = await api("/api/workspace", "PUT", content, draftBase);
      setWorkspace(result);
      setDraftBase(result.etag);
      setContent(copy(result.content));
      setConflict(false);
      setRestored(false);
      setNotice(`Draft ${result.draftRevision} saved.`);
    });
  }
  async function reload() {
    await action(async () => {
      const [w, h] = await Promise.all([
        api("/api/workspace"),
        api("/api/publications"),
      ]);
      setWorkspace(w);
      setDraftBase(w.etag);
      setContent(copy(w.content));
      setSelected(w.content.items[0].objectId);
      setHistory(h);
      setConflict(false);
      setRestored(false);
      setRetry(null);
      setNotice("Accepted workspace loaded.");
    });
  }
  async function publish(restoreId?: number) {
    if (!workspace) return;
    const attempt = {
      path: restoreId ? "/api/rollback" : "/api/publications",
      body: restoreId ? { publicationId: restoreId, note } : { note },
      etag: workspace.etag,
      key: crypto.randomUUID(),
    };
    setRetry(attempt);
    await executePublication(attempt);
  }
  async function executePublication(attempt: NonNullable<typeof retry>) {
    await action(async () => {
      const result = await api(
        attempt.path,
        "POST",
        attempt.body,
        attempt.etag,
        attempt.key,
      );
      const current = await api("/api/workspace");
      setWorkspace(current);
      setDraftBase(current.etag);
      setHistory(await api("/api/publications"));
      setModal("");
      setNote("");
      setConflict(false);
      setNotice(
        `Publication ${result.publication.id} ${result.replayed ? "replayed without another publication" : "accepted"}.`,
      );
    });
  }
  const artwork = (record: ObjectRecord, alt: string, className = "") => (
    <img
      className={className}
      src={record.image}
      alt={alt}
      loading="lazy"
      width={record.imageDimensions[0]}
      height={record.imageDimensions[1]}
    />
  );
  return (
    <>
      <header className="topbar">
        <a className="brand" href="/">
          REST Studio
        </a>
        <nav aria-label="Workspace">
          <a href="/" aria-current={!gallery ? "page" : undefined}>
            Collection
          </a>
          <a href="/gallery" aria-current={gallery ? "page" : undefined}>
            Public gallery
          </a>
        </nav>
        <button onClick={() => setModal("api")}>API inspector</button>
      </header>
      {(error || notice || restored || conflict) && (
        <div
          className={`notice ${error || conflict ? "error" : ""}`}
          role={error || conflict ? "alert" : "status"}
        >
          <span>
            {error ||
              notice ||
              (conflict
                ? "A saved draft was recovered against an older workspace. Review it before reloading."
                : "Unsaved draft recovered in this tab.")}
          </span>
          {conflict && (
            <button disabled={busy} onClick={reload}>
              Discard draft & reload
            </button>
          )}
        </div>
      )}
      {gallery ? (
        <main className="gallery">
          {publication ? (
            <>
              <div className="gallery-title">
                <span className="eyebrow">
                  Published collection · Revision {publication.id}
                </span>
                <h1>{publication.content.title}</h1>
                {publication.content.introduction && (
                  <p>{publication.content.introduction}</p>
                )}
                <span className="meta">
                  The Metropolitan Museum of Art · Public-domain objects
                </span>
              </div>
              <div className="gallery-grid">
                {publication.content.items.map((i, index) => {
                  const r = catalog.find((o) => o.id === i.objectId);
                  return (
                    r && (
                      <article
                        key={i.objectId}
                        className={index === 0 ? "featured" : ""}
                      >
                        <button
                          className="image-button"
                          onClick={() => {
                            setSelected(r.id);
                            setModal("source");
                          }}
                          aria-label={`Inspect ${r.title}, object ${r.id}`}
                        >
                          {artwork(r, i.alt)}
                        </button>
                        <div className="object-caption">
                          <h2>{r.title}</h2>
                          <p>{r.artist || r.culture || r.department}</p>
                          <p>
                            {r.date} · {r.medium}
                          </p>
                          {i.caption && (
                            <p className="authored-caption">{i.caption}</p>
                          )}
                          <button
                            className="text-button"
                            onClick={() => {
                              setSelected(r.id);
                              setModal("source");
                            }}
                          >
                            Object record
                          </button>
                        </div>
                      </article>
                    )
                  );
                })}
              </div>
              <footer className="gallery-footer">
                <span>
                  Immutable publication {publication.id} ·{" "}
                  {short(publication.contentHash)}
                </span>
                <a
                  href={`/api/public/publications/${publication.id}?download=1`}
                  download={`collection-${publication.id}.json`}
                >
                  Download publication JSON
                </a>
              </footer>
            </>
          ) : (
            <div className="empty">
              <h1>No published collection</h1>
              <p>Save and publish a collection from the editor.</p>
              <a href="/">Open collection editor</a>
            </div>
          )}
        </main>
      ) : !content || !workspace ? (
        <main className="empty">
          <h1>{error ? "Collection unavailable" : "Loading collection"}</h1>
          <p>
            {error
              ? "Check the local server and verified source snapshot."
              : "Reading the saved workspace."}
          </p>
        </main>
      ) : (
        <main className="editor">
          <aside className="sequence">
            <div className="sequence-heading">
              <h2>Object sequence</h2>
              <span>{content.items.length} / 24</span>
            </div>
            <ol>
              {content.items.map((i, index) => {
                const r = catalog.find((o) => o.id === i.objectId);
                return (
                  r && (
                    <li key={i.objectId}>
                      <button
                        className={i.objectId === selected ? "selected" : ""}
                        onClick={() => setSelected(i.objectId)}
                        aria-pressed={i.objectId === selected}
                      >
                        {artwork(r, "")}
                        <span>
                          {r.title}
                          <small>{r.date}</small>
                        </span>
                        <span className="position">{index + 1}</span>
                      </button>
                    </li>
                  )
                );
              })}
            </ol>
            <button
              className="add-object"
              disabled={busy || content.items.length >= 24}
              onClick={() => {
                setQuery("");
                setModal("library");
              }}
            >
              Add an object
            </button>
            <div className="sequence-footer">
              <button onClick={() => setModal("history")}>
                Publication history <span>{history.length}</span>
              </button>
              <button onClick={() => setModal("provenance")}>
                Source snapshot
              </button>
              <a href="/legacy/">Notes API workspace</a>
            </div>
          </aside>
          <section className="canvas">
            <div className="canvas-top">
              <div>
                <span className="eyebrow">
                  Editable collection · Draft {workspace.draftRevision}
                </span>
                <h1>{content.title}</h1>
                <span className="meta">
                  {dirty
                    ? "Unsaved changes"
                    : `Saved · Workspace ${workspace.version}`}{" "}
                  ·{" "}
                  {workspace.publicationId
                    ? `Published ${workspace.publicationId}`
                    : "Unpublished"}
                </span>
              </div>
              <div className="save-actions">
                <button onClick={save} disabled={busy || !dirty || conflict}>
                  Save draft
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    setNote("");
                    setModal("publish");
                  }}
                  disabled={busy || dirty || conflict}
                >
                  Publish
                </button>
              </div>
            </div>
            {object && item && (
              <>
                <div className="artwork-stage">{artwork(object, item.alt)}</div>
                <div className="canvas-caption">
                  <div>
                    <h2>{object.title}</h2>
                    <p>
                      {object.artist || object.culture || object.department}
                    </p>
                    <span className="meta">
                      {object.date} · Object {object.id}
                    </span>
                  </div>
                  <button onClick={() => setModal("source")}>
                    Source record
                  </button>
                </div>
              </>
            )}
            <details className="collection-settings">
              <summary>Collection title & introduction</summary>
              <label>
                Title
                <input
                  maxLength={100}
                  value={content.title}
                  disabled={busy}
                  onChange={(e) =>
                    setContent({ ...content, title: e.target.value })
                  }
                />
              </label>
              <label>
                Introduction <span>Optional, authored text</span>
                <textarea
                  maxLength={600}
                  value={content.introduction}
                  disabled={busy}
                  onChange={(e) =>
                    setContent({ ...content, introduction: e.target.value })
                  }
                />
              </label>
            </details>
          </section>
          <aside className="object-editor">
            {item && object && (
              <>
                <div className="object-editor-heading">
                  <h2>Object presentation</h2>
                  <span className="meta">
                    Changes affect this collection only
                  </span>
                </div>
                <label>
                  Image description
                  <textarea
                    value={item.alt}
                    maxLength={300}
                    disabled={busy}
                    onChange={(e) => editItem({ alt: e.target.value })}
                  />
                </label>
                <label>
                  Caption <span>Optional, authored text</span>
                  <textarea
                    className="caption-input"
                    value={item.caption}
                    maxLength={700}
                    disabled={busy}
                    onChange={(e) => editItem({ caption: e.target.value })}
                  />
                </label>
                <div className="order-controls">
                  <button
                    disabled={busy || content.items[0].objectId === selected}
                    onClick={() => move(-1)}
                  >
                    Move earlier
                  </button>
                  <button
                    disabled={
                      busy || content.items.at(-1)?.objectId === selected
                    }
                    onClick={() => move(1)}
                  >
                    Move later
                  </button>
                </div>
                <button
                  className="remove"
                  disabled={busy || content.items.length === 1}
                  onClick={() => {
                    const items = content.items.filter(
                      (i) => i.objectId !== selected,
                    );
                    setContent({ ...content, items });
                    setSelected(items[0].objectId);
                  }}
                >
                  Remove from collection
                </button>
                <div className="rights">
                  <span className="eyebrow">Source rights</span>
                  <p>Public domain · CC0</p>
                  <p className="meta">{object.credit}</p>
                  <a href={object.objectURL} target="_blank" rel="noreferrer">
                    View at The Met
                  </a>
                </div>
              </>
            )}
          </aside>
        </main>
      )}
      {modal === "library" && (
        <Modal title="Add an object" wide onClose={() => setModal("")}>
          <div className="library-filter">
            <label>
              Search verified objects
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Title, maker, medium or object ID"
              />
            </label>
            <span className="meta">
              {catalog.length} eligible source objects
            </span>
          </div>
          <div className="library-grid">
            {catalog
              .filter((o) =>
                [o.title, o.artist, o.medium, o.id]
                  .join(" ")
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((r) => {
                const included = content!.items.some(
                  (i) => i.objectId === r.id,
                );
                return (
                  <button
                    key={r.id}
                    disabled={included || content!.items.length >= 24}
                    onClick={() => {
                      setContent({
                        ...content!,
                        items: [
                          ...content!.items,
                          {
                            objectId: r.id,
                            caption: "",
                            alt: [r.title, r.artist, r.date]
                              .filter(Boolean)
                              .join(", ")
                              .slice(0, 300),
                          },
                        ],
                      });
                      setSelected(r.id);
                      setModal("");
                    }}
                  >
                    {artwork(r, "")}
                    <strong>{r.title}</strong>
                    <span>{r.date}</span>
                    <small>{included ? "In collection" : r.medium}</small>
                  </button>
                );
              })}
          </div>
        </Modal>
      )}
      {modal === "source" && object && (
        <Modal title={`Object ${object.id}`} onClose={() => setModal("")}>
          <div className="source-detail">
            {artwork(object, object.title)}
            <h3>{object.title}</h3>
            <dl>
              {[
                ["Maker", object.artist || "Not supplied"],
                ["Date", object.date],
                ["Medium", object.medium],
                ["Dimensions", object.dimensions],
                ["Credit", object.credit],
                ["Accession", object.accession],
                ["Image rights", "isPublicDomain: true · CC0"],
                ["Metadata SHA-256", object.metadataSha256],
                ["Image SHA-256", object.imageSha256],
              ].map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </React.Fragment>
              ))}
            </dl>
            <div className="link-row">
              <a href={object.objectURL} target="_blank" rel="noreferrer">
                Publisher record
              </a>
              <a href={`/api/source/${object.id}`}>
                Download exact source JSON
              </a>
            </div>
            <p className="meta">
              Museum metadata and image bytes are retained unchanged. Captions
              and collection ordering are authored separately.
            </p>
          </div>
        </Modal>
      )}
      {modal === "publish" && (
        <Modal title="Publish collection" onClose={() => setModal("")}>
          <div className="dialog-body">
            <p>
              {content!.items.length} objects from saved draft{" "}
              {workspace!.draftRevision}. This creates a permanent revision and
              updates the public gallery.
            </p>
            <label>
              Publication note
              <textarea
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={busy || !note.trim()}
              onClick={() => publish()}
            >
              Publish saved draft
            </button>
            {retry && (
              <button disabled={busy} onClick={() => executePublication(retry)}>
                Retry last publication request
              </button>
            )}
          </div>
        </Modal>
      )}
      {modal === "history" && (
        <Modal title="Publication history" onClose={() => setModal("")}>
          <div className="dialog-body">
            <p className="meta">
              Restoring creates a new publication. The editable draft stays
              unchanged.
            </p>
            <label>
              Restoration note
              <textarea
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            {history.length === 0 && <p>No publications yet.</p>}
            <ol className="history">
              {history.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>Publication {p.id}</strong>
                    <span>
                      {p.kind === "rollback"
                        ? `Restored publication ${p.restoredFrom}`
                        : `Draft ${p.draftRevision}`}{" "}
                      · {new Date(p.createdAt).toLocaleString()}
                    </span>
                    <p>{p.note}</p>
                  </div>
                  <div className="link-row">
                    <a
                      href={`/api/public/publications/${p.id}?download=1`}
                      download={`collection-${p.id}.json`}
                    >
                      JSON
                    </a>
                    <button
                      disabled={
                        busy ||
                        !note.trim() ||
                        p.id === workspace?.publicationId
                      }
                      onClick={() => publish(p.id)}
                    >
                      Restore
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            {retry && (
              <button disabled={busy} onClick={() => executePublication(retry)}>
                Retry last publication request
              </button>
            )}
          </div>
        </Modal>
      )}
      {modal === "api" && (
        <Modal title="API inspector" wide onClose={() => setModal("")}>
          <div className="dialog-body">
            <p className="meta">
              Actual requests from this tab. Publication retries retain their
              original key, body and precondition.
            </p>
            <p>
              <a href="/api/openapi" target="_blank" rel="noreferrer">
                Collection OpenAPI contract
              </a>
            </p>
            <div className="api-traces">
              {traces.map((trace, index) => (
                <details key={index} open={index === 0}>
                  <summary>
                    <code>
                      {trace.method} {trace.path}
                    </code>
                    <span>
                      {trace.status} · {trace.milliseconds} ms
                    </span>
                  </summary>
                  <dl>
                    <dt>If-Match</dt>
                    <dd>{trace.precondition ?? "Not sent"}</dd>
                    <dt>Response ETag</dt>
                    <dd>{trace.etag ?? "Not supplied"}</dd>
                    {trace.key && (
                      <>
                        <dt>Idempotency-Key</dt>
                        <dd>{trace.key}</dd>
                      </>
                    )}
                  </dl>
                  <h3>Request</h3>
                  <pre>{JSON.stringify(trace.request, null, 2)}</pre>
                  <h3>Response</h3>
                  <pre>{JSON.stringify(trace.response, null, 2)}</pre>
                </details>
              ))}
            </div>
          </div>
        </Modal>
      )}
      {modal === "provenance" && (
        <Modal title="Source snapshot" onClose={() => setModal("")}>
          <div className="dialog-body">
            <h3>The Metropolitan Museum of Art</h3>
            <p>
              64 eligible objects from 80 requested IDs: the first 40 results
              for each title query, “vase” and “bowl”. Sixteen records were
              excluded.
            </p>
            <p>
              Retained metadata and public-domain JPEGs are verified before
              startup. This bounded selection is not a census of the museum
              collection.
            </p>
            <dl>
              <dt>Snapshot SHA-256</dt>
              <dd>{workspace?.sourceHash}</dd>
              <dt>License</dt>
              <dd>CC0-1.0 for eligible source records and images</dd>
            </dl>
            <div className="link-row">
              <a href="/api/source" download="met-snapshot.json">
                Download manifest
              </a>
              <a
                href="https://www.metmuseum.org/hubs/open-access"
                target="_blank"
                rel="noreferrer"
              >
                Open Access policy
              </a>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
