# HookTrace

HookTrace receives your webhooks, delivers them with safe retries, and explains every outcome with evidence. It is for developers and small teams who need to know what happened to an event, not only that a server answered 200.

**Status: free beta, live at https://hooktrace-beta.onrender.com.** The [synthetic playground](https://hooktrace-beta.onrender.com/#play) needs no account. Registration needs an access code from the owner for now. The [live test](DEVELOPMENT_STATUS.md#live-test--23-december-2026) passed on 23 December 2026. The service runs on free plans and sleeps when idle, so the first page can take about a minute. There is no service level agreement and no independent security certification. You can also run everything locally.

## What it does

- **Signed ingestion.** Generic HMAC, GitHub and Stripe signatures are checked over the raw body before anything is stored. Repeated events are recognised, including under concurrency.
- **Safe delivery.** Retries use backoff with jitter. If data may have reached the receiver and no clear answer came back, the delivery is marked *uncertain* and waits for a person instead of being sent twice.
- **Proven destinations.** HookTrace sends only to HTTPS hosts you prove you own with a DNS record or a file. The proof is checked again before every send.
- **Incidents and replay.** Failed and uncertain deliveries open an incident with a timeline. Owners replay their own events. Operators ask, and an owner decides.
- **The Morning After.** A report built from recorded facts: distinct times, a trust ledger, a comic, recovery replays, handovers and a list of decisions for you. Every claim links to its records, and you can rebuild the whole report to check it.
- **Optional local agents.** Tirion can classify an incident on your own computer, offline, after an owner approves it. Webhooks never depend on a model. Agent activity shows each task's stored state, never invented progress.
- **A request box with optional voice.** Type or say what you need, check the text, and choose from suggested pages. The suggestions are fixed rules in your browser. Nothing runs until you choose it. Your browser turns speech into text and may use its own speech provider; HookTrace never receives audio.
- **Light, dark and system themes** on every page, from 320 px upwards.

## The night shift

The chore: check whether a webhook receiver credits the same event twice, all night, and leave a clear report. [Omega](https://github.com/pulkitsinghdev/hooktrace/blob/main/src/local-audit.ts) runs the workflow and saves every step.

| Agent | Work | Handoff |
| --- | --- | --- |
| Diagnosis | Reads the measured deliveries and names the fault | Its saved receipt goes to the reviewer |
| Review | Checks that receipt against the measurements and recommends an action | Its recommendation goes to a person |

Each agent is a separate [Tirion](docs/AGENT-OPERATIONS.md) session with a local model, no tools and one request. A separate repair job can hand a code change to Tirion in an isolated checkout. SonarQube checks every pull request before it can be merged, and a person approves the merge.

- **Run log:** [6 h 3 min 55 s unattended](runs/night-shift.log) on 23 December 2026: 13 scheduled audits and 26 agent sessions. The agents were working for 37 min 45 s of it. The rest was waiting, setup and measurement.
- **Pull the plug:** the process was killed with SIGKILL after the first agent finished. A new process reused its saved receipt and ran only the second agent. Try the same check with `npm run recovery` or `node scripts/process-drill.mjs`.
- **Run it:** `npm run demo` needs no model. [Local audit](docs/LOCAL-AUDIT.md) explains the agent run.
- **Morning report:** [the public summary](https://hooktrace-beta.onrender.com/#showcase).
- **Quality gate:** [SonarQube Cloud](https://sonarcloud.io/dashboard?id=pulkitsinghdev_hooktrace&branch=main).

### The repair crew

A second Omega workflow repairs this repository's own SonarQube findings. [Tirion wrote it](src/crew.ts).

| Step | Who | Work |
| --- | --- | --- |
| Findings | Omega | Reads the gate and open issues for the exact commit on `main` |
| Scout | Agent | Picks one file and one rule |
| Fix | Tirion | Changes only that file and its tests, in a separate worktree |
| Checks | Omega | Runs the types, lint and changed tests |
| Reviewer | Agent | Accepts or rejects the change without seeing the scout's reason |
| Gate | SonarQube | Checks the pull request at that exact commit |

The crew cannot merge. If the gate or the reviewer rejects a repair, `npm run crew -- --after JOB` starts a new attempt that takes the reasons to Tirion. When the reviewer raises a question only the owner can settle, add `--answer "your decision"`. An answer cannot override a failed check. Each step is saved once, so a restart never repeats a finished fix.

**First use, 23 December 2026.** The [crew log](runs/repair-crew.log) has every step. A person started and watched these jobs, so they are not part of the six-hour run.

1. SonarQube had five open path issues in one script. The process was killed after the crew's first fix was saved, and a new process reused it. SonarQube then rejected [pull request 8](https://github.com/pulkitsinghdev/hooktrace/pull/8): one issue was left and the new lines had no measured coverage.
2. The reviewer rejected the second fix because it changed which paths the script accepts. The owner answered that question, and [pull request 11](https://github.com/pulkitsinghdev/hooktrace/pull/11) passed and was merged.
3. The gate on `main` stayed red. A pull request check only judges changed lines, and one old line was still flagged. The crew went again. The reviewer rejected a fix that added no protection, the owner answered once more, and [pull request 13](https://github.com/pulkitsinghdev/hooktrace/pull/13) passed and was merged. The gate on `main` then passed with no open security issues.

One of the six jobs stopped early because the scout gave no valid answer.

Run it from a clean clone of `main` with [Tirion](https://github.com/tirioncode/tirion) signed in to Claude and `gh` signed in to GitHub:

~~~bash
export HOOKTRACE_TIRION_PATH="$(command -v tirion)" HOOKTRACE_CREW_MODEL=claude-sonnet-5-6
npm run crew
~~~

Add `-- --drill` to kill the process right after the fix, then continue with `npm run crew:resume -- JOB`.

### AI tools used besides Tirion

- **Codex (OpenAI)** wrote the first version of the project and later engineering passes.
- **Claude Code (Anthropic)** worked on the hosted service, its tests, the interface, the run log script and the GitHub checks, and reviewed the repair crew.
- **Gemma 3 1B**, run locally with Ollama, is the model behind the two night agents.
- **Claude Sonnet 5.6 (Anthropic)** is the model Tirion used to write and run the repair crew.

## Try it locally

You need Linux or WSL, Node 22.18 or later, and npm.

~~~bash
npm ci
npm run build
npm run platform
~~~

Open http://127.0.0.1:4180. The [local guide](docs/LOCAL-PLATFORM.md) covers sending a first event. The synthetic playground at http://127.0.0.1:4180/#play needs no account and sends nothing.

## Set up a webhook

1. Create a workspace and add a source. Copy its endpoint and signing secret into the sender.
2. Send an event and find it in the inbox.
3. Add an HTTPS destination, publish the ownership proof and enable it.
4. New events are delivered from then on. Check signatures with the destination secret, and use the `Idempotency-Key` header to ignore repeats.

~~~bash
read -rsp 'Signing secret ' secret; printf '%s' "$secret" | node scripts/send-event.mjs ENDPOINT order-1; unset secret
~~~

## How it works

One Node process serves the UI and API and runs the delivery worker. State lives in PostgreSQL: accounts, encrypted payloads and secrets, a lease-based queue, attempts, incidents and an append-only history. Row policies separate workspaces, and the web process signs in with a role that cannot bypass them. Local use replaces the server with embedded PGlite. See the [architecture](docs/ARCHITECTURE.md).

| Guide | For |
| --- | --- |
| [API](docs/API.md) and [report API](docs/REPORT-API.md) | Signing, endpoints, errors, limits and report contracts |
| [Deployment](docs/DEPLOYMENT.md) and [operations](docs/OPERATIONS.md) | Free hosting, backup, restore, rollback and recovery |
| [Agent operations](docs/AGENT-OPERATIONS.md) | What Tirion can and cannot do |
| [Security](SECURITY.md) | Controls, known limits and how to report a problem |
| [Playground inspector](docs/USER_GUIDE.md) | The local receiver experiment and its evidence |
| [Interface guide](docs/UI_GUIDE.md) | Pages, themes, drawings and how to check a change |
| [Status](DEVELOPMENT_STATUS.md) | What has been tested and what has not |

## Beta limits

Each workspace has 1,000 new events and 5 MB a day, 64 KB for each payload, 10 sources, destinations and members, and 10 invitations a day. Payloads are kept for 7 days unless you choose 1 to 30. On free hosting the service sleeps when idle, and the first request can take about a minute. Keep your sender's own retries on. Do not send card data, health records, government IDs or passwords.

## Contribute and give feedback

Use the feedback form in Settings or [open an issue](https://github.com/pulkitsinghdev/hooktrace/issues). Report vulnerabilities [privately](https://github.com/pulkitsinghdev/hooktrace/security/advisories/new). Run `npm run check` before you send a change. The [development guide](docs/DEVELOPMENT.md) has the details.

Owner: [pulkitsinghdev](https://github.com/pulkitsinghdev). Development history: [provenance record](docs/PROVENANCE.md). License: [MIT](LICENSE). Fonts and adapted components keep their own licences, listed in [third-party notices](THIRD_PARTY_NOTICES.md).

Made with ❤️ by [Pulkit Singh](https://github.com/pulkitsinghdev)
