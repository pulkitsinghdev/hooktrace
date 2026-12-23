"""Unit-only: a synthetic archive in a temporary folder, no qualifying evidence."""
from pathlib import Path
import hashlib
import json
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = str(Path(__file__).resolve().parents[2] / "scripts/night-log.py")
AT = "2026-12-23T01:00:00Z"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def turn(session, prior=None):
    return dict(start=AT, finish=AT, receipt=session * 64, prior=prior, session=session)


def build(archive):
    jobs = ["job-%02d" % n for n in range(13)]
    files = {
        "night/start.json": dict(started=AT, revision="a" * 40),
        "night/window.json": dict(utc=AT),
        "night/finished.json": dict(revision="a" * 40, completed=AT, jobs=jobs, elapsed_seconds=60,
                                    submission_eligibility_verified=False),
        "smoke/before-resume.json": dict(job="smoke", at=AT, exit=-9, roles=dict(diagnosis=turn("d"))),
        "smoke/smoke-proof.json": dict(recovered="smoke", completed=AT),
        "smoke/resumed.log": "diagnosis reused committed receipt d\n",
    }
    verdict = dict(diagnosis=dict(finding="f", count=0), review=dict(decision="d"))
    log = json.dumps(dict(verdict=verdict), indent=1) + "\n"
    for n, job in enumerate(jobs):
        name = "night/cycle-%02d" % n
        files[name + ".log"] = log
        files[name + ".json"] = dict(job=job, completed=AT, fixture="healthy", log_sha256=sha(log.encode()),
                                     roles=dict(diagnosis=turn("b"), remediation=turn("c", "b" * 64)))
    sums = []
    for name, value in files.items():
        data = (value if isinstance(value, str) else json.dumps(value)).encode()
        path = archive / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        sums.append(sha(data) + "  " + name + "\n")
    (archive / "SHA256SUMS").write_bytes("".join(sums).encode())


def run(*args):
    with patch("sys.argv", [SCRIPT, *map(str, args)]):
        runpy.run_path(SCRIPT)


class NightLogTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.outside = Path(folder.name).resolve()
        root = self.outside / "work"
        self.archive = root / "archive"
        build(self.archive)
        (root / "runs").mkdir()
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(root)

    def assert_refused(self, source):
        with self.assertRaisesRegex(SystemExit, "is outside"):
            run(source)

    def test_builds_log_and_manifest(self):
        for source in ("archive", self.archive):
            run(source)
            log = Path("runs/night-shift.log").read_bytes()
            manifest = json.loads(Path("runs/night-shift.manifest.json").read_text())
            self.assertIn(b"13 of 13 audits saved", log)
            self.assertEqual((manifest["sha256"], manifest["agentSessions"]), (sha(log), 26))

    def test_accepts_the_working_folder_as_the_archive(self):
        os.chdir(self.archive)
        Path("runs").mkdir()
        run(".")
        self.assertTrue(Path("runs/night-shift.manifest.json").is_file())

    def test_takes_only_the_archive_path(self):
        for args in ((), ("archive", "../x.log")):
            with self.subTest(args=args), self.assertRaisesRegex(SystemExit, "Usage"):
                run(*args)
        self.assertEqual(list(Path("runs").iterdir()), [])
        self.assertEqual(sorted(p.name for p in self.outside.iterdir()), ["work"])

    def test_refuses_output_leading_outside_the_working_folder(self):
        target = self.outside / "x.log"
        os.symlink(target, "runs/night-shift.log")
        self.assert_refused("archive")
        self.assertFalse(target.exists())
        os.remove("runs/night-shift.log")
        os.rmdir("runs")
        os.symlink(self.outside, "runs")
        self.assert_refused("archive")
        self.assertEqual(sorted(p.name for p in self.outside.iterdir()), ["work"])

    def test_refuses_archive_outside_the_working_folder(self):
        build(self.outside / "other")
        self.assert_refused("../other")
        self.assertFalse(Path("runs/night-shift.log").exists())

    def test_refuses_manifest_or_archived_name_leading_outside(self):
        secret = self.outside / "secret"
        secret.write_bytes(b"x")
        os.symlink(secret, "runs/night-shift.manifest.json")
        self.assert_refused("archive")
        os.remove("runs/night-shift.manifest.json")
        (self.archive / "SHA256SUMS").write_bytes((sha(b"x") + "  ../../secret\n").encode())
        self.assert_refused("archive")
        self.assertEqual(secret.read_bytes(), b"x")
        self.assertFalse(Path("runs/night-shift.log").exists())


if __name__ == "__main__":
    unittest.main()
