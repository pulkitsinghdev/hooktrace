# Night Shift submission review

## What the runs prove

The pre-audit live repair changed the deliberately faulty SQLite write in a disposable repository. It reproduced the existing reference. Two native Omega agents were added later. Local tests exercise their routing with injected responses. In a separate supervised audit the diagnostician returned duplicate-credit. Omega persisted it and passed it to the reviewer, which returned ignore-id-conflict. The two actual subscription requests used 12,141 input tokens including 4,608 cached, plus 31 output tokens. The reference worker ran without a coding call. See [provenance](PROVENANCE.md).

## Reproduce the process interruption

1. Use Node 24, Git and a clean checkout. Run `npm ci` and `npm run check`.
2. Run `node scripts/process-drill.mjs`. It starts a real demo process with a dedicated temporary ledger directory, waits until the scenario operation has created a nonempty SQLite ledger, and kills only that child. It starts a new process using the same job ID.
3. Inspect the printed JSONL path under runs/local-evidence and the matching runs directory. Confirm the interrupted child exited before the new process started. Compare map and contract hashes and count the stage starts. Scenarios should start twice. Each other tool should start once.
4. A successful reference drill is separate from a live coding job. Never replay a coding call with an unresolved intent. Do not splice evidence from different attempts. A hard stop can leave synthetic temporary files.

## Submission checklist

- [x] MIT license and README with setup steps, roles, limitations and tool attribution.
- [x] Check the original Windows evidence and record both successes and failures.
- [x] Interrupt a real demo process during SQLite activity and verify exactly which stages repeat.
- [ ] Confirm registration for every participant, personal ownership, timing and main-tool eligibility.
- [x] Verify the supervised live two-agent handoff and retain the original receipts privately.
- [x] Observe both agents handing off to the real isolated coding worker in one job.
- [ ] Obtain a completed worker receipt, regression verdict and matching Cloud result in one accepted workflow. The bounded attempt stopped after the edit.
- [x] Review the sanitized Git tree and commit author and obtain explicit publication approval.
- [ ] Authorize GitHub and SonarQube Cloud separately. Create the public project during the event. Use CI-based analysis alone, with the event gate unchanged.
- [ ] Record the public project URL, analysis ID, exact passing main SHA and gate conditions. Recheck after any final push.
- [ ] Verify the model budget and schedule. Obtain explicit clearance before the overnight run. Retain one uninterrupted six-hour original log and review a safe copy for publication.
- [ ] Record real development, active agents and a process interruption. Follow the [demo plan](DEMO.md). Keep the video under three minutes.
- [ ] Review the feedback below against the actual form and submit the required links by December 23, 2026 at 11:59 PM IST.

## Feedback drafts for owner review

**What worked in Tirion?** The CLI recorded the provider, model, sandbox status and session for each development task. We could compare its patches with the file changes and run our own checks. The isolated repair changed one SQL statement and passed all eight local scenarios.

**What was difficult in Tirion?** Windows created empty metadata directories in the isolated checkout. The original file guard treated them as edits. We now check that the directories are empty and reject unexpected files or links. A later development session reached the plan limit after saving edits. A noninteractive remaining-allowance check would make a scheduled run easier to budget.

**What worked in Omega?** Two distinct live executions shared the persisted diagnosis. A saved checkpoint identified the next incomplete operation after an interruption. A separate operation record let the application reuse completed outputs. The first recovery attempt exposed a real type-check failure, which prevented a false success.

**What was difficult in Omega?** The checkpoint on an event could be absent. The workflow also warned that a running tool can repeat without a durable journal. A minimal example combining persisted agent outputs, one-shot external operations and recovery on Windows would help.

These are draft answers. No form has been submitted.
