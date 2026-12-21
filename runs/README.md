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
