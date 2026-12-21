# Roles and handoffs

Omega runs seven deterministic tools in order. In audit and repair jobs, two model-backed Omega agent steps run between the plan and worker tools. The diagnostician receives the measured baseline. The remediation reviewer receives the validated finding and the measurements and can block the worker. They have distinct instructions and separate Tirion sessions on the same model. Only repair mode can dispatch the isolated coding worker. Demo and reference watch modes make no model calls.

Each agent records its intent before launching. A completed result can be reused on resume. An uncertain result requires review. Never silently retry an agent or worker. Do not use offline fixtures as evidence of a live handoff.

| Role | Reads | Writes |
|---|---|---|
| Mapper | Known receiver markers | map.json with file and line locations |
| Analyst | Checked-in contract and route map | contract.json with assumptions |
| Scenario engineer | Contract and baseline SQL | scenarios.json with independent credit counts |
| Planner | All eight baseline results | plan.json with a bounded brief only on exact reproduction |
| Worker | Brief and controlled baseline | worker.json with safe metadata and candidate.json on success |
| Verifier | Guarded statement and independent checks | verify.json with post-repair rows, checks and gate |
| Reporter | Persisted results and audit | report.json with actions and limitations |

The disposable repository is a single-file training target. It starts from fixtures/red.ts under the name write.ts. The reference source is withheld from that repository. The guard requires byte equality after normalizing CRLF. It rejects equivalent but differently formatted solutions. The submitted sample already contains the reference implementation. Do not attribute its original authorship to Tirion. A live session would independently derive a matching repair.

If the runner dies with a pending worker intent, inspect workspace.json privately. Do not replay an uncertain coding call. Fresh jobs require separate review. Read the [Omega checkpoint recipe](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow) and [Tirion headless guide](https://www.tirioncode.com/reference/automate/headless/).
