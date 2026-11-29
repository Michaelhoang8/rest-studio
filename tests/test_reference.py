import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "reference", ROOT / "scripts/verify_reference.py"
)
reference = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reference)


class ReferenceTests(unittest.TestCase):
    def test_frozen_source_and_workflow(self):
        source_hash, records, _ = reference.verify_source()
        self.assertEqual(
            reference.verify_lifecycle(source_hash, records)["publications"], 3
        )

    def test_lifecycle_mutations_fail_independent_oracle(self):
        source_hash, records, _ = reference.verify_source()
        original = json.loads((ROOT / "evidence/lifecycle.json").read_bytes())
        mutations = [
            lambda x: x["catalog"][0].update(medium="Invented medium"),
            lambda x: x["restored"]["publication"].update(contentHash="0" * 64),
            lambda x: x["replay"].update(replayed=False),
            lambda x: x["final"].update(version=5),
            lambda x: x["tables"]["retries"][0].update(fingerprint="0" * 64),
            lambda x: x["tables"]["publications"].pop(),
        ]
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory)
            (target / "evidence").mkdir()
            try:
                reference.ROOT = target
                for mutation in mutations:
                    changed = json.loads(json.dumps(original))
                    mutation(changed)
                    (target / "evidence/lifecycle.json").write_text(
                        json.dumps(changed), encoding="utf-8"
                    )
                    with (
                        self.subTest(mutation=mutation),
                        self.assertRaises((AssertionError, KeyError)),
                    ):
                        reference.verify_lifecycle(source_hash, records)
            finally:
                reference.ROOT = ROOT

    def test_public_domain_flag_cannot_be_bypassed_by_rehashing_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory)
            shutil.copytree(ROOT / "source", target / "source")
            manifest_path = target / "source/met/manifest.json"
            manifest = json.loads(manifest_path.read_bytes())
            entry = manifest["records"][0]
            path = target / "source/met" / entry["file"]
            record = json.loads(path.read_bytes())
            record["isPublicDomain"] = False
            raw = json.dumps(record).encode()
            path.write_bytes(raw)
            entry["sha256"] = reference.digest(raw)
            manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
            try:
                reference.ROOT = target
                with self.assertRaises(AssertionError):
                    reference.verify_source()
            finally:
                reference.ROOT = ROOT
