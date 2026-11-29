"""Bounded official Met metadata/image acquisition; no runtime URL imports."""

import argparse
import datetime as dt
import hashlib
import io
import json
import time
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
API = "https://collectionapi.metmuseum.org/public/collection/"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError(
            "Redirect rejected; inspect a changed publisher endpoint explicitly"
        )


def get(url, limit):
    parts = urllib.parse.urlsplit(url)
    request_url = urllib.parse.urlunsplit(
        parts._replace(path=urllib.parse.quote(parts.path, safe="/%:,@-._~"))
    )
    request = urllib.request.Request(
        request_url, headers={"User-Agent": "REST-Studio-Open-Access-Study/2.0"}
    )
    with urllib.request.build_opener(NoRedirect()).open(
        request, timeout=35
    ) as response:
        raw = response.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("Source exceeds byte limit")
    time.sleep(0.15)
    return raw


def image_url(value):
    if not isinstance(value, str) or not value:
        raise ValueError("Missing supplied image URL")
    url = urllib.parse.urlsplit(value)
    if (
        url.scheme != "https"
        or url.netloc != "images.metmuseum.org"
        or not url.path.startswith("/CRDImages/")
        or url.query
        or url.fragment
    ):
        raise ValueError("Image URL outside fixed publisher origin/path")
    return value


def acquire(destination, resume=False):
    if (destination / "manifest.json").exists():
        raise ValueError("Accepted snapshot cannot be overwritten")
    destination.mkdir(parents=True, exist_ok=resume)
    (destination / "raw").mkdir(exist_ok=resume)
    (destination / "images").mkdir(exist_ok=resume)

    def cached(url, name, limit):
        path = destination / name
        if path.exists():
            return path.read_bytes()
        raw = get(url, limit)
        path.write_bytes(raw)
        return raw

    manifest = {
        "schema": 1,
        "started_at": dt.datetime.now(dt.UTC).isoformat(),
        "publisher": "The Metropolitan Museum of Art",
        "license": "CC0-1.0",
        "scope": "First 40 search IDs for each title query vase and bowl, deduplicated; all eligible responses retained. Not a collection census or atomic publisher snapshot.",
        "pages": [],
        "records": [],
        "excluded": [],
    }
    ids = []
    for query in ["vase", "bowl"]:
        url = (
            API
            + "v1.1/search?"
            + urllib.parse.urlencode(
                {
                    "q": query,
                    "title": "true",
                    "hasImages": "true",
                    "limit": 40,
                    "offset": 0,
                }
            )
        )
        name = f"raw/search-{query}.json"
        raw = cached(url, name, 1_000_000)
        page = json.loads(raw)
        if not isinstance(page.get("objectIDs"), list) or len(page["objectIDs"]) > 40:
            raise ValueError("Unexpected paginated search response")
        manifest["pages"].append(
            {
                "url": url,
                "file": name,
                "sha256": sha(raw),
                "matched": page["total"],
                "returned": len(page["objectIDs"]),
            }
        )
        ids.extend(page["objectIDs"])
    for object_id in dict.fromkeys(ids):
        if type(object_id) is not int or object_id <= 0:
            raise ValueError("Unexpected object ID")
        url = API + f"v1/objects/{object_id}"
        name = f"raw/{object_id}.json"
        try:
            raw = cached(url, name, 1_000_000)
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            raw = error.read(1_000_000)
            (destination / name).write_bytes(raw)
            manifest["excluded"].append(
                {
                    "id": object_id,
                    "url": url,
                    "file": name,
                    "sha256": sha(raw),
                    "reason": "Object endpoint returned HTTP 404",
                }
            )
            continue
        record = json.loads(raw)
        if record.get("message") == "Not a valid object":
            manifest["excluded"].append(
                {
                    "id": object_id,
                    "url": url,
                    "file": name,
                    "sha256": sha(raw),
                    "reason": "Object endpoint returned HTTP 404",
                }
            )
            continue
        if record.get("objectID") != object_id:
            raise ValueError("Source ID mismatch")
        entry = {"id": object_id, "url": url, "file": name, "sha256": sha(raw)}
        if record.get("isPublicDomain") is not True or not record.get(
            "primaryImageSmall"
        ):
            manifest["excluded"].append(
                {
                    **entry,
                    "reason": "isPublicDomain is not true or supplied image is empty",
                }
            )
            continue
        supplied = image_url(record["primaryImageSmall"])
        filename = f"images/{object_id}.jpg"
        picture = cached(supplied, filename, 5_000_000)
        with Image.open(io.BytesIO(picture)) as image:
            if (
                image.format != "JPEG"
                or not 1 <= image.width * image.height <= 12_000_000
            ):
                raise ValueError("Unexpected image format/dimensions")
            dimensions = [image.width, image.height]
            image.verify()
        manifest["records"].append(
            {
                **entry,
                "image": {
                    "url": supplied,
                    "file": filename,
                    "sha256": sha(picture),
                    "bytes": len(picture),
                    "dimensions": dimensions,
                },
            }
        )
        print(
            f"{object_id}: {record['title']} ({len(manifest['records'])} eligible)",
            flush=True,
        )
    manifest["finished_at"] = dt.datetime.now(dt.UTC).isoformat()
    manifest["unique_requested"] = len(set(ids))
    (destination / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(
        f"Snapshot complete: {len(manifest['records'])} eligible / {len(set(ids))} requested"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "destination",
        type=Path,
        help="New directory; existing accepted snapshots are never overwritten",
    )
    parser.add_argument(
        "--resume",
        action="store_true",
        help="Resume only an incomplete directory without a manifest",
    )
    args = parser.parse_args()
    acquire(args.destination, args.resume)
