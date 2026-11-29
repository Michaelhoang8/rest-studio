# Explaining the project

“I built a museum collection editor with a React and TypeScript front end and a Node REST API. It uses real Met Open Access records and photographs. The interesting part is publication correctness: edits belong to a private local draft, and publishing creates an immutable revision. If two tabs edit the same version, a strong ETag prevents the second tab from overwriting the first. Retrying a publication returns the original result instead of creating a duplicate. Restoring an older version creates another history entry, so the previous publications remain intact. I tested those boundaries over HTTP, interrupted a process during a transaction, and wrote an independent Python verifier for the source data and publication history.”

## Useful follow-up answers

**Where did the data come from?** Two bounded official Met API searches returned 80 IDs. I retained all object responses and only included the 64 with strict public-domain eligibility and a supplied image. Images and raw metadata are stored unchanged with SHA-256 hashes. Fifteen records failed image/rights eligibility and one object endpoint returned 404.

**Why use an ETag?** The version represents the workspace, including both draft changes and publication actions. `If-Match` checks and updates occur in one SQLite write transaction. A stale editor gets 412, keeps its draft and must explicitly reload. I also kept that original precondition when recovering a draft after a page reload.

**What makes a retry safe?** The idempotency key is bound to the operation, normalized body and expected revision. The response is stored in the same transaction as the new publication and pointer update. A later retry checks the durable key before checking the now-changed workspace. It returns the original receipt; the client fetches the current workspace separately.

**How is rollback different from editing history?** It creates a new publication pointing to an earlier immutable draft. The previous history and the current editable draft remain untouched. That distinction matters when a restoration is immediately followed by more editing.

**What did failure testing prove?** An injected exception and a separate abrupt child exit after insertion but before commit left no partial publication, pointer or retry receipt. A fresh retry then committed exactly one publication. That demonstrates local transaction recovery, not arbitrary disk power-loss safety or a distributed production deployment.

**Why Node SQLite?** The role emphasized Node REST and basic data models. This bounded local workflow benefits from real SQL transactions without a heavyweight service. Its synchronous access is intentional for a small single-user app; I have not claimed a large-load benchmark.

**How did you check the data?** Python independently reads every raw object and JPEG, checks rights and source counts, reconstructs all projected metadata and validates content hashes and retry fingerprints from the retained SQLite workflow export. Deliberate mutations verify that the checker actually rejects incorrect evidence.

**What is still limited?** There is one local collection, no multiuser authorization or cloud deployment, and no transaction or sales system. The API does not make a museum-wide completeness claim. Alt descriptions are editable and focus behavior is exercised, but the tool is not presented as fully WCAG conformant. A production version would need identity, authorization, operational monitoring, backups and a reviewed deployment model.

The [job mapping](job-source.json) describes the actual early-career role used as a reference. Discuss the code and tests you can demonstrate; do not imply employment, production ownership, museum affiliation or real customer outcomes.
