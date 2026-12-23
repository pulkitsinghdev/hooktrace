# Night Shift submission readiness

Use the [event rules](https://www.wemakedevs.org/hackathons/nightshift) and verify the commit visible on main at submission.

| Requirement | Status | Evidence or next check |
| --- | --- | --- |
| Public repository, MIT, README | VERIFIED | [Source](https://github.com/pulkitsinghdev/hooktrace) and [license](../LICENSE) |
| Earlier live Omega agents, worker and follow-up | VERIFIED | [Sanitized chronology](../runs/README.md). The follow-up was supervised. |
| Pull-the-plug procedure | VERIFIED | [Process drill](../scripts/process-drill.mjs) with actual termination, checkpoint resume and operation counts |
| Cloud main baseline | VERIFIED | [Passing analysis run](https://github.com/pulkitsinghdev/hooktrace/actions/runs/50987956360) on 481e184d0e206d7a704d205898c7daac9cf5bfda |
| Current release analysis | CHECK BEFORE SUBMITTING | The [quality gate on main](https://sonarcloud.io/dashboard?id=pulkitsinghdev_hooktrace&branch=main) must pass at the latest commit |
| Agents acting on SonarQube findings | VERIFIED | [Crew log](../runs/repair-crew.log), with three rejected fixes and the two that were merged, [11](https://github.com/pulkitsinghdev/hooktrace/pull/11) and [13](https://github.com/pulkitsinghdev/hooktrace/pull/13). A person watched these jobs. |
| Six hours unattended | VERIFIED | [Run log](../runs/night-shift.log): 6 h 3 min 55 s, with 37 min 45 s of agent work. The rest was waiting, setup and measurement. |
| AI tools used | DISCLOSED | [README](../README.md#ai-tools-used-besides-tirion) and [provenance](PROVENANCE.md). The organisers judge the main-tool rule. |
| Owner registration and personal eligibility | NOT VERIFIED | Each participant must verify registration and ownership |
| Video, feedback and submission | OWNER | The owner publishes the video and sends the form |

Do not assert qualification until all event requirements have been established.
