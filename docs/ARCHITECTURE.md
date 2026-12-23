# Architecture

HookTrace has two parts. The **workspace service** is the product. The **receiver experiment** is a local lab that measures one synthetic receiver and produced the archived six-hour run. They share the report engine and nothing else.

## Workspace service

~~~mermaid
flowchart LR
  S["Webhook sender"] -->|signed request| A["Express API"]
  B["Browser console"] --> A
  A --> P[("PostgreSQL")]
  W["Delivery worker, same process"] --> P
  W -->|proof check, then signed HTTPS| R["Your receiver"]
  P --> M["Morning After engine"]
  M --> B
  O["Operator's computer"] -.->|optional diagnosis receipt| A
~~~

| Part | Files |
| --- | --- |
| Accounts, sessions, email | `accounts.ts`, `mail.ts`, `limits.ts` |
| Ingestion and provider signatures | `server.ts`, `providers.ts` |
| Destinations, TLS transport, queue | `network.ts`, `rules.ts`, `delivery.ts` |
| Data, migrations, encryption, backup | `db.ts`, `migrations.ts`, `store.ts`, `dump.ts` |
| Start commands | `hosted.ts`, `admin.ts`, `start.ts` |
| Reports | `src/report/` |

**Accepting an event.** The signature is checked over the raw bytes. One transaction then locks the source, looks for a duplicate, counts the quota, stores the encrypted payload, creates the deliveries and writes the history. The sender gets 202 only after the commit.

**Sending.** The worker claims one due job with `for update skip locked` and a 60-second lease, and records the attempt before any network use. It resolves the host, refuses private addresses, proves ownership again and connects to that exact address with normal certificate checks. The request is written only after the TLS session is verified. A failure before that point is safe to retry. A failure after it is uncertain.

**After a crash.** An expired lease becomes uncertain and opens an incident. It is never sent again without a person, because the receiver may already have the event. The worker sleeps until the next due time, so an idle database can sleep too.

**Separation.** Every transaction switches to the `hooktrace_app` role and names its workspace. Row policies compare that name with every row. The few operations that cross workspaces are fixed database functions that return the minimum. The hosted process refuses to start with an owner or superuser role.

**Encryption.** Payloads and signing secrets use AES-256-GCM. Each value is bound to its workspace, purpose and row, so it cannot be moved. Keys have IDs, which allows rotation. Passwords use scrypt. Tokens are stored only as hashes.

**Not guaranteed.** Exactly-once delivery is not possible over HTTP. A receiver can see an event again after a replay, or when it is marked idempotent and an uncertain send is retried, so receivers should ignore a repeated `Idempotency-Key`. Rate limits are kept in memory for one process. Daily quotas are in the database.

# Receiver experiment

## Boundaries

A developer chooses the included sample. The only business effect is an increment to a synthetic credit balance. All HTTP requests in the test harness use a port assigned to a new loopback child. No customer repository, arbitrary URL or production account is accepted.

~~~mermaid
flowchart TD
  Dev["Developer"] -->|local CLI| Omega["Omega workflow"]
  Dev -->|read| UI["React dashboard"]
  UI -->|same origin| API["Loopback API"]
  API -->|sample process| Omega
  API --> Runs["Run folder"]
  Omega --> Runs
  Omega -->|synthetic requests| App["Express child"]
  App --> DB["SQLite credits"]
  Omega -->|bounded brief| T["Tirion in disposable Git directory"]
  T -->|one candidate file| Check["Source guard and regression tests"]
  Check --> Runs
  Dev -->|review and push| GH["GitHub Actions"]
  GH --> Cloud["SonarQube Cloud"]
  Cloud -->|analysis revision and gate| Omega
~~~

## Components and handoffs

~~~mermaid
flowchart TD
  map["Mapper · route and lines"] --> contract["Analyst · documented contract"]
  contract --> reproduce["Scenario engineer · measure baseline"]
  reproduce --> plan{"Confirmed duplicate?"}
  plan -->|yes| brief["Planner · one-file repair"]
  plan -->|no| report["Reporter · escalate"]
  brief --> mode{"Audit or repair?"}
  mode -->|yes| diagnosis["Omega diagnosis agent"]
  diagnosis --> reviewAgent["Omega remediation agent"]
  reviewAgent -->|block| report
  reviewAgent -->|agree| worker["Isolated coding worker in repair, reference in audit"]
  mode -->|no| worker
  worker --> guard{"Allowed change?"}
  guard -->|no| report
  guard -->|yes| verify["Verifier · same tests and independent checks"]
  verify --> gate{"Matching main analysis?"}
  gate -->|absent| review["Pending human action"]
  gate -->|present| decide["Accept or reject"]
  decide --> report
  review --> report
~~~

Omega owns ordering, checkpoint callbacks and resume. Each deterministic role reads the previous validated result from the run directory. The two optional agent steps use distinct instructions and independently validated Tirion sessions. Only the fixed repair brief can reach the coding worker. Demo and watch modes exercise the reference SQL without calling a model. They cannot earn repair acceptance.

## Business effect and failure model

The message ID is the single-provider business key. The row starts at one credit. The red fixture increments on conflict. The reference implementation uses one atomic insert with a uniqueness constraint and ignores an existing ID. A child can die after SQLite commits and before a response. A new process opens the same database and receives the retry. An independent connection measures credits. A provider assigning a new ID on each retry or an external email or charge needs a different contract and downstream idempotency.

## Lifecycle and persistence

~~~mermaid
stateDiagram-v2
  [*] --> Started
  Started --> Recorded: validated result saved
  Recorded --> Checkpointed: Omega callback
  Started --> Interrupted: hard stop
  Interrupted --> Started: repeat isolated reads or tests
  Interrupted --> Review: uncertain coding outcome
  Recorded --> Checkpointed: reuse saved result on replay
  Checkpointed --> Started: next role
  Checkpointed --> Finished: report saved
~~~

Each job has a stable ID. Each role has its own intent and result file. A temporary file is flushed before rename. The latest Omega checkpoint is separate from the timestamped append-only audit. A result wins over an older checkpoint. An interrupted coding operation without a saved result goes to review to avoid spending again. A separate recovery drill kills a workflow process and resumes it. An exclusive SQLite write transaction holds the job lease until process exit. New job results have separate checksums bound to the operation and ID. The runner checks node order, input identity, intents and saved result hashes before resume. Old records have no retroactive checksum guarantee. Local files assume a trusted disk and process-level crashes. They do not provide tamper resistance or distributed locking.

## Application boundary

The catalog in runs/workspaces.json is written under a separate local lease and replaced atomically. Each job snapshots workspace settings. The browser can start or cancel an owned sample, approve a bound comparison or resume an eligible sample. It cannot initiate model traffic or pass a target, command or filesystem path. Starting review is a deliberate pause before worker intent. The proposed change is bound to the measured rows, revision, job, SQL and available remediation. Only a matching single-use approval can release a paused comparison.

The installed Tirion transport is locked. Its documented turn cap cannot prove an independent network attempt limit. The retained bridge reserves one slot for each agent and three for the worker with create-once files. It validates provider, service tier, billing, attempts and a single turn after a response. These are additional checks, never pre-dispatch proof. Interrupted operations with uncertain external effects require reconciliation. A report is assembled on demand from the journal, receipts, stage results, latest checkpoint and explicit unknowns. A finished sample is never a live patch.

## Acceptance

The verifier checks the candidate as data against the reference and hashes it. Eight independently graded receiver cases, type checks, lint and tests precede a Cloud lookup. The reader checks clean main, the exact candidate bytes, the latest analysis revision, analysis time and gate by analysis ID. A missing gate leaves a repair for review. A failed gate or failed checks reject it. No action automatically merges or deploys code.
