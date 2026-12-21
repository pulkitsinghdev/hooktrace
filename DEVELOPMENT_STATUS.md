# HookTrace verification status

This is a local release candidate. The [provenance audit](docs/PROVENANCE.md) distinguishes the original sample from later Tirion work.

| Check | Observed result |
| --- | --- |
| Windows policy | 40 assertions passed |
| Latest local check | Omega preflight, TypeScript, lint and production build passed. Vitest reported 44 passed and 3 Windows skips out of 47. |
| Agent tests | Nine offline cases exercised Omega with injected model outputs. The separate supervised audit used two live subscription requests, one per agent. |
| Supervised audit | Omega persisted the diagnosis and passed it to the reviewer. The reviewer selected the conflict remedy. All eight reference scenarios passed. This audit made no coding call. |
| Recovery | A separate instrumented demo stopped the real runner in the second webhook response callback. A new process reused the map and contract and repeated only the unfinished scenario stage. |
| Initial isolated live repair | One Tirion worker reproduced the known reference. All eight scenarios passed. The workflow ended at human review. This predates the new agent steps. |
| Main quality gate | Pending. No Cloud project or passing analysis is claimed. |
| Overnight evidence | No qualifying run has started. The current night command uses local reference comparisons only. |

The Windows skips cover directory links. Separate junction checks confirmed rejection of links named .git, .agents and .tirion. Raw sessions and run folders are withheld for privacy. See the [review checklist](docs/SUBMISSION.md) and [demo plan](docs/DEMO.md).

The 22 December offline interruption drill observed a nonempty SQLite ledger and a pending scenario operation. The first child exited by SIGKILL, and a new process resumed at scenarios with exit 0. Only scenarios started twice. Map and contract hashes were identical before and after restart. All other tool stages started once. This was a reference comparison without a model call.

## Release candidate update

The combined repair reached both live agents and the actual coding worker. The CLI returned incomplete after editing write.ts. Omega stopped before issuing a success receipt. A separate check of that exact file passed eight scenarios. Merge remains blocked.

The Windows release checks using the previously installed Vitest 3.2.7 passed 40 policy assertions, types, lint, build and 46 tests with 3 Windows skips. V8 reported 46.73% lines and 77.11% branches over the source, UI, scripts, fixtures and configuration. The earlier 29.64% included private evidence scripts. The runs have different scopes. The child receiver executes outside Vitest instrumentation.

The npm registry reported seven affected test-tool packages. Lockfile resolution moved Vitest and its coverage adapter to 4.1.12. A second online audit found zero reported vulnerabilities across 348 dependencies. Clean CI must validate the updated test runner independently.
