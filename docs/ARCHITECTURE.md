# HookTrace architecture

## Context and trust boundaries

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
