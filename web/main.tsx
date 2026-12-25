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
        <button onClick={onClose} aria-label="Close">
          Close
        </button>
      </header>
      {children}
    </dialog>
  );
}
type Slot = { time: string; left: number };
type Ticket = { visit: number; code: string; time: string; people: number };
function Visit() {
  const [day, setDay] = useState(() =>
    new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA"),
  );
  const [slots, setSlots] = useState<Slot[]>([]),
    [people, setPeople] = useState(2),
    [ticket, setTicket] = useState<Ticket | null>(null),
    [said, setSaid] = useState(""),
    [busy, setBusy] = useState(false);
  const load = async (signal?: AbortSignal) => {
    const response = await fetch(`/api/visits?day=${day}`, { signal });
    const body = await response.json();
    if (response.ok) setSlots(body.times);
    else setSaid(body.error);
  };
  useEffect(() => {
    const stop = new AbortController();
    setSaid("");
    load(stop.signal).catch(() => {
      if (!stop.signal.aborted) setSaid("Can’t reach the ticket desk");
    });
    return () => stop.abort();
  }, [day]);
  async function book(time: string) {
    setBusy(true);
    setSaid("");
    try {
      const response = await fetch("/api/visits", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ day, time, people }),
      });
      const body = await response.json();
      if (response.ok) setTicket(body);
      else setSaid(body.error);
      await load();
    } catch {
      setSaid("Can’t reach the ticket desk");
    } finally {
      setBusy(false);
    }
  }
  async function arrive() {
    if (!ticket) return;
    const response = await fetch("/api/visits/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visit: ticket.visit, code: ticket.code }),
    });
    const body = await response.json();
    setSaid(
      !response.ok
        ? body.error
        : body.alreadyIn
          ? "You’re in already"
          : "In you go",
    );
  }
  return (
    <section className="visit" aria-labelledby="visit-title">
      <h2 id="visit-title">Come and see it</h2>
      <p>Free, but pick a time. 40 people every half hour.</p>
      <div className="visit-set">
        <label>
          Day
          <input
            type="date"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </label>
        <label>
          People
          <input
            type="number"
            min={1}
            max={6}
            value={people}
            onChange={(e) => setPeople(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="times">
        {slots.map((slot) => (
          <button
            key={slot.time}
            disabled={busy || slot.left < people}
            onClick={() => book(slot.time)}
          >
            <b>{slot.time}</b>
            <span>{slot.left ? `${slot.left} left` : "Full"}</span>
          </button>
        ))}
      </div>
      <p role="status" className="said">
        {said}
      </p>
      {ticket && (
        <div className="ticket">
          <div>
            <span>
              Visit {ticket.visit}, {ticket.time}, {ticket.people}{" "}
              {ticket.people === 1 ? "person" : "people"}
            </span>
            <b>{ticket.code}</b>
          </div>
          <button onClick={arrive}>Show it at the desk</button>
        </div>
      )}
    </section>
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
      setNotice("Saved");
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
      setNotice("Here’s the saved one");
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
        result.replayed
          ? "That one had already gone up"
          : `Version ${result.publication.id} is up on the wall`,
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
          Put on a show
        </a>
        <nav aria-label="Pages">
          <a href="/" aria-current={!gallery ? "page" : undefined}>
            Hang it
          </a>
          <a href="/gallery" aria-current={gallery ? "page" : undefined}>
            See it
          </a>
          <a href="/queue">Mind the queue</a>
        </nav>
        <button onClick={() => setModal("api")}>Under the hood</button>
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
                ? "Somebody saved a newer version while you were working. Yours is still here. Look it over before you drop it."
                : "Here’s what you were working on. It isn’t saved yet.")}
          </span>
          {conflict && (
            <button disabled={busy} onClick={reload}>
              Drop mine and use theirs
            </button>
          )}
        </div>
      )}
      {gallery ? (
        <main className="gallery">
          {publication ? (
            <>
              <div className="gallery-title">
                <h1>{publication.content.title}</h1>
                {publication.content.introduction && (
                  <p>{publication.content.introduction}</p>
                )}
                <p className="meta">
                  Everything here is from The Metropolitan Museum of Art.
                </p>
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
                          aria-label={`More about ${r.title}`}
                        >
                          {artwork(r, i.alt)}
                        </button>
                        <div className="object-caption">
                          <h2>{r.title}</h2>
                          <p>{r.artist || r.culture || r.department}</p>
                          <p>
                            {r.date}. {r.medium}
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
                            More about it
                          </button>
                        </div>
                      </article>
                    )
                  );
                })}
              </div>
              <footer className="gallery-footer">
                <span>Version {publication.id}</span>
                <a
                  href={`/api/public/publications/${publication.id}?download=1`}
                  download={`collection-${publication.id}.json`}
                >
                  Save this version
                </a>
              </footer>
              <Visit />
            </>
          ) : (
            <div className="empty">
              <h1>Nothing’s up yet</h1>
              <p>Hang something first, then open the doors.</p>
              <a href="/">Hang a show</a>
            </div>
          )}
        </main>
      ) : !content || !workspace ? (
        <main className="empty">
          <h1>{error ? "Can’t get in" : "Unlocking"}</h1>
          <p>{error ? "Is the server running?" : "One second."}</p>
        </main>
      ) : (
        <main className="editor">
          <aside className="sequence">
            <div className="sequence-heading">
              <h2>On the wall</h2>
              <span>{content.items.length} of 24</span>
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
              Add something
            </button>
            <div className="sequence-footer">
              <button onClick={() => setModal("history")}>
                Past versions <span>{history.length}</span>
              </button>
              <button onClick={() => setModal("provenance")}>
                Where it’s all from
              </button>
              <a href="/legacy/">Notes</a>
            </div>
          </aside>
          <section className="canvas">
            <div className="canvas-top">
              <div>
                <h1>{content.title}</h1>
                <span className="meta">
                  {dirty ? "Not saved yet. " : "Saved. "}
                  {workspace.publicationId
                    ? `Version ${workspace.publicationId} is on show.`
                    : "Nobody can see it yet."}
                </span>
              </div>
              <div className="save-actions">
                <button onClick={save} disabled={busy || !dirty || conflict}>
                  Save
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    setNote("");
                    setModal("publish");
                  }}
                  disabled={busy || dirty || conflict}
                >
                  Open the doors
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
                    <span className="meta">{object.date}</span>
                  </div>
                  <button onClick={() => setModal("source")}>
                    More about it
                  </button>
                </div>
              </>
            )}
            <details className="collection-settings">
              <summary>Name of the show</summary>
              <label>
                Name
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
                A few words by the door <span>if you like</span>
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
                  <h2>The card beside it</h2>
                </div>
                <label>
                  For people who can’t see it
                  <textarea
                    value={item.alt}
                    maxLength={300}
                    disabled={busy}
                    onChange={(e) => editItem({ alt: e.target.value })}
                  />
                </label>
                <label>
                  What the card says <span>if you like</span>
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
                  Take it down
                </button>
                <div className="rights">
                  <p>Free for anyone to use.</p>
                  <p className="meta">{object.credit}</p>
                  <a href={object.objectURL} target="_blank" rel="noreferrer">
                    See it at The Met
                  </a>
                </div>
              </>
            )}
          </aside>
        </main>
      )}
      {modal === "library" && (
        <Modal title="Add something" wide onClose={() => setModal("")}>
          <div className="library-filter">
            <label>
              Look for
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="blue, silver, 1890"
              />
            </label>
            <span className="meta">{catalog.length} to choose from</span>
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
                    <small>{included ? "On the wall already" : r.medium}</small>
                  </button>
                );
              })}
          </div>
        </Modal>
      )}
      {modal === "source" && object && (
        <Modal title="More about it" onClose={() => setModal("")}>
          <div className="source-detail">
            {artwork(object, object.title)}
            <h3>{object.title}</h3>
            <dl>
              {[
                ["Made by", object.artist || "Nobody knows"],
                ["Date", object.date],
                ["Made of", object.medium],
                ["Size", object.dimensions],
                ["Given by", object.credit],
                ["Museum number", object.accession],
                ["Who can use it", "Anyone (CC0)"],
                ["Fingerprint of the record", object.metadataSha256],
                ["Fingerprint of the photo", object.imageSha256],
              ].map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </React.Fragment>
              ))}
            </dl>
            <div className="link-row">
              <a href={object.objectURL} target="_blank" rel="noreferrer">
                See it at The Met
              </a>
              <a href={`/api/source/${object.id}`}>Save the museum’s record</a>
            </div>
            <p className="meta">
              The museum’s photo and record are kept exactly as they came.
            </p>
          </div>
        </Modal>
      )}
      {modal === "publish" && (
        <Modal title="Open the doors" onClose={() => setModal("")}>
          <div className="dialog-body">
            <p>
              {content!.items.length} things go on show for everyone. This
              version is kept for good, so you can always come back to it.
            </p>
            <label>
              Note to yourself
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
              Open the doors
            </button>
            {retry && (
              <button disabled={busy} onClick={() => executePublication(retry)}>
                Try again
              </button>
            )}
          </div>
        </Modal>
      )}
      {modal === "history" && (
        <Modal title="Past versions" onClose={() => setModal("")}>
          <div className="dialog-body">
            <p className="meta">
              Bringing one back puts it up as a new version. What you’re working
              on now stays as it is.
            </p>
            <label>
              Note to yourself
              <textarea
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            {history.length === 0 && <p>None yet.</p>}
            <ol className="history">
              {history.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>Version {p.id}</strong>
                    <span>
                      {p.kind === "rollback"
                        ? `Version ${p.restoredFrom} again. `
                        : ""}
                      {new Date(p.createdAt).toLocaleString()}
                    </span>
                    <p>{p.note}</p>
                  </div>
                  <div className="link-row">
                    <a
                      href={`/api/public/publications/${p.id}?download=1`}
                      download={`collection-${p.id}.json`}
                    >
                      Save it
                    </a>
                    <button
                      disabled={
                        busy ||
                        !note.trim() ||
                        p.id === workspace?.publicationId
                      }
                      onClick={() => publish(p.id)}
                    >
                      Bring it back
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            {retry && (
              <button disabled={busy} onClick={() => executePublication(retry)}>
                Try again
              </button>
            )}
          </div>
        </Modal>
      )}
      {modal === "api" && (
        <Modal title="Under the hood" wide onClose={() => setModal("")}>
          <div className="dialog-body">
            <p className="meta">
              Every time this page asks the server for something, it shows up
              here.
            </p>
            <p>
              <a href="/api/openapi" target="_blank" rel="noreferrer">
                Everything the server can do (OpenAPI)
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
                      {trace.status}, {trace.milliseconds} ms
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
        <Modal title="Where it’s all from" onClose={() => setModal("")}>
          <div className="dialog-body">
            <h3>The Metropolitan Museum of Art</h3>
            <p>
              64 things from the museum’s open collection: what came up first
              for “vase” and “bowl”. Sixteen more were left out because their
              photos aren’t free to use.
            </p>
            <dl>
              <dt>Fingerprint</dt>
              <dd>{workspace?.sourceHash}</dd>
              <dt>Who can use it</dt>
              <dd>Anyone (CC0)</dd>
            </dl>
            <div className="link-row">
              <a href="/api/source" download="met-snapshot.json">
                Save the full list
              </a>
              <a
                href="https://www.metmuseum.org/hubs/open-access"
                target="_blank"
                rel="noreferrer"
              >
                The Met’s rules
              </a>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
