# HookTrace

HookTrace connects signed webhook sources to an event inbox, a durable delivery queue and an incident review workflow. **The Morning After** turns real records into a handover with a trust ledger, recovery replay, evidence-driven comic panels and private exports. A successful HTTP response alone cannot establish the business effect of a webhook.

## Start locally

Use Linux or WSL with Node 22.22+ or Node 24 and npm.

~~~bash
npm ci
npm run build
npm run platform
~~~

Open http://127.0.0.1:4180 to create a local account and workspace. Register a source, save its one-time secret and [send a signed event](docs/LOCAL-PLATFORM.md). Use Refresh in the inbox to see accepted event IDs and body digests. Destination delivery requires a configured allowlist and verified domain ownership. No outbound route is enabled by default.

In a separate terminal run `npm run dashboard`. Open http://127.0.0.1:4173/#morning-report for the isolated synthetic playground and native audit history. Keep both services on loopback. Public deployment requires [additional security and infrastructure work](docs/HOSTED-ARCHITECTURE.md).

## How it works

- **Workspaces** use server-verified sessions and scoped memberships. Embedded PostgreSQL stores encrypted bodies, signing keys, deduplication keys, delivery attempts and audit events. Review the [access model and operating limits](docs/LOCAL-PLATFORM.md).
- **Delivery** verifies signed input before accepting an event and commits delivery jobs atomically. Operators investigate unsuccessful sends and request replay. A separate owner must approve the request. Unresolved send intents stay uncertain.
- **Agent evidence** connects Omega diagnosis and remediation steps to separate Tirion sessions. The local audit records a durable intent before each turn, enforces a single witnessed request per role, validates answers against eight receiver measurements and checks the prior receipt on handoff. A saved checkpoint supports restart without repeating a completed diagnosis. [Native audit setup](docs/NATIVE-NIGHT.md).
- **The Morning After** separates observed outcomes from recommendations. View recorded decisions, timing, failure evidence and outstanding work. Export Markdown, private JSON, interactive HTML or a printable report. The public summary contains aggregate counts and a checksum only. Local speech needs a browser voice marked as local.
- **Provider independence** keeps workspace ingestion and delivery independent of model availability. There is no automatic customer code repair or hosted model fallback.

## Synthetic playground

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

**Hosted dispatch remains locked.** Historical provider configuration cannot override the attempt interlock. Isolated local audit runs have separate controls and the reference watcher runs deterministic checks.

~~~powershell
node scripts/policy-check.mjs
npm.cmd run check
npm.cmd run demo
node scripts/process-drill.mjs
~~~

The drill kills its own demo child and restarts the same job. Review **Recovery & audit**. See [architecture](docs/ARCHITECTURE.md), [evidence](runs/README.md), [security](SECURITY.md), [development](docs/DEVELOPMENT.md), [deployment](docs/DEPLOYMENT.md) and the [recording guide](docs/DEMO.md).

## Quality and authorship

[GitHub Actions](https://github.com/pulkitsinghdev/hooktrace/actions/workflows/verify.yml) tests main and waits for the [SonarQube Cloud gate](https://sonarcloud.io/dashboard?id=pulkitsinghdev_hooktrace&branch=main). Check the exact revision. A reference run cannot accept a repair.

Project owner [pulkitsinghdev](https://github.com/pulkitsinghdev). See [documented contributions](docs/PROVENANCE.md) for the original implementation, Tirion edits and verified development chronology.

HookTrace uses Node, TypeScript, Express, PGlite, PostgreSQL, Svix, SQLite, Zod, Omega, Tirion, React, Lucide, Tailwind, Vite, Git, npm, Vitest, V8 coverage, ESLint, GitHub Actions and SonarQube Cloud. [MIT license](LICENSE).
