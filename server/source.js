import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { hash } from "./contracts.js";

export function loadSource(root) {
  const manifestBytes = readFileSync(resolve(root, "manifest.json"));
  const manifest = JSON.parse(manifestBytes);
  const catalog = new Map(),
    images = new Map();
  const readVerified = (name, digest) => {
    if (!/^(raw\/[a-z0-9-]+\.json|images\/[0-9]+\.jpg)$/u.test(name))
      throw new Error("Unexpected source path");
    const bytes = readFileSync(resolve(root, name));
    if (hash(bytes) !== digest)
      throw new Error(`Source integrity failure: ${name}`);
    return bytes;
  };
  const requested = new Set();
  for (const page of manifest.pages) {
    const response = JSON.parse(readVerified(page.file, page.sha256));
    if (
      response.objectIDs.length !== page.returned ||
      response.total !== page.matched ||
      page.returned > 40
    )
      throw new Error("Page count mismatch");
    response.objectIDs.forEach((id) => requested.add(id));
  }
  const accounted = new Set();
  for (const entry of [...manifest.records, ...manifest.excluded]) {
    if (accounted.has(entry.id) || !requested.has(entry.id))
      throw new Error("Duplicate or unrequested source record");
    accounted.add(entry.id);
    readVerified(entry.file, entry.sha256);
  }
  if (
    requested.size !== accounted.size ||
    requested.size !== manifest.unique_requested
  )
    throw new Error("Source completeness mismatch");
  for (const entry of manifest.records) {
    const record = JSON.parse(readVerified(entry.file, entry.sha256));
    if (
      record.objectID !== entry.id ||
      record.isPublicDomain !== true ||
      !record.primaryImageSmall ||
      record.primaryImageSmall !== entry.image.url
    )
      throw new Error("Image eligibility mismatch");
    const url = new URL(entry.image.url);
    if (
      url.protocol !== "https:" ||
      url.host !== "images.metmuseum.org" ||
      !url.pathname.startsWith("/CRDImages/") ||
      url.search ||
      url.hash
    )
      throw new Error("Invalid publisher image origin");
    const bytes = readVerified(entry.image.file, entry.image.sha256);
    if (
      bytes.length !== entry.image.bytes ||
      bytes.length > 5_000_000 ||
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes.at(-2) !== 255 ||
      bytes.at(-1) !== 217
    )
      throw new Error("Invalid retained JPEG");
    images.set(entry.id, bytes);
    catalog.set(entry.id, {
      id: entry.id,
      title: record.title,
      artist: record.artistDisplayName,
      date: record.objectDate,
      medium: record.medium,
      culture: record.culture,
      department: record.department,
      dimensions: record.dimensions,
      credit: record.creditLine,
      accession: record.accessionNumber,
      objectURL: record.objectURL,
      image: `/media/${entry.id}.jpg`,
      sourceImageURL: entry.image.url,
      metadataSha256: entry.sha256,
      imageSha256: entry.image.sha256,
      imageDimensions: entry.image.dimensions,
      isPublicDomain: true,
    });
  }
  return { catalog, images, manifest, hash: hash(manifestBytes) };
}
