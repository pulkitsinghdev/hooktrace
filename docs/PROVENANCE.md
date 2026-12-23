# HookTrace contribution and eligibility audit

## Scope and verdict

This audit covers the Windows project as of 21 December 2026, before submission preparation. The [event rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [FAQ](https://www.wemakedevs.org/hackathons/nightshift) close submissions on 23 December 2026 at 11:59 PM IST. Eligibility is unconfirmed. The organizer makes that determination.

## Who built what

- Codex authored the original 45-file bundle, including the synthetic receiver, deliberately faulty fixture, known-good SQL, scenario harness, initial workflow and role logic, reference watch, dashboard, initial tests, Cloud reader and documentation.
- An AI coding assistant coordinated direct extraction, package resolution, troubleshooting, independent testing and documentation. npm generated the lockfile. The original two local commits combined imported code with subsequent edits and then updated the status document. These commits alone cannot establish per-tool authorship.
- Tirion edited the checkpoint handler in src/workflow.ts, implemented subscription evidence validation and isolated workspace checks in src/worker.ts, updated scripts/preflight.mjs and created tests/worker.test.ts. Three completed CLI development sessions show actual file operations and tool results. The workspace session initially encountered test errors, then corrected them and skipped the three Windows directory-link cases.
- At the first local commit, 40 original files matched the source document by length and checksum. The five changed paths were the three implementation files above, README.md and DEVELOPMENT_STATUS.md. The new files were the lockfile and worker tests. This comparison describes provenance, not effort or a percentage of authorship.
- A separate Tirion repair session read and patched the only tracked file in a disposable repository. The native session export shows successful read_slice and apply_patch operations. Git recorded one changed file. The candidate replaced an increment on conflict with DO NOTHING. The supplied brief constrained the solution, and the verifier required an exact match to the pre-existing reference after CRLF normalization. This independently reproduced a known solution. Tirion did not originate the reference.

## Rechecked evidence

The audit parsed 33 original evidence files including all three development event streams, prompts, stderr, exit and result files, plus six job histories and their saved reports. The live workflow recorded one worker start, a completed checkpoint, passing types, lint and tests, and a pending Cloud gate. Its final decision was human review. The earlier failed type checks and the interrupted job remain in the private history.

| Case | Before | Candidate | HTTP results for candidate |
| --- | ---: | ---: | --- |
| Sequential | 2 | 1 | 204 twice |
| Concurrent | 8 | 1 | 204 eight times |
| Invalid signature | 0 | 0 | 401 |
| Raw body | 1 | 1 | 204 |
| Changed bytes | 0 | 0 | 401 |
| Stale timestamp | 0 | 0 | 401 |
| Crash and retry | 2 | 1 | No acknowledgement, then 204 |
| Distinct IDs | 2 | 2 | 204 twice |

The final Windows check and coverage run each recorded 35 passing tests and three skipped out of 38. The skipped cases concerned linked .git, .agents and .tirion directories. All three separate Windows junction checks recorded rejection. Those checks do not increase the Vitest count. The 40 policy assertions are separate. Initial V8 line coverage was 31.33%. Standalone CLI runs and the receiver subprocess were outside those figures.

## Risks at the audit cutoff

1. Tirion is required as the main coding tool. Genuine use is established. The original scope and combined commit history leave that requirement uncertain. Preserve disclosure of all tools, and retain real subsequent Tirion edits and tests. Do not backdate or reattribute work.
2. Omega 1.9.0 genuinely orchestrated seven ordered tool steps with disk-backed checkpoints. The runner registered zero agents. Only the repair worker invoked a coding agent. Calling this seven AI agents would misrepresent it. The existing six-hour watch runs reference comparisons without model calls. There was no qualifying six-hour log at audit time.
3. A controlled recovery drill succeeded, with a restart at scenarios. The original drill interrupts at entry to the stage. An independent process kill during measured work and real demo footage provide stronger evidence. An unknown worker outcome must be reviewed before another attempt.
4. The original local source dates are in the event window. A local timestamp cannot independently prove all work began then. Registration, team eligibility and rights to all material require owner verification.
5. A public repository, a new Cloud project with the unchanged event gate passing on main, a six-hour uninterrupted log, the demo video and feedback submission were outstanding. A simulated gate or private test result cannot replace these. The sample covers a single SQLite credit effect, not arbitrary external business operations.

Keep original execution logs and any credential-bearing artifacts private. The release history should explicitly identify the source import and preserve the recorded development chronology without exposing private Git identities.

## Changes after that audit

Tirion authored the two Omega agent definitions, the ChatGPT subscription provider bridge, persisted decision handoffs and focused offline tests. It also changed the job modes, worker authorization and workflow registration. Its development session reached a subscription limit after writing the files. The AI coding assistant coordinated the design, inspected the changes and handled independent local checks and release preparation. The original repair predates these two agents. A subsequent supervised audit recorded two distinct live Omega agent executions and two independent Tirion subscription sessions. The assistant added external test instrumentation to enforce the request budget, record receipts and hold the demo runner during a real webhook response for the interruption test. The supervised audit compared the reference. A later combined job reached the real coding worker. Its CLI stopped at the request ceiling after changing the file. The application withheld success. The independent check of that patch is recorded separately.

## Release verification on 22 December

The AI coding assistant maintained the test toolchain, added the constrained reason field and dispatch checks, reduced the worker request cap, and expanded offline tests for genuine Omega checkpoint reuse and missing justifications. The isolated SQL change came from Tirion. The assistant preserved it in a separate Git reference after the CLI stopped. These changes do not establish which tool qualifies as principal under the event rules.

The following clarification is for organizer review. Codex authored the initial 45-file bundle and reference SQL. Tirion implemented the checkpoint correction, isolation and receipt checks, two Omega agent steps, provider bridge, persisted handoff and focused tests. It also edited the faulty SQL in an isolated checkout. The AI coding assistant handled coordination, release hardening and independent verification. Does this documented division of work meet your main coding tool requirement?

## Follow-up and final engineering

The same isolated Tirion session later completed a supervised follow-up, reading the changed file. The original incomplete turn remains incomplete. A separate Omega release review checked the matching reference, eight regressions and exact passing public analysis. No new authorship of the original reference is implied.

Codex implemented the final engineering pass, including workspace and dashboard operations, delivery metadata, recovery checks, budget safeguards, reports, tests and documentation. No new model-backed Tirion sessions were used in this pass. The earlier private operator rehearsal used injected outputs. The organizers should assess the main-tool question against this full chronology.
