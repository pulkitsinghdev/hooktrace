# Night Shift submission review

## What the runs prove

The pre-audit live repair changed the deliberately faulty SQLite write in a disposable repository. It reproduced the existing reference. Two native Omega agents were added later. Local tests exercise their routing with injected responses. In a separate supervised audit the diagnostician returned duplicate-credit. Omega persisted it and passed it to the reviewer, which returned ignore-id-conflict. The two actual subscription requests used 12,141 input tokens including 4,608 cached, plus 31 output tokens. The reference worker ran without a coding call. See [provenance](PROVENANCE.md).

## Reproduce the process interruption

1. Use Node 24, Git and a clean checkout. Run `npm ci` and `npm run check`.
2. Run `node scripts/process-drill.mjs`. It starts a real demo process with a dedicated temporary ledger directory, waits until the scenario operation has created a nonempty SQLite ledger, and kills only that child. It starts a new process using the same job ID.
3. Inspect the printed JSONL path under runs/local-evidence and the matching runs directory. Confirm the interrupted child exited before the new process started. Compare map and contract hashes and count the stage starts. Scenarios should start twice. Each other tool should start once.
4. A successful reference drill is separate from a live coding job. Never replay a coding call with an unresolved intent. Do not splice evidence from different attempts. A hard stop can leave synthetic temporary files.

## Submission checklist

See the [release checklist](SUBMISSION_READINESS.md) for current status and the [recording sequence](DEMO.md). The deadline is December 23, 2026 at 11:59 PM IST.

## Feedback drafts for owner review

**What worked in Tirion?** The CLI recorded the provider, model, sandbox status and session for each development task. We could compare its patches with the file changes and run our own checks. The isolated repair changed one SQL statement and passed all eight local scenarios.

**What was difficult in Tirion?** Windows created empty metadata directories in the isolated checkout. The original file guard treated them as edits. We now check that the directories are empty and reject unexpected files or links. A later development session reached the plan limit after saving edits. A noninteractive remaining-allowance check would make a scheduled run easier to budget.

**What worked in Omega?** Two distinct live executions shared the persisted diagnosis. A saved checkpoint identified the next incomplete operation after an interruption. A separate operation record let the application reuse completed outputs. The first recovery attempt exposed a real type-check failure, which prevented a false success.

**What was difficult in Omega?** The checkpoint on an event could be absent. The workflow also warned that a running tool can repeat without a durable journal. A minimal example combining persisted agent outputs, one-shot external operations and recovery on Windows would help.

These are draft answers. No form has been submitted.
