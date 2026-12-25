# Collection state and publication

The React/TypeScript client edits one bounded collection of 1–24 source objects. The Node 24 server owns a SQLite database and a separate Python Notes child. Source metadata and JPEGs are loaded from a verified immutable manifest; there is no client-supplied image URL or runtime museum request.

```mermaid
flowchart LR
  Met[Met API and supplied JPEGs] --> Acquire[Bounded offline acquisition]
  Acquire --> Source[Hashed source snapshot]
  Source --> Node[Node HTTP service]
  React[React editor] --> Node
  Node --> Draft[Immutable draft revisions]
  Draft --> Publication[Immutable publications]
  Publication --> Pointer[Current public pointer]
  Pointer --> Gallery[Public gallery]
  Node --> Notes[Owned loopback Python Notes service]
```

## Concurrency contract

`workspace` contains one monotonically increasing version, an editable draft revision and an optional public publication ID. The strong ETag includes the version and content hash. Every accepted content change, publication or restoration advances that version. A no-op save checks the precondition but does not create another draft.

`PUT /api/workspace` accepts one exact `If-Match` tag. Missing tags return 428, stale tags 412, and wildcard/weak/list tags 400. Validation and conditional writes execute inside `BEGIN IMMEDIATE`, so separate connections cannot both accept a stale version. The UI retains the rejected draft and offers explicit discard/reload. Session recovery retains its original precondition; a stale recovered draft cannot silently become current.

Publication and rollback require an idempotency key. The durable fingerprint binds the operation, normalized body and expected workspace ETag. A matching retry is resolved **before** checking the current workspace and returns the original publication and historical workspace receipt. The client then fetches the current workspace separately. Reusing a key with different content, operation or precondition returns 409. Keys are retained for the lifetime of this local database; there is no time-based expiry.

The publication row, public pointer, workspace version and retry receipt commit together. Failure before commit leaves all four unchanged. Tests inject an exception after insertion and separately terminate a child process at that point; reopening SQLite rolls back the interrupted transaction. These are local process-failure tests, not storage power-loss or distributed durability claims.

## Immutable history and rollback

Drafts, publications and retry receipts have SQLite triggers rejecting updates/deletes. A publication references a saved draft; unsaved client edits never appear in public reads. A rollback adds a publication referencing the selected historical draft and records `restored_from`. It changes the public pointer but leaves the editable draft untouched. Prior JSON endpoints remain available. Adding `?download=1` returns the same immutable publication with an explicit attachment header; the plain REST response remains JSON.

There is no destructive history operation. The local database owner can still replace files or remove triggers; immutability is an application contract, not a tamper-proof audit system.

## HTTP and source boundary

The server binds to 127.0.0.1. Host must match localhost or 127.0.0.1 with the actual port; supplied Origin must match that host. Mutation bodies require JSON, an explicit bounded Content-Length, strict UTF-8, no duplicate keys/nonfinite numbers/trailing JSON, and an absolute five-second body deadline. Connections and headers are bounded. Legacy mutation bodies keep their original 65,536-byte limit, and the gateway applies an independent ten-second absolute response deadline. No CORS permission is granted.

This is a **local demonstration**, without multiuser accounts, authorization roles, TLS termination or internet deployment hardening. “Public” means the published read model and gallery route, not a publicly hosted authenticated service. The original Notes API retains its separately configured API key.

All catalogue metadata and images are checked at startup and image bytes are held in memory. A source JSON download rechecks its hash immediately before returning the exact raw bytes. The database is bound to the snapshot hash and refuses a different snapshot. The image route accepts only an integer object ID from that catalogue. Acquisition accepts only the fixed HTTPS Met image origin/path, rejects redirects, bounds bytes, decodes JPEGs and retains originals unchanged.

## Legacy ownership

The Node process launches only its own Python child with an ephemeral loopback port, a separate SQLite path and hidden Windows window. A pipe ties its lifetime to the parent: stdin EOF shuts the Python server down, including after abrupt parent death. Graceful Node shutdown closes HTTP connections, ends that pipe and waits with a bounded fallback. The gateway prefixes Notes asset/API paths and Location headers; it does not replace the original Notes engine. `python run.py` still runs the original standalone server.

The collection API uses Node native SQLite synchronously. With at most 24 objects per draft and a small local catalogue this keeps transaction ownership straightforward. No throughput or horizontally scaled deployment claim is made.

## The front door

`server/door.js` handles visits. A booking checks the places left and writes itself down in one transaction, so two can't both take the last one. The code is made of six letters, shown once, and stored only as a salted scrypt hash.

Checking a ticket goes through two gates first. A pocket of tries for each address (a token bucket: five, then one back every ten seconds) answers 429 when it's empty. The desk itself checks one ticket at a time, lets 20 wait, and answers 503 at once to anyone past that. Both send `Retry-After`. The hashing happens on another thread, so the rest of the museum stays open while the desk is busy.
