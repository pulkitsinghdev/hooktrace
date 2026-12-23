# Status

## Current state · 23 December 2026

The hosted beta is **live at https://hooktrace-beta.onrender.com** and runs `main`. `/health` reports the exact revision. Registration needs an access code. Sections after the redesign are dated history and describe the revision they name.

| Check on the redesign, `927c816` | Result |
| --- | --- |
| Complete test suite | 484 tests passed in 41 files, on Linux with Node 22.22.1 |
| Types, lint, production build, preflight, policy checks, recovery drill and coverage | Passed in [GitHub Actions](https://github.com/pulkitsinghdev/hooktrace/actions/runs/51400774187) |

## Redesign · 23 December 2026

Merged and deployed as `2900889`.

| Area | Observed result |
| --- | --- |
| Live public pages | 13 pages opened in both themes on the live site. No accessibility violation from axe (WCAG 2.2 A and AA), no sideways scrolling at 390 or 360 px, and no script error. |
| Workspace pages | The same checks passed on nine pages of a local service with test events, from 1440 down to 320 px. They were not repeated on the live site after the redesign. |
| Keyboard | Skip link, menu, confirmation dialogs and the return of focus worked in Chrome |
| Speed on the live site | Largest paint 0.9 s on a desktop. With a 4x slower processor and a 1.6 Mbit/s connection it was 3.4 s, above the 2.5 s target. Layout shift was 0.014 or less. |
| Print | The print layout was checked on the live playground and a PDF was produced. Page breaks were not reviewed. |

Voice input was tested with a stand-in for the browser's speech recognition, not with a real microphone.

**Found and fixed after the merge.** If the database closed a connection while it was in use, the error stopped the whole process. The host would restart it and deliveries would resume from their stored state. A failing test reproduced it, and the service now refuses that one request and continues.

## Earlier checks

Measured on the previous revision, `0fcbd4a`: coverage of 82% of lines and 69% of branches, not counting separate child processes, and a match between every archived evidence file and its recorded SHA-256.

**Tested with a real PostgreSQL 17 server:** row policies between workspaces, migrations from version 1, a worker killed with SIGKILL after sending, two workers sharing a queue, lost database connections, a database restart under the running service, encrypted backup, and restore into a second database.

**Tested over real TLS sockets on a development computer:** signing, address pinning, name checks, timeouts and the staging receiver, with a test certificate authority.

**Tested in a browser on a development computer:** registration, email verification, sources, destinations, signed events, retries, dead letters, uncertain outcomes, replay, incidents, reports, settings and the playground, at desktop width and at 375 px. Email was captured, DNS and the receiver were simulated.

**Not tested yet:**

- live GitHub and Stripe accounts. Signatures are tested with fixtures.
- a destination proved with a DNS record on the live service. The live test used the file method.
- workspace invitations by email on the live service
- restoring a backup of the live database
- the incident diagnosis task with a live local model
- screen readers, real microphones, iOS and Android devices, and load beyond the tests described here

**Security review.** An internal review of every public route on `0fcbd4a` found three gaps, now fixed: unlimited invitation email, reports that loaded a whole window of payloads into memory, and no command to remove an abusive account. No critical defect is known. This is not an independent audit. Open limits are listed in [SECURITY.md](SECURITY.md).

## Live test · 23 December 2026

Run against https://hooktrace-beta.onrender.com on Render Free and Neon Free, with email sent through Brevo. Destinations were four paths on a temporary HTTPS receiver on a second Render service. Test accounts and events were made for the test. The delivery, restart and report checks ran on `fce799e`. The steps are in the [deployment guide](docs/DEPLOYMENT.md#live-test).

| Area | Observed result |
| --- | --- |
| Health | `/health` reported the deployed revision and `/ready` reached the database |
| Closed registration | Refused with 403. Wrong origin 403, no session 401. Sign-in was limited with 429 after about 20 attempts, also with false `X-Forwarded-For` and `True-Client-IP` headers. A false `CF-Connecting-IP` was refused by the host's own network before it reached the service. |
| Accounts | A missing or wrong access code gave 403. Registration, a real verification email, sign-out and sign-in worked. A reset link sent by email set a new password and ended the older sessions. |
| Ingestion | Valid event 202, repeat 200, same ID with another body 409, wrong key, old time or altered body 401, oversized body 413. Ten simultaneous copies were stored once. |
| Destinations | Private addresses, a cloud metadata address and plain HTTP were refused with 422. Enabling before the ownership proof was refused with 422. |
| Delivery | Success on the first attempt. A 429 was retried after about 35 seconds and delivered. A 404 became a dead letter. A receiver that never answered left the delivery uncertain, and it was not sent again. |
| Replay | Replaying an uncertain or delivered event was refused with 409 until the risk of a repeat was acknowledged. The acknowledged replay arrived, and the receiver counted it as a repeat. |
| Restart | The service was redeployed while 49 events were being sent. All 49 were accepted and each was attempted once: 43 delivered and 6 uncertain. The receiver had accepted all of them and counted no further repeat. |
| The Morning After | 55 events, 53 deliveries, 45 successful, 1 failed, 7 uncertain and 56 attempts, matching what was sent. The integrity check passed over 211 facts. The same window gave the same report again. All four exports downloaded and contained no secret. |
| Separation | A second account received 403 for the first account's workspace |
| Deletion | The workspace and the second account were deleted. The database then held no workspace, source, destination, event, delivery or attempt. The receiver was removed. |

The server log showed no error and no 5xx response during the delivery, restart and report checks.

**Found and fixed during the test.** Only one destination on a host could prove ownership with a file, because the file had to contain a single value. The file can now hold one proof on each line. The defect was reproduced with a failing test first, and the fix is in `fce799e`.

**Known difference in wording.** The inbox counts successful sends, including replays, and showed 46. The report counts deliveries and showed 45. Both are correct.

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

The release adds configurable sample workspaces, measured per-delivery evidence, bound proposal review, a single-writer lease, checkpoint consistency checks, job control and JSON export.  Local testing included an actual cancellation and resume, rejection of an incorrect approval, accepted reference comparison, retained earlier stages and report export. A separate operating-system kill interrupted a demo during SQLite work. The replacement runner reused the map and contract with identical hashes. Only scenarios ran twice. All eight final balances and HTTP outcomes passed. These were deterministic runs.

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
- Hosted boundaries and the delivery sequence were design work only at that revision. They were built afterwards. See the current state above.
