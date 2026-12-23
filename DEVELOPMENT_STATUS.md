# HookTrace verification status

## Current state · 23 December 2026

Branch codex/morning-report-v1. Local only. Nothing on this branch has been pushed, merged, deployed or analyzed by CI or SonarQube Cloud. Public main remains 7fad8fc. Sections after this one are dated history and describe the revision they name.

| Check on this checkpoint | Observed result |
| --- | --- |
| Tests | 198 passed across 17 files, none skipped, on Linux with Node 22.22.1 |
| TypeScript, ESLint, production build, preflight | Passed |
| Policy | 40 assertions passed |
| Recovery drill | Passed. The first process exited by SIGKILL during scenarios, a new process resumed there and the job finished as "reference only" with no failed checks. Completed stages ran once and only scenarios started twice. |

**Verified by automated local tests** on in-memory PGlite: registration, sign-in and logout, workspace roles and non-member denial, signed ingress with clock window and size limit, deduplication under concurrent sends, encrypted bodies, source key rotation and revocation, the delivery state machine, dead letters, replay with independent approval, forged-traffic isolation, bounded rejection records and username validation. Transport classification is tested over real loopback TLS sockets with a pre-shared key.

**Implemented but not verified:** outbound delivery to a real HTTPS receiver with a public certificate, a successful TXT ownership check, DNS rebinding resistance end to end, on-disk restart, backup and restore of the workspace store, and print or PDF output.

**Not implemented:** a PostgreSQL server (the store is embedded, single-process PGlite), row-level security, managed keys, master key or outbound secret rotation, email verification, password recovery, invitations, provider signature formats, notifications, automatic retention and any connection between Tirion agents and workspaces. Hosted model dispatch stays locked.

**Known limits:** ingestion stops at 1,000 retained bodies until an owner deletes some. Replay needs an operator account separate from the approving owner. The Morning After covers only the latest 100 events and jobs. Rate limits are in memory and reset on restart. The master key is stored beside the database.

### Corrections in this checkpoint

- An undeclared fetch global in scripts/send-local.mjs failed ESLint. The recovery drill runs the same lint step, so it ended as rejected even though the checkpoint resumed. Both now pass.
- Forged requests previously consumed a workspace quota shared with signed events and owner actions, and each wrote an audit row. Quotas are now charged after signature verification, event and owner quotas are separate, and rejection records are bounded.
- Failures before any request byte is written are now retried. All 5xx responses are now held as uncertain. Previously they were resent automatically. HTTP 408 and 429 are still retried, with waits extended from seconds to minutes.
- The sign-in form now accepts hyphens, matching the server.

## Initial release candidate

This was a local release candidate. The [provenance audit](docs/PROVENANCE.md) distinguishes the original sample from later Tirion work.

| Check | Observed result |
| --- | --- |
| Windows policy | 40 assertions passed |
| Local check at that revision | Omega preflight, TypeScript, lint and production build passed. Vitest reported 44 passed and 3 Windows skips out of 47. |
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

## Workspace and verification release · 22 December 2026

The public baseline was 481e184d0e206d7a704d205898c7daac9cf5bfda. Its [second analysis](https://github.com/pulkitsinghdev/hooktrace/actions/runs/50987956360) passed the main gate after a supervised Tirion follow-up. The [chronology](runs/README.md) explains why this does not turn the incomplete first response into a successful one. Verify any later commit against its own Actions and Cloud results.

The release adds configurable sample workspaces, measured per-delivery evidence, bound proposal review, a single-writer lease, checkpoint consistency checks, job control and JSON export. Codex made these changes. Local testing included an actual cancellation and resume, rejection of an incorrect approval, accepted reference comparison, retained earlier stages and report export. A separate operating-system kill interrupted a demo during SQLite work. The replacement runner reused the map and contract with identical hashes. Only scenarios ran twice. All eight final balances and HTTP outcomes passed. These were deterministic runs.

The locked install corrected a stale local test runner. The npm registry advisory audit reported zero vulnerabilities. The offline release tests cover the provider interlock, reservation order, receipt accounting, resume, approval, integration boundaries and server rendering. Windows directory link checks now use junctions.

The installed Tirion build offers a turn limit. The independent underlying provider ceiling remains unverified. The current live launch path is locked. No model calls were made through HookTrace for this release pass and no qualifying six-hour run exists. See [submission readiness](docs/SUBMISSION_READINESS.md).

## Quality-gate correction

[Run 51132178026](https://github.com/pulkitsinghdev/hooktrace/actions/runs/51132178026) tested 7d8436d on Linux. Both 71-test passes, policy checks and recovery succeeded. Cloud analysis f653badd-7434-4bb1-bb27-f8394eac2b53 failed reliability, security and new-code coverage (52.6% versus 80%). That result remains part of the release history.

The correction compares the browser origin against the request protocol and host, declares the submit action, requires an absolute Tirion binary path and separates receipt inspection from dispatch. The new client and HTTP tests exercise the persisted workspace catalog, cancellation, review, cross-origin refusal, stale responses, errors and exports. The Git tests inspect an isolated file and use injected CLI results. They do not represent live Tirion work. The [main workflow](https://github.com/pulkitsinghdev/hooktrace/actions/workflows/verify.yml) and Cloud settings are unchanged. Verify the new gate on the exact successor revision.

[Run 51134123163](https://github.com/pulkitsinghdev/hooktrace/actions/runs/51134123163) passed 81 Linux tests twice and recovery. The Cloud gate measured 86.4% new-code coverage but blocked the client URL construction. The follow-up uses fixed fetch destinations and sends job selection in a strict UUID-only body. Responses must match the selected job. Consult the successor commit's actual analysis for its verdict.

## Dashboard handover v1 - 23 December 2026

Developed locally on codex/morning-report-v1 from d3e5121. The existing Morning report view reads the standard evidence object and a read-only projection of native Omega journal records. Select a job at /#morning-report. The report provides preliminary and recorded states, session-free agent summaries, scenario comparisons, approvals, recovery events, checks and human actions. Markdown and print use the same projection. The detailed private JSON download remains local.

- TypeScript, ESLint and production build passed. An initial parallel test run hit timing failures and exposed an approval-state regression. Restored checkpoint precedence and preserved older pending intents. The final run used VITEST_MAX_WORKERS=1 with npm test and passed 160 tests across 12 files without skips. No timeouts or dispatch limits changed.
- Rendered React and Markdown against 23 persisted local audit jobs, including 17 completed, five failed and one uncertain. Verified the separate restart evidence and four representative JSON downloads. Windows loopback returned HTTP 200, an unrelated Origin received 403 and the listener was bound to 127.0.0.1. Browser PDF output still needs visual review.
- The 43 private archive checksums passed. All 40 original smoke and night files matched their archived copies. No agent dispatch, public deployment or branch Cloud analysis was performed for this change.
- [Phase 2 boundaries and delivery sequence](docs/HOSTED-ARCHITECTURE.md) were design work only at that revision. Local accounts, ingress, destinations and replay were added afterwards. See the current state above.
