# Run evidence

The worker creates a fresh UUID directory per job. This checkout contains a reviewed summary only. Keep raw directories private. Review every line before copying selected audit or night logs into published/. Check that the timestamps, source revision, failures and actual work are visible. Preserve the original files locally.

## Sanitized evidence · UTC

An earlier one-worker repair reproduced the known SQL reference. A subsequent live two-agent audit used a reference worker and passed all eight scenarios.

### Combined attempt on 21 December 2026

| Event | Observation |
| --- | --- |
| 20:23:57 | Omega started the isolated repair job. |
| Diagnosis | Duplicate credit. Sequential retry credited 2, concurrent retry 8 and crash retry 2. Each should credit 1. |
| Remediation | Ignore conflicts on the event ID. Distinct IDs already credited 2 correctly. |
| Coding worker | The first patch attempt failed. The second changed one tracked line in write.ts, replacing the conflict increment with DO NOTHING. |
| 20:25:36 | Worker returned incomplete after two requests. Omega stopped at the worker checkpoint. |
| Independent verification | The captured patch matched the reference. Measured units were 1, 1, 0, 1, 0, 0, 1 and 2. All eight HTTP and SQLite scenarios passed separately. |

Four subscription requests used 29,346 input tokens including 17,648 cached, and 194 output tokens. Each request had a single provider attempt. The two agents and the coder used separate sessions. This is a retrospective extract. Raw sessions and checkpoint identifiers stay private.

### Interruption

A separate instrumented demo on 21 December observed two HTTP 204 responses and a single row rising from one to two units. At 19:37:15 the first process was killed while receiving the second response. A different process resumed the same job. At 19:40:47 it exited successfully. Mapping and contract hashes stayed unchanged. Only the interrupted scenario stage repeated. This demo used the reference worker.

## Follow-up on December 22

A supervised follow-up in the same Tirion session read the preserved edit and returned completed with exit 0. The original two-request turn remained incomplete. Omega reused the decisions and reviewed receipt. All eight checks passed. The local gate was pending. A separate deterministic release review found analysis e1ddca5a-fb82-4df6-ad9f-a915d0823c0a on main 481e184d0e206d7a704d205898c7daac9cf5bfda with gate OK. See [CI](https://github.com/pulkitsinghdev/hooktrace/actions/runs/50987956360).

The live overnight attempt lasted 9.188 seconds. The agent held for missing measurements. At that point no six-hour evidence existed. The later run on 23 December is in [night-shift.log](night-shift.log). Subsequent private rehearsals injected responses and cannot establish qualification.

## Inspect a local job

Within runs/ID, meta.json identifies mode, revision and start. New runs also capture workspace settings. map.json and contract.json identify the receiver and assumptions. scenarios.json records actual baseline HTTP and independent SQLite observations. plan.json records reproduction. An agent intent is not a receipt. Inspect diagnosis.json and remediation.json for completed decisions and their sessions. approval.json binds human review where enabled. worker.json, candidate.json and verify.json describe the actual worker, candidate when available, regression results and gate. report.json contains the final decision. Export a richer view from Morning report.

Compare checkpoint.json with audit.jsonl. A finished step must have an intent and result. Modern results have a matching seal. An incomplete worker requires review even when a file changed. Reserve files describe authorized ceilings only. Model counts are partial if a receipt is missing. Compare retained and started events after a resume. Reproduce independently with npm run demo and node scripts/process-drill.mjs. Reference and watch jobs make zero model calls.
