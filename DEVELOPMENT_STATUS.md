# HookTrace verification status

This is a local release candidate. The [provenance audit](docs/PROVENANCE.md) distinguishes the original sample from later Tirion work.

| Check | Observed result |
| --- | --- |
| Windows policy | 40 assertions passed |
| Latest local check | Omega preflight, TypeScript, lint and production build passed. Vitest reported 44 passed and 3 Windows skips out of 47. |
| Agent tests | Nine offline cases exercised Omega with injected model outputs. A live two-agent handoff remains unverified. |
| Initial isolated live repair | One Tirion worker reproduced the known reference. All eight scenarios passed. The workflow ended at human review. This predates the new agent steps. |
| Main quality gate | Pending. No Cloud project or passing analysis is claimed. |
| Overnight evidence | No qualifying run has started. The current night command uses local reference comparisons only. |

The Windows skips cover directory links. Separate junction checks confirmed rejection of links named .git, .agents and .tirion. Raw sessions and run folders are withheld for privacy. See the [review checklist](docs/SUBMISSION.md) and [demo plan](docs/DEMO.md).

The 22 December offline interruption drill observed a nonempty SQLite ledger and a pending scenario operation. The first child exited by SIGKILL, and a new process resumed at scenarios with exit 0. Only scenarios started twice. Map and contract hashes were identical before and after restart. All other tool stages started once. This was a reference comparison without a model call.
