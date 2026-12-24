"""Run bounded local checks and retain exact command outcomes/source bindings."""

import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    npm = "npm.cmd" if os.name == "nt" else "npm"
    commands = [
        [npm, "run", "build"],
        [npm, "test"],
        ["node", "scripts/export_reference.mjs"],
        [sys.executable, "scripts/verify_reference.py"],
        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-v"],
        [sys.executable, "check_js.py"],
    ]
    folder = ROOT / ".runtime/check-logs"
    folder.mkdir(parents=True, exist_ok=True)
    results = []
    for index, command in enumerate(commands):
        start = time.monotonic()
        run = subprocess.run(
            command,
            cwd=ROOT,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=180,
        )
        raw = run.stdout
        (folder / f"{index}.log").write_bytes(raw)
        results.append(
            {
                "command": [
                    "python" if item == sys.executable else item for item in command
                ],
                "returncode": run.returncode,
                "seconds": round(time.monotonic() - start, 3),
                "transcript_sha256": hashlib.sha256(raw).hexdigest(),
                "output_tail": raw.decode("utf-8", errors="replace")[-1200:],
            }
        )
        print(f"{command[0]} {' '.join(command[1:])}: {run.returncode}", flush=True)
        if run.returncode:
            raise RuntimeError(raw.decode("utf-8", errors="replace")[-4000:])
    sources = {}
    for name in ["server", "web", "scripts", "tests", "portfolio", "public"]:
        for path in sorted((ROOT / name).rglob("*")):
            if (
                path.is_file()
                and path.suffix
                in {".js", ".mjs", ".cjs", ".tsx", ".css", ".html", ".py", ".json"}
                and "__pycache__" not in path.parts
            ):
                sources[path.relative_to(ROOT).as_posix()] = hashlib.sha256(
                    path.read_bytes().replace(b"\r\n", b"\n")
                ).hexdigest()
    evidence = {
        "verified_at": datetime.now(timezone.utc).isoformat(),
        "platform": sys.platform,
        "python": sys.version.split()[0],
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "checks": results,
        "source_hash_policy": "UTF-8 authored source bytes with CRLF normalized to LF; upstream museum/font bytes separately checked without normalization",
        "source_sha256": sources,
        "browser_scope": "These are local source/API tests. Actual browser captures and hosted Chromium evidence are separate.",
    }
    (ROOT / "evidence/local-checks.json").write_text(
        json.dumps(evidence, indent=2) + "\n", encoding="utf-8", newline="\n"
    )


if __name__ == "__main__":
    main()
