"""Unit-only: no native clients, daemon, timers or qualifying evidence."""
from pathlib import Path
import hashlib
import importlib.util
import json
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("native_run", Path(__file__).parents[2] / "scripts/night-native/run.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class GateTests(unittest.TestCase):
    def test_gate_requires_three_distinct_jobs_and_original_receipt(self):
        before = {"diagnosis": {"session": "sess_original"}}
        proof = dict(revision="r", healthy="h", faulty="f", recovered="k", before=before)
        self.assertEqual(m.gate_summary(proof, "r", lambda *_: before), ("h", "f", "k"))
        for changes in ({"healthy": "f"}, {"revision": "other"}, {"before": {"diagnosis": {}}}):
            with self.assertRaises(RuntimeError):
                m.gate_summary(proof | changes, "r", lambda *_: before)

    def test_digest_binds_record(self):
        data = '{"slot":3}'
        digest = hashlib.sha256(data.encode()).hexdigest()
        self.assertEqual(m.unpack(data, digest), {"slot": 3})
        with self.assertRaises(RuntimeError):
            m.unpack('{"slot":4}', digest)

    def test_clock_rejects_suspension_and_deadline(self):
        with patch.object(m.time, "monotonic", return_value=1000), patch.object(m.time, "time", return_value=1000):
            self.assertEqual(m.check_clock(900, 900), 100)
            with self.assertRaises(RuntimeError):
                m.check_clock(900, 100)
        with patch.object(m.time, "monotonic", return_value=m.DEADLINE), patch.object(m.time, "time", return_value=m.DEADLINE):
            with self.assertRaises(RuntimeError):
                m.check_clock(m.DEADLINE, m.DEADLINE)

    def test_native_typescript_without_compiler_ipc(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(m.subprocess, "Popen") as start:
            start.return_value.wait.return_value = 0
            self.assertEqual(m.command(Path(folder) / "preflight.log", "preflight"), (0, ""))
            self.assertEqual(start.call_args.args[0], ["node", "src/local-audit.ts", "preflight"])
            self.assertEqual(start.call_args.kwargs["stdin"], m.subprocess.DEVNULL)

    def test_snapshot_requires_real_journal_envelope(self):
        record = dict(v=1, jobId="j", revision="r", name="omega-2", value={"checkpoint": {"phase": "after_superstep"}})

        def read(obj):
            raw = json.dumps(obj)
            return m.snapshot(raw, hashlib.sha256(raw.encode()).hexdigest(), "j", "r", "omega-2")

        self.assertEqual(read(record), record["value"])
        for change in (dict(v=True), dict(v=2), dict(jobId="other"), dict(revision="old"),
                       dict(name="omega-1"), dict(value=[]), dict(checkpoint={})):
            with self.assertRaises(RuntimeError):
                read(record | change)
        with self.assertRaises(RuntimeError):
            read(record["value"])

    def test_no_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "record.json"
            m.durable(p, {"once": True})
            with self.assertRaises(FileExistsError):
                m.durable(p, {"once": False})
            self.assertEqual(json.loads(p.read_text()), {"once": True})

    def test_wrong_verdict_refused(self):
        job = "e9ab42fe-5944-426a-a6a1-69fb6b512c27"
        r = dict(jobId=job, fixture="healthy", verdict=dict(diagnosis={"finding": "no-fault-observed"}, review={"decision": "no-change"}))
        text = f"Local audit job {job}\n" + json.dumps(r, indent=2)
        self.assertEqual(m.verdict(text, "healthy"), job)
        with self.assertRaises(RuntimeError):
            m.verdict(text, "faulty")


if __name__ == "__main__":
    unittest.main()
