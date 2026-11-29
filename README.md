# REST Studio

A museum collection editor and versioned publication API built with **React, TypeScript, Node 24 and SQLite**. Arrange genuine Met Open Access objects, edit presentation text, save with a strong ETag, publish an immutable revision, and restore earlier content without rewriting history.

The source contains **64 eligible public-domain objects and unchanged JPEGs**, selected from 80 requested Met records. The editor is a local single-user demonstration. It contains no invented prices, sales or inventory.

![Collection editor with an authentic Met vase](docs/screenshots/editor.jpg)

## Run

Requires Node 24.20.0 and Python 3.13. Museum data and images are already included; ordinary use is offline.

```text
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:8911**. The first run creates an unpublished six-object draft. Save an edit, publish with a note, then open the public gallery. See the [runbook](docs/RUNBOOK.md) for separate databases, conflicts, retries and the preserved Notes API.

## What is implemented

- Image-led editor with object ordering, source library, authored captions and required image descriptions; responsive dark gallery with full, uncropped museum photographs.
- Strong `If-Match` preconditions for draft saves and publication actions. Stale edits return 412 and retain the unsaved draft, including after a reload.
- Publication idempotency bound to the operation, body and expected workspace revision. Exact retries return the original result; conflicting reuse returns 409.
- Append-only drafts, publications and retry receipts. Rollback creates a new publication referencing earlier content while leaving the editable draft unchanged.
- Actual request inspector, immutable JSON downloads, source-record downloads and an [OpenAPI contract](docs/openapi.json).
- Bounded acquisition, per-record rights eligibility, exact source/image hashes and startup verification. Runtime accepts only verified object IDs and serves images from the same origin.
- The original Python Notes API, tests and history remain available at `/legacy/`, including its API-key requirement and separate OpenAPI contract.

## Evidence

Local verification passes **26 Node tests and 34 Python tests**. The tests exercise real HTTP requests, two-connection stale writes, duplicate JSON, body deadlines, idempotency conflicts, immutable history and recovery after a child process exits inside an uncommitted transaction. The original 31 Python and 10 Node checks are included in those totals.

The [independent Python reconciliation](evidence/independent-reference.json) checks all 80 requested source responses, 64 image files, 640 projected metadata fields, three actual publication records and three retry fingerprints. The [retained lifecycle](evidence/lifecycle.json) clearly labels its authored captions and failure/retry exercises as controlled fixtures. Mutation tests challenge the verifier with altered rights, metadata, hashes and revision semantics.

The [CI workflow](.github/workflows/test.yml) runs Windows/Linux API and source checks, plus a real hosted Chromium edit/publish/download/conflict workflow. [Hosted run 46320787587](https://github.com/Michaelhoang8/rest-studio/actions/runs/46320787587) passed all three jobs on implementation commit `4cbaef8`; its [browser result](evidence/ci/browser-ci.json) and [run record](evidence/ci/run.json) are retained.

The [actual browser session](evidence/browser-session.json) added a seventh object, published two versions, retained a stale tab's rejected draft, restored publication 1 as publication 3, and replayed that restoration without another history row. Both native downloads match SQLite and the frozen source: [publication 2 proof](evidence/browser-download-2-verification.json) and [publication 3 proof](evidence/browser-download-verification.json). [Capture hashes and dimensions](docs/screenshots/manifest.json) identify all 12 images below.

<details>
<summary>Running workflow screenshots</summary>

![Verified object library](docs/screenshots/library.jpg)
![Original source record and image hashes](docs/screenshots/source.jpg)
![Verified source snapshot and eligibility](docs/screenshots/snapshot.jpg)
![Publishing a saved draft](docs/screenshots/publish.jpg)
![Public collection gallery](docs/screenshots/gallery.jpg)
![Immutable publication and restoration history](docs/screenshots/history.jpg)
![Stale edit retained after a conflict](docs/screenshots/conflict.jpg)
![Actual REST request inspector](docs/screenshots/api.jpg)
![Mobile collection editor](docs/screenshots/mobile.jpg)
![Mobile published gallery](docs/screenshots/mobile-gallery.jpg)
![Preserved Notes API workspace](docs/screenshots/legacy.jpg)

</details>

## Design and role fit

The warm charcoal workspace uses locally bundled **Bodoni Moda and Karla**. The object photograph is the main working surface; sequence and presentation controls stay in context. Public pages use a separate editorial arrangement. The original source images remain unchanged.

The project is grounded in CSC Generation / One Kings Lane's recent **Junior Software Engineer** posting: React/TypeScript interfaces, Node REST, data models, tests and responsive UI. The official Lever API was verified on 29 November 2026. [Job source and mapping](docs/job-source.json) distinguish that verification from a branded page that blocked extraction. This is an independent portfolio project, not an employer product.

- [Architecture and transaction contracts](docs/ARCHITECTURE.md)
- [Source selection, rights and limits](docs/PROVENANCE.md)
- [Runbook and failure walkthrough](docs/RUNBOOK.md)
- [Conversational interview guide](docs/INTERVIEW.md)
- [Archived original Notes documentation](docs/LEGACY.md)

Application code is [MIT licensed](LICENSE); Met data/images and bundled fonts retain their [separate licenses](docs/PROVENANCE.md). There is no claim of museum affiliation, production deployment, broad accessibility conformance or real customer outcomes.
