"""Hosted CI Chromium workflow. Local visual evidence is captured separately in a local browser."""

import json
import os
import re
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:18911"


def main():
    (ROOT / "runtime").mkdir(exist_ok=True)
    report = {
        "engine": "Actual Chromium via Playwright 1.58.0 in hosted CI",
        "checks": [],
    }
    with tempfile.TemporaryDirectory() as directory:
        process = subprocess.Popen(
            [
                "node",
                "server/main.js",
                "--port",
                "18911",
                "--database",
                str(Path(directory) / "browser.sqlite3"),
            ],
            cwd=ROOT,
            env={**os.environ, "NOTES_API_KEY": "browser-test-key"},
        )
        try:
            for _ in range(80):
                try:
                    urllib.request.urlopen(BASE + "/api/catalog", timeout=1).close()
                    break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("Preview did not start")
            with sync_playwright() as p:
                browser = p.chromium.launch()
                context = browser.new_context(
                    viewport={"width": 1440, "height": 1000}, reduced_motion="reduce"
                )
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(BASE)
                expect(
                    page.get_by_role("heading", name="Vases & bowls", exact=True)
                ).to_be_visible()
                page.get_by_label("What the card says", exact=False).fill(
                    "CI-authored caption; original museum metadata retained."
                )
                page.get_by_role("button", name="Save", exact=True).click()
                expect(page.get_by_role("status")).to_contain_text("Saved")
                report["checks"].append("Boot, edit and strong-ETag save")
                page.get_by_role("button", name="Open the doors", exact=True).click()
                page.get_by_label("Note to yourself").fill(
                    "Controlled browser publication"
                )
                page.get_by_role("dialog").get_by_role(
                    "button", name="Open the doors"
                ).click()
                expect(page.get_by_role("status")).to_contain_text("Version 1")
                page.get_by_role("link", name="See it", exact=True).click()
                expect(
                    page.get_by_role("heading", name="Vases & bowls", exact=True)
                ).to_be_visible()
                expect(page.locator(".gallery-grid article")).to_have_count(6)
                with page.expect_download() as downloaded:
                    page.get_by_role("link", name="Save this version").click()
                path = ROOT / "runtime/ci-publication.json"
                downloaded.value.save_as(path)
                assert json.loads(path.read_bytes())["id"] == 1
                report["checks"].append(
                    "Actual publication, public-only gallery and browser download"
                )
                page.goto(BASE)
                expect(
                    page.get_by_role("heading", name="Vases & bowls", exact=True)
                ).to_be_visible()
                second = context.new_page()
                second.goto(BASE)
                expect(
                    second.get_by_role("heading", name="Vases & bowls", exact=True)
                ).to_be_visible()
                second.get_by_label("What the card says", exact=False).fill(
                    "Second editor accepted caption"
                )
                second.get_by_role("button", name="Save", exact=True).click()
                expect(second.get_by_role("status")).to_contain_text("Saved")
                page.get_by_label("What the card says", exact=False).fill(
                    "Stale draft retained"
                )
                page.get_by_role("button", name="Save", exact=True).click()
                expect(page.get_by_role("alert")).to_contain_text("changed")
                expect(
                    page.get_by_label("What the card says", exact=False)
                ).to_have_value("Stale draft retained")
                page.reload()
                expect(
                    page.get_by_role("button", name="Save", exact=True)
                ).to_be_disabled()
                expect(
                    page.get_by_label("What the card says", exact=False)
                ).to_have_value("Stale draft retained")
                page.get_by_role("button", name="Drop mine and use theirs").click()
                expect(
                    page.get_by_label("What the card says", exact=False)
                ).to_have_value("Second editor accepted caption")
                report["checks"].append(
                    "Two-tab stale conflict and reload-safe unsaved draft retention"
                )
                page.set_viewport_size({"width": 390, "height": 844})
                assert page.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth"
                )
                page.get_by_role("button", name="More about it", exact=True).click()
                expect(page.get_by_role("dialog")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page.get_by_role("dialog")).to_have_count(0)
                report["checks"].append("Mobile width and native dialog Escape")
                page.goto(BASE + "/legacy/")
                expect(
                    page.get_by_role("button", name="Send request", exact=True)
                ).to_be_visible()
                assert "Text" in page.locator("body").evaluate(
                    "node=>getComputedStyle(node).fontFamily"
                )
                page.goto(BASE + "/gallery")
                page.locator(".times button").nth(2).click()
                expect(page.locator(".ticket b")).to_have_text(re.compile("^[A-Z]{6}$"))
                expect(page.locator(".times button").nth(2)).to_contain_text("38 left")
                page.get_by_role("button", name="Show it at the desk").click()
                expect(page.locator(".said")).to_have_text("In you go")
                page.get_by_role("button", name="Show it at the desk").click()
                expect(page.locator(".said")).to_have_text("You’re in already")
                assert page.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth"
                )
                page.goto(BASE + "/queue")
                page.locator("#level").fill("150")
                expect(page.locator("#mid")).to_have_text("Longer")
                page.locator("#rope").check()
                expect(page.locator("#mid")).to_contain_text("ms")
                assert page.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth"
                )
                report["checks"].append("Tickets booked and used, and the queue page")
                assert not errors, errors
                report["checks"].append(
                    "Actual legacy route, bundled font and no runtime exceptions"
                )
                report["passed"] = True
                browser.close()
            (ROOT / "runtime/browser-ci.json").write_text(
                json.dumps(report, indent=2) + "\n", encoding="utf-8", newline="\n"
            )
        finally:
            process.terminate()
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)


if __name__ == "__main__":
    main()
