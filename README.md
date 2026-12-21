# HookTrace

HookTrace measures whether repeat webhook deliveries grant extra credits in a controlled Express receiver. A separate SQLite reader counts committed units, including after a lost acknowledgement. A durable Omega workflow coordinates the measurements, a bounded repair and a report.

**Status** — See [development status](DEVELOPMENT_STATUS.md) for actual Windows results and remaining checks. Codex authored the initial source bundle and reference SQL. Tirion implemented the Omega checkpoint fix and the subscription-bound repair adapter. Astra coordinated local setup, review and independent testing. Keep this provenance when evaluating the [Night Shift rules](https://www.wemakedevs.org/hackathons/nightshift).

## What runs

The seven deterministic tools map the receiver, validate the contract, measure the baseline, plan a constrained change, dispatch the worker, verify outcomes and report. Audit and repair jobs add two native Omega agents. A diagnostician interprets measured failures. A separate reviewer receives the finding and decides whether to authorize the bounded remedy. Either can prevent the worker from running. Tirion authored this agent integration. See [provenance](docs/PROVENANCE.md) and the [submission checklist](docs/SUBMISSION.md).

Demo, tests and recovery are local and require no model. The optional `npm run audit-job` sends two bounded decisions through the configured ChatGPT subscription and compares the reference. A repair additionally invokes the isolated coding worker. Both modes consume allowance. Check the current limits and review the commands before opting in. The earlier successful repair predates the new agent steps.

For a real process interruption during SQLite work, run `node scripts/process-drill.mjs`. It stops its own demo child and verifies recovery in a new process. The [procedure](docs/SUBMISSION.md) explains the expected log.

## First local check on Windows

Use Node 24 LTS or a supported Node version from 22.18 onward, npm, Git and PowerShell. Run from the generated HookTrace directory, one command at a time.

~~~powershell
node --version
npm.cmd --version
git --version
node scripts/policy-check.mjs
~~~

The last command should print 40 policy assertions passed. It only checks decision logic. Stop if any check fails. Next, verify the registry and dependency installation.

~~~powershell
npm.cmd view @future-agi/omega-core version
npm.cmd view @future-agi/omega-sdk version
npm.cmd install
npm.cmd ls @future-agi/omega-core @future-agi/omega-sdk
npm.cmd run check
~~~

Check that the two official packages resolve to compatible 1.x releases. The Windows lockfile resolves both packages to 1.9.0. Local package resolution and export checks are mandatory. Keep the generated package-lock.json after review. The check script tests exports, types, lint, Vitest and the dashboard build. A failed test is a blocker. On a clean clone use npm.cmd ci instead of install. On Linux use npm in place of npm.cmd.

## Reproduce and recover

~~~powershell
npm.cmd run demo
npm.cmd run recovery
npm.cmd run dashboard
~~~

Demo runs Omega with the checked-in comparison. Inspect runs/<id>/scenarios.json and verify.json. Expected baseline credit totals are 2, 8, 0, 1, 0, 0, 2 and 2 in scenario order. Expected reference totals are 1, 1, 0, 1, 0, 0, 1 and 2. These are acceptance criteria. The dashboard at http://127.0.0.1:4173 displays the actual results. Start npm.cmd run dev separately for visual changes.

Recovery kills only its own child runner during scenarios and checks that the restarted process reuses the contract and map. A manual resume uses npm.cmd run resume -- <run-id>. Never run a second writer on a live job. If the coding worker died in flight, review its workspace before any new attempt.

## Live development and repair

Stop before signing in or authorizing model usage. Read docs/DEVELOPMENT.md. Use Tirion for substantive implementation work and keep real evidence. Configure the CLI locally, outside this repository. Use the official ChatGPT sign-in with a Tirion profile named `chatgpt` on the `openai_codex` service. This worker requires `gpt-6.3-astra` and validates subscription billing, the reported model and sandbox status before accepting the patch. No API key is needed. Review and locally commit the tested project first. If the Windows CLI is installed in its default location without a PATH change, run `$env:Path = "$env:LOCALAPPDATA\Programs\tirion;$env:Path"` for this terminal.

~~~powershell
tirion --version
node scripts/preflight.mjs --tirion
npm.cmd run repair
~~~

A live run only attempts the worker after exact baseline reproduction. The worker edits a fresh disposable Git repository. The verifier reads the resulting SQL as data after an exact source check. The initial comparison implementation remains independently authored. Inspect the diff, exit code, session when exposed and evidence. No command merges or pushes the candidate. For an approved main branch analysis, set SONAR_PROJECT_KEY and SONAR_TOKEN privately in the process environment, then run npm.cmd run gate -- <repair-id>. No automatic .env loader is used.

## Overnight regression watch

Start only after a clean local commit, successful demo and recovery, and review of the intended run. Run npm.cmd run night in a dedicated foreground PowerShell window on a continuously powered machine. It runs a fresh pair of baseline and reference scenario suites through Omega every five minutes plus work time, for at least six hours, with elapsed times, job IDs, gaps and failures in runs/night-*.jsonl. It has no repeated paid coding calls. This is a **reference regression watch**. It does not exercise Tirion continuously or establish competition eligibility. Never join interrupted sessions or treat suspended time as work. Retain the original logs and inspect for gaps.

## Project map

- [Architecture](docs/ARCHITECTURE.md) and [roles](AGENTS.md) explain the checkpoints and data flow.
- [Development](docs/DEVELOPMENT.md) and [decisions](docs/DECISIONS.md) explain testing and limits.
- [Security](SECURITY.md) details the narrow trust boundary.
- [UI guide](docs/UI_GUIDE.md) covers the seven views and styles.
- [Deployment](docs/DEPLOYMENT.md) covers GitHub, SonarQube Cloud and a reviewed static snapshot.
- [Demo](docs/DEMO.md) gives a three-minute recording plan.

The single-provider SQLite effect is the only supported contract. This does not guarantee exactly-once delivery, payment processing, email delivery, malicious repository safety or hosted reliability. No provider endpoints are contacted by the sample tests.

## Contributors and toolchain

The project owner is [pulkitsinghdev](https://github.com/pulkitsinghdev). Codex generated the initial 45-file implementation and reference. Tirion authored the checkpoint correction, worker guards, provider bridge, agent definitions, handoff and focused tests. Astra coordinated verification, added budget and dispatch safeguards, updated the test tooling and prepared the release. The main-tool eligibility decision belongs to the organizers.

Omega orchestrates the workflow. Tirion uses the ChatGPT subscription for the supervised model calls. The app uses Node.js, TypeScript, Express, Svix, SQLite, Zod, React, Lucide, Tailwind CSS and Vite. Git, npm, Vitest, V8 coverage, ESLint and GitHub Actions provide verification. The quality gate requires an actual SonarQube Cloud analysis.

The [evidence summary](runs/README.md) separates a completed audit, the earlier successful worker job and a later combined run that stopped at the model limit. No unattended qualification is claimed.
