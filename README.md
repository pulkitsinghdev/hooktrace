# HookTrace

A webhook can commit a credit, lose its acknowledgement and receive the same signed event again. HookTrace reproduces this problem in a local Express receiver and compares HTTP outcomes with a separate count of committed SQLite units. A successful HTTP status alone cannot tell you whether a customer was credited twice.

## Run locally

Use Node 24 LTS, Git and npm. In PowerShell, from a clean clone, run the following commands. Use npm in place of npm.cmd on macOS or Linux.

~~~powershell
npm.cmd ci
npm.cmd run build
npm.cmd run dashboard
~~~

Open http://127.0.0.1:4173 and choose **Run sample**. No accounts, signing keys or external webhook endpoints are required. Use **Workspace** to create another local sample, adjust retry timing or require approval before comparing the proposed SQL. Open **Scenarios** to inspect the deliveries. **Morning report** exports the recorded state, including interrupted jobs. See the [user guide](docs/USER_GUIDE.md).

## What the measurements mean

| Case | Faulty credits | Reference credits | Expected delivery outcome |
| --- | ---: | ---: | --- |
| Sequential duplicate | 2 | 1 | Two 204 responses |
| Concurrent duplicate | 8 | 1 | Eight 204 responses |
| Invalid signature | 0 | 0 | 401 |
| Raw bytes including whitespace | 1 | 1 | 204 |
| Changed bytes | 0 | 0 | 401 |
| Stale timestamp | 0 | 0 | 401 |
| Crash after commit | 2 | 1 | Lost acknowledgement, then 204 |
| Distinct IDs | 2 | 2 | Two 204 responses |

These are test expectations. Each run generates fresh measurements. The reference uses ON CONFLICT(id) DO NOTHING. Its guarantee is limited to one SQLite effect per stable ID in this single-provider sample. It does not guarantee exactly-once delivery, email or payments. Arbitrary repositories and production endpoints are unsupported.

## Workflow and limits

Omega coordinates seven tools and saves results and checkpoints on disk. The audit and repair workflows add a diagnostician and a remediation reviewer with distinct prompts and sessions. Only repair can dispatch the one-file Tirion worker. The reference comparison never edits your checkout.

**Live dispatch is locked in this revision.** Earlier supervised sessions used Tirion with ChatGPT OAuth. The installed CLI can cap requests per turn, but an independent ceiling on underlying attempts has not been established. The product retains the provider bridge, approval and receipt checks. New live audit, repair and unattended agent runs are blocked. No setting or API key bypasses this safeguard. The reference watcher provides deterministic regression monitoring only.

~~~powershell
node scripts/policy-check.mjs
npm.cmd run check
npm.cmd run demo
node scripts/process-drill.mjs
~~~

The drill kills its own demo child and restarts the same job. Review **Recovery & audit**. See [architecture](docs/ARCHITECTURE.md), [evidence](runs/README.md), [security](SECURITY.md), [development](docs/DEVELOPMENT.md), [deployment](docs/DEPLOYMENT.md) and the [recording guide](docs/DEMO.md).

## Quality and authorship

[GitHub Actions](https://github.com/pulkitsinghdev/hooktrace/actions/workflows/verify.yml) tests main and waits for the [SonarQube Cloud gate](https://sonarcloud.io/dashboard?id=pulkitsinghdev_hooktrace&branch=main). Check the exact revision. A reference run cannot accept a repair.

Project owner [pulkitsinghdev](https://github.com/pulkitsinghdev). Codex produced the initial 45-file implementation and reference SQL. Tirion implemented checkpoint corrections, worker validation, the two Omega agents, provider bridge, handoffs and focused tests. It edited the controlled SQL in a separate coding session. Astra coordinated testing and release safeguards. Codex also implemented the final workspace, reporting and safety changes while live usage was locked. [Provenance](docs/PROVENANCE.md) and [submission readiness](docs/SUBMISSION_READINESS.md) explain the unresolved main-tool question.

HookTrace uses Node, TypeScript, Express, Svix, SQLite, Zod, Omega, Tirion, React, Lucide, Tailwind, Vite, Git, npm, Vitest, V8 coverage, ESLint, GitHub Actions and SonarQube Cloud. [MIT license](LICENSE).
