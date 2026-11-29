# Executed verification

Final local source/API checks ran on Windows with Node 24.20.0 and Python 3.13.17. [local-checks.json](../evidence/local-checks.json) records exact commands, return codes, output tails, transcript hashes and normalized source hashes.

| Check                                            | Observed result                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------- |
| TypeScript and production Vite build             | Pass                                                                              |
| Node tests, including preserved original tests   | 26 passed                                                                         |
| Python tests, including preserved original tests | 34 passed                                                                         |
| Preserved legacy JavaScript syntax               | Pass                                                                              |
| Independent source and lifecycle reconciliation  | 80 responses, 64 JPEGs, 640 metadata fields, 3 drafts/publications/retry receipts |
| Ruff 0.14.6 check and format                     | Pass                                                                              |
| Working-tree whitespace check                    | Pass                                                                              |

The API tests use temporary SQLite databases and real loopback HTTP servers. They cover strong preconditions, stale writes from separate connections, immutable records, exact idempotent replay, conflicting key reuse, malformed JSON, absolute body deadlines, bodyless legacy DELETE/OPTIONS, GET/HEAD framing and an upstream response that continues dripping bytes beyond its absolute deadline. An abrupt child exit inside a transaction leaves no accepted partial publication; the next retry succeeds exactly once.

The independent Python checker does not import the Node implementation. It verifies every source hash and image eligibility decision, decodes all retained JPEGs, reconstructs projected museum fields and checks publication content hashes and request fingerprints. Deliberate changes to rights, metadata, content hashes, history size and replay state are rejected by mutation tests.

## Actual browser evidence

The root reviewer operated the running app through the in-app browser. The [session record](../evidence/browser-session.json) distinguishes genuine publisher records from authored review text. Observed actions include adding object 16755, saving draft 2, publishing revision 1, saving a newer title, rejecting a stale second tab, publishing revision 2, restoring publication 1 as revision 3, and replaying the restoration without creating another row. The editable title remains **Porcelain & glass** while the public title is **Vases & bowls**.

Native downloaded publications are retained unchanged:

- [Publication 2](../evidence/browser-publication-2.json): 1,235 bytes; independently matches the database and source in [its proof](../evidence/browser-download-2-verification.json).
- [Publication 3](../evidence/browser-publication-3.json): 1,240 bytes; independently matches the database and source in [its proof](../evidence/browser-download-verification.json).

Twelve [actual screenshots](screenshots/manifest.json) show the editor, library, source record, snapshot, publication, gallery, history, conflict, API trace, mobile editor/gallery and legacy Notes workspace. Requested desktop viewport was 1280 × 720; browser JPEG dimensions and full-page heights are retained separately. Mobile used 390 × 844 with a 375-pixel document width and no page overflow. Main fonts were loaded and final main-page console checks reported no errors. The final legacy capture shows GET 200 retrieving the note created earlier through POST 201, after its contrast correction.

The download bridge initially did not emit a download event for an anchor-only download. The final API adds an explicit attachment header for `?download=1`, preserves plain JSON behavior, and is covered by a header/body equality regression. Legacy muted labels were also corrected after actual visual review. These resolved observations are not presented as initially passing behavior.

## Scope

The [peer review](../evidence/independent-review.json) is an independent source review, not another execution of the owner's tests. Hosted [run 46320787587](https://github.com/Michaelhoang8/rest-studio/actions/runs/46320787587) passed Windows, Linux and Chromium on implementation commit `4cbaef8`. The [actual browser result](../evidence/ci/browser-ci.json), [downloaded CI publication](../evidence/ci/ci-publication.json) and [run record](../evidence/ci/run.json) are retained. Local process-crash recovery is not a claim about physical disk failure, production deployment, multiuser security or universal accessibility conformance.
