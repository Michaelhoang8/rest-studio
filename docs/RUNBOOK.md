# Run and inspect

Use Node **24.20.0** and Python **3.13**. Node's built-in SQLite is the collection database; Python's standard library runs the original Notes workspace. Neither requires a paid service, API key for museum access, cloud account or Docker.

```text
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:8911`. The first launch creates `.runtime/collections.sqlite3` with an unpublished six-object draft. Select a source object, edit its authored caption or image description, save, then publish with a note. The public gallery contains only the accepted publication.

To choose a separate workspace:

```text
node server/main.js --port 8911 --database .runtime/my-review.sqlite3
```

Stop with Ctrl+C. The Node server closes its owned Python child. Do not delete an active SQLite database or its WAL/SHM companions. For a file backup, stop the server first and copy the database and any retained sidecars together.

## Conflict and retry walkthrough

1. Open the editor in two independent tabs and load the same workspace.
2. Change a caption in the first tab and save.
3. Change a caption in the second tab and save. Its stale ETag produces 412 and retains the local draft.
4. Reload that stale tab: its recovered draft still has its original precondition. Use **Drop mine and use theirs** to explicitly adopt the accepted version.
5. Publish a saved draft. In history, **Try again** resends the original key/body/precondition; the existing publication is returned without another history row.
6. Save and publish a different ordering, then restore an earlier publication with a note. The history gains a new restoration row while the current editable draft stays unchanged.

**Under the hood** shows actual requests from the current tab, including preconditions, idempotency keys, status, response and elapsed time. These are observed local request times, not controlled performance benchmarks.

## Original Notes workspace

Set `NOTES_API_KEY` before starting the new server if you want to exercise `/legacy/`. Enter the same key in the Notes form. Without a configured key, that API deliberately returns 503. This environment variable is only for the preserved Notes API; the collection editor is a local single-user demonstration.

The unchanged original entry point remains available:

```text
python run.py --port 8000 --database data/notes.db
```

Its original OpenAPI contract is `/openapi.json` in standalone mode and `/legacy/openapi.json` through the gateway. The new collection contract is `/api/openapi`.

## Crowding the ticket desk

```text
node door/load.mjs      # about 10 minutes; leave the computer alone while it runs
node door/build.mjs     # pack door/index.html
```

It starts the real server twice, once with an endless line and once roped off at 20, and sends arrivals at random to each. Results go in `door/load.json`.

## Verification

```text
python -m pip install -r requirements-dev.txt
npm test
node scripts/export_reference.mjs
python scripts/verify_reference.py
python -m unittest discover -s tests -v
python check_js.py
npm run build
python -m ruff check scripts tests/test_reference.py
python -m ruff format --check scripts tests/test_reference.py
```

The exporter uses an isolated temporary database. Its captions and publication notes are explicitly labelled controlled workflow fixtures. The independent Python verifier checks all source rows/images, all projected metadata fields, every retained publication, restoration and retry fingerprint without importing the Node implementation. Mutation tests ensure the oracle rejects altered rights, metadata, hashes, revision counts and replay semantics.

For a real browser-downloaded publication, compare it to the local database and source:

```text
python scripts/verify_reference.py --download path/to/collection-1.json --database .runtime/review.sqlite3 --output runtime/download-check.json
```

Hosted CI runs the same data/API tests on Windows and Ubuntu, then a real Chromium workflow on Ubuntu 24.04 with Playwright 1.58.0. The hosted workflow exercises edit/save/publish/download, stale two-tab edits, session recovery, mobile width, dialog Escape and the legacy route. Actual local visual screenshots are captured separately in a local browser; no rendered mock screenshots are used.

## Acquire a new snapshot

Ordinary runs are offline. To inspect a new publisher response without modifying the accepted snapshot:

```text
python scripts/acquire.py .runtime/met-candidate
```

The destination must be new. `--resume` is allowed only for incomplete directories without a manifest. Completed snapshots cannot be overwritten. New snapshots may differ as the publisher updates metadata or search order; they require independent validation and a new collection database. Do not substitute one under an existing database binding.
