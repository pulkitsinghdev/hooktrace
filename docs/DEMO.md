# Recording plan · 2 minutes 50 seconds

Use actual footage only. Record the real handoff and recovery before editing. Omit any claim you cannot show. The following narration leaves room for live output.

**Opening.** “A webhook can arrive twice even when the first credit was committed. HookTrace checks the balance independently, including after a lost acknowledgement.”

**Build and handoff.** “Codex produced the first sample. Tirion implemented the checkpoint fix, worker validation and two Omega agent steps. The diagnostic agent reads measurements. The reviewer checks its finding before a narrowly scoped repair can proceed.”

**Interruption.** “Here a real SQLite operation is in progress. We stop the runner. The next process reads the checkpoint. The unfinished measurements run again, while mapping and the contract keep their original results.”

**Result.** “Compare the credit counts before and after. The candidate must match a known reference. This example covers one SQLite effect. External payment systems would need their own safeguards.”

Show the actual gate, elapsed duration, failures and handoff records only when available. Do not use the earlier one-worker run as footage of a two-agent run.

| Time | What to show |
|---|---|
| 0:00–0:20 | Show the credit balance and explain how retrying an acknowledged or interrupted event could increment it twice. |
| 0:20–0:45 | Show genuine Tirion development history and the approved single-file repair brief. |
| 0:45–1:10 | Open the scenario explorer and compare expected and measured credits, including the lost acknowledgement. |
| 1:10–1:35 | Show node scripts/process-drill.mjs, the active ledger, stopped child, resumed scenario and retained hashes. Label edits that compress elapsed time. |
| 1:35–2:05 | Show the actual worker session, diff, post-repair assertions and main-branch quality gate for the matching SHA. |
| 2:05–2:35 | Show the real six-hour log, intervals, job IDs and failures. Explain exactly which work ran unattended. |
| 2:35–2:50 | End on the report, human action and the limits of the SQLite guarantee. |

The [official checklist](https://www.wemakedevs.org/hackathons/nightshift) asks for a public repo started during the event, the SonarQube project with a passing main gate, at least six uninterrupted hours of activity, a video of up to three minutes showing the build and interruption test, and the feedback form. Submit before 23 December 2026 at 11:59 PM IST. Check registration and the live rules before submitting. No video or form is included.
