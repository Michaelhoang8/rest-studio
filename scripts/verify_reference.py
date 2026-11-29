"""Independent Python reconstruction of retained Met source and Node/SQLite receipts."""

import argparse
import hashlib
import json
import sqlite3
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def verify_source():
    folder = ROOT / "source/met"
    raw_manifest = (folder / "manifest.json").read_bytes()
    manifest = json.loads(raw_manifest)
    requested = set()
    for page in manifest["pages"]:
        raw = (folder / page["file"]).read_bytes()
        assert digest(raw) == page["sha256"]
        content = json.loads(raw)
        assert content["total"] == page["matched"]
        assert len(content["objectIDs"]) == page["returned"] == 40
        requested.update(content["objectIDs"])
    accounted = set()
    records = {}
    image_bytes = 0
    for entry in manifest["records"] + manifest["excluded"]:
        assert entry["id"] not in accounted
        accounted.add(entry["id"])
        raw = (folder / entry["file"]).read_bytes()
        assert digest(raw) == entry["sha256"]
        record = json.loads(raw)
        if "image" not in entry:
            if "404" in entry["reason"]:
                assert record == {"message": "Not a valid object"}
            else:
                assert record.get("isPublicDomain") is not True or not record.get(
                    "primaryImageSmall"
                )
            continue
        assert type(record["objectID"]) is int and record["objectID"] == entry["id"]
        assert record["isPublicDomain"] is True
        assert record["primaryImageSmall"] == entry["image"]["url"]
        url = urlsplit(record["primaryImageSmall"])
        assert url.scheme == "https" and url.netloc == "images.metmuseum.org"
        assert url.path.startswith("/CRDImages/") and not url.query and not url.fragment
        picture = (folder / entry["image"]["file"]).read_bytes()
        assert digest(picture) == entry["image"]["sha256"]
        assert len(picture) == entry["image"]["bytes"] <= 5_000_000
        with Image.open(folder / entry["image"]["file"]) as image:
            assert image.format == "JPEG"
            assert [image.width, image.height] == entry["image"]["dimensions"]
            image.verify()
        image_bytes += len(picture)
        records[entry["id"]] = (record, entry)
    assert (
        requested == accounted and len(accounted) == manifest["unique_requested"] == 80
    )
    assert len(records) == 64
    for filename in ["docs/fonts.json", "docs/attribution.json"]:
        for entry in json.loads((ROOT / filename).read_bytes()):
            assert digest((ROOT / entry["file"]).read_bytes()) == entry["sha256"]
    return digest(raw_manifest), records, image_bytes


def verify_publication(value, drafts, publications, source_hash):
    row = publications[value["id"]]
    content = drafts[row["draft_id"]]
    assert value["draftRevision"] == row["draft_id"]
    assert value["content"] == json.loads(content["content"])
    assert (
        value["contentHash"]
        == content["content_hash"]
        == digest(content["content"].encode())
    )
    assert value["sourceHash"] == source_hash
    assert (
        value["kind"] == row["kind"] and value["restoredFrom"] == row["restored_from"]
    )
    assert value["note"] == row["note"] and value["createdAt"] == row["created_at"]
    assert value["etag"] == f'"publication-{row["id"]}-{content["content_hash"][:16]}"'


def verify_lifecycle(source_hash, records):
    evidence = json.loads((ROOT / "evidence/lifecycle.json").read_bytes())
    assert evidence["sourceHash"] == source_hash
    assert len(evidence["catalog"]) == 64
    mapping = {
        "title": "title",
        "artist": "artistDisplayName",
        "date": "objectDate",
        "medium": "medium",
        "culture": "culture",
        "department": "department",
        "dimensions": "dimensions",
        "credit": "creditLine",
        "accession": "accessionNumber",
        "objectURL": "objectURL",
    }
    for projected in evidence["catalog"]:
        record, entry = records[projected["id"]]
        for key, source in mapping.items():
            assert projected[key] == record[source], (projected["id"], key)
        assert projected["image"] == f"/media/{projected['id']}.jpg"
        assert projected["sourceImageURL"] == entry["image"]["url"]
        assert projected["metadataSha256"] == entry["sha256"]
        assert projected["imageSha256"] == entry["image"]["sha256"]
    tables = evidence["tables"]
    drafts = {row["id"]: row for row in tables["drafts"]}
    publications = {row["id"]: row for row in tables["publications"]}
    assert len(drafts) == len(publications) == len(tables["retries"]) == 3
    for record in drafts.values():
        assert record["content_hash"] == digest(record["content"].encode())
        content = json.loads(record["content"])
        assert len(content["items"]) == 6
        assert all(item["objectId"] in records for item in content["items"])
    for key in ["first", "second", "restored", "replay"]:
        verify_publication(
            evidence[key]["publication"], drafts, publications, source_hash
        )
    assert (
        evidence["restored"]["publication"]["contentHash"]
        == evidence["first"]["publication"]["contentHash"]
    )
    assert evidence["restored"]["publication"]["id"] == 3
    assert evidence["final"]["content"] == evidence["edited"]["content"]
    assert evidence["replay"]["replayed"] is True
    assert evidence["final"]["version"] == 6
    attempts = [
        (
            "reference-first-publication",
            "publish",
            evidence["saved"]["etag"],
            {"note": "Controlled first publication"},
        ),
        (
            "reference-second-publication",
            "publish",
            evidence["edited"]["etag"],
            {"note": "Controlled reordered publication"},
        ),
        (
            "reference-restore-publication",
            "rollback",
            evidence["second"]["workspace"]["etag"],
            {"note": "Controlled restoration", "publicationId": 1},
        ),
    ]
    retries = {row["key"]: row for row in tables["retries"]}
    for key, operation, tag, body in attempts:
        expected = canonical({"operation": operation, "tag": tag, "body": body})
        assert retries[key]["fingerprint"] == digest(expected.encode())
        verify_publication(
            json.loads(retries[key]["response"])["publication"],
            drafts,
            publications,
            source_hash,
        )
    return {
        "drafts": len(drafts),
        "publications": len(publications),
        "idempotency_records": len(retries),
        "final_workspace_version": 6,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", type=Path)
    parser.add_argument("--database", type=Path)
    parser.add_argument(
        "--output", type=Path, default=ROOT / "evidence/independent-reference.json"
    )
    args = parser.parse_args()
    source_hash, records, image_bytes = verify_source()
    proof = {
        "source_hash": source_hash,
        "requested_records": 80,
        "eligible_records": 64,
        "excluded_records": 16,
        "unchanged_jpeg_bytes": image_bytes,
        "projected_metadata_fields_per_record": 10,
        "workflow": verify_lifecycle(source_hash, records),
        "scope": "Independent Python source/hash/image eligibility, catalogue projection, immutable publication and idempotency fingerprint reconciliation. The Node implementation is not imported.",
    }
    if args.download:
        if not args.database:
            parser.error("--database is required with --download")
        with sqlite3.connect(
            f"file:{args.database.resolve().as_posix()}?mode=ro", uri=True
        ) as db:
            db.row_factory = sqlite3.Row
            drafts = {
                row["id"]: dict(row) for row in db.execute("SELECT * FROM drafts")
            }
            publications = {
                row["id"]: dict(row) for row in db.execute("SELECT * FROM publications")
            }
            assert (
                db.execute("SELECT value FROM metadata WHERE key='source'").fetchone()[
                    0
                ]
                == source_hash
            )
        raw = args.download.read_bytes()
        verify_publication(json.loads(raw), drafts, publications, source_hash)
        proof["download"] = {
            "sha256": digest(raw),
            "bytes": len(raw),
            "publication_id": json.loads(raw)["id"],
            "matches_database_and_source": True,
        }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(proof, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(json.dumps(proof))


if __name__ == "__main__":
    main()
