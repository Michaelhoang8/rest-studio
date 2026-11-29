"""Inventory final repository artifacts and real browser captures, without editing media."""

import hashlib
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def entry(path):
    raw = path.read_bytes()
    return {
        "file": path.relative_to(ROOT).as_posix(),
        "bytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
    }


def main():
    folder = ROOT / "docs/screenshots"
    if folder.exists() and not (folder / "manifest.json").exists():
        shots = []
        for path in sorted(folder.glob("*.jpg")):
            value = entry(path)
            with Image.open(path) as image:
                value["dimensions"] = [image.width, image.height]
                image.verify()
            shots.append(value)
        (folder / "manifest.json").write_text(
            json.dumps(
                {
                    "kind": "Actual running application screenshots captured through CUA by the root reviewer; source photographs are publisher originals, not generated artwork",
                    "captures": shots,
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
            newline="\n",
        )
    files = []
    for directory in [
        ".github",
        "docs",
        "evidence",
        "examples",
        "portfolio",
        "public",
        "scripts",
        "server",
        "source",
        "tests",
        "web",
    ]:
        for path in sorted((ROOT / directory).rglob("*")):
            if (
                path.is_file()
                and "__pycache__" not in path.parts
                and path.name != "inventory.json"
            ):
                files.append(entry(path))
    for name in [
        ".gitattributes",
        ".gitignore",
        "LICENSE",
        "README.md",
        "package.json",
        "package-lock.json",
        "tsconfig.json",
        "vite.config.js",
        "requirements-dev.txt",
        "run.py",
        "check_js.py",
        "extraction.json",
    ]:
        files.append(entry(ROOT / name))
    (ROOT / "evidence/inventory.json").write_text(
        json.dumps(
            {"schema": 1, "files": sorted(files, key=lambda x: x["file"])}, indent=2
        )
        + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"Inventoried {len(files)} files")


if __name__ == "__main__":
    main()
