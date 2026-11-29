# Source and rights

The source is the [Metropolitan Museum of Art Collection API](https://metmuseum.github.io/), acquired on 29 November 2026. The [Open Access policy](https://www.metmuseum.org/hubs/open-access) releases eligible public-domain images and basic collection data under CC0. The upstream repository license and README are retained at a pinned commit; exact URLs and hashes are in [attribution.json](attribution.json).

This is a **bounded editorial selection**: the first 40 IDs from each `v1.1/search` request with title queries `vase` and `bowl`, `hasImages=true`, `offset=0`. Search totals are retained but are not claimed as an imported census. These two pages returned 80 distinct IDs. Each requested object response was retained:

| Outcome                                                   | Records |
| --------------------------------------------------------- | ------: |
| Strict `isPublicDomain: true` and nonempty supplied image |      64 |
| Rights/image eligibility exclusion                        |      15 |
| Object detail endpoint returned 404                       |       1 |

`hasImages=true` does **not** establish reuse eligibility. The loader independently checks `isPublicDomain`, the supplied URL and the image hash for every included record. The 404 response is preserved as source evidence rather than converted into an invented object. Excluded records are never displayed in the image library.

[manifest.json](../source/met/manifest.json) records every request URL, exact response hash, search count, object ID, image URL, image dimensions and JPEG hash. The 64 unchanged JPEGs total 6,366,844 bytes. Names, dates, media, maker fields, accession numbers and credit lines are projected directly from the source. Missing maker fields stay missing; the UI can display the supplied culture or department instead.

Acquisition resumed an incomplete directory after a URL containing a literal space and a publisher 404 exposed boundary cases. The final manifest's `started_at` marks the final resumed attempt; some cached response bytes were retrieved earlier on the same date. It is not a per-response retrieval timestamp or an atomic publisher snapshot. The accepted manifest is never overwritten by the acquisition command. URL path spaces are percent-encoded for transport; the exact supplied image URL remains in the manifest.

The photographs are not AI-generated, cut out, recolored or cropped. `object-fit: contain` preserves the full supplied image. Collection titles, ordering, captions, alt descriptions and workflow notes are authored application content, separate from the publisher's original records. Source metadata and source links remain visible in the object drawer. Neither The Met nor the job's employer is affiliated with this project.

## Fonts and project license

Bodoni Moda and Karla are locally bundled from pinned Google Fonts commits under the SIL Open Font License. [fonts.json](fonts.json) records the URLs and hashes; original license bytes are in `public/fonts`. Application code uses [MIT](../LICENSE). The project's license does not replace the museum or font licenses.

## Job grounding

The official Lever API for CSC Generation / One Kings Lane's **Junior Software Engineer** role returned the full posting and application URL on 29 November 2026. Its API creation timestamp is 9 November 2026; that is not an independently confirmed posting or closing date. The role accepts early-career experience and describes React, TypeScript, Node REST, basic data models, testing and reliable responsive interfaces. The branded page returned 403 to extraction, which is recorded honestly in [job-source.json](job-source.json).

The museum catalogue is an adjacent content-publishing workflow for those skills. It deliberately contains no invented sales, prices, customer accounts or inventory, and does not claim to reproduce an employer's product.
