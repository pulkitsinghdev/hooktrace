# HookTrace architecture

## Context and trust boundaries

A developer chooses the included sample. The only business effect is an increment to a synthetic credit balance. All HTTP requests in the test harness use a port assigned to a new loopback child. No customer repository, arbitrary URL or production account is accepted.

~~~mermaid
flowchart TD
  Dev["Developer"] -->|local CLI| Omega["Omega workflow"]
  Dev -->|read| UI["React dashboard"]
  UI -->|GET only| API["Local evidence API"]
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

Each job has a stable ID. Each role has its own intent and result file. A temporary file is flushed before rename. The latest Omega checkpoint is separate from the timestamped append-only audit. A result wins over an older checkpoint. An interrupted coding operation without a saved result goes to review to avoid spending again. A separate recovery drill kills a workflow process and resumes it. Keep one operator per job. Local files assume a trusted disk and process-level crashes. They do not provide tamper resistance or distributed locking.

## Trade-offs and build order

Start with a signed, loopback-only Express fixture and explicit red and green assertions. Add the Omega runner, the one-file worker, recovery drill and main-branch gate. Validate locally before starting the sustained regression watch. Finish with the read-only UI and a human-reviewed publication. SQLite and per-job files keep the demo portable. A hosted worker needs persistent storage. Public UI builds must only display a separately reviewed snapshot.
