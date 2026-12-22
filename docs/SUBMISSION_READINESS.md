# Night Shift submission readiness

Use the [event rules](https://www.wemakedevs.org/hackathons/nightshift) and verify the commit visible on main at submission.

| Requirement | Status | Evidence or next check |
| --- | --- | --- |
| Public repository, MIT, README | VERIFIED | [Source](https://github.com/pulkitsinghdev/hooktrace) and [license](../LICENSE) |
| Earlier live Omega agents, worker and follow-up | VERIFIED | [Sanitized chronology](../runs/README.md). The follow-up was supervised. |
| Pull-the-plug procedure | VERIFIED | [Process drill](../scripts/process-drill.mjs) with actual termination, checkpoint resume and operation counts |
| Cloud main baseline | VERIFIED | [Passing analysis run](https://github.com/pulkitsinghdev/hooktrace/actions/runs/50987956360) on 481e184d0e206d7a704d205898c7daac9cf5bfda |
| Current release analysis | NOT VERIFIED until CI completes | Match the [latest workflow](https://github.com/pulkitsinghdev/hooktrace/actions/workflows/verify.yml) to the [Cloud revision](https://sonarcloud.io/dashboard?id=pulkitsinghdev_hooktrace&branch=main) |
| New live execution | BLOCKED | Independent hard provider-attempt limit unavailable |
| Uninterrupted six-hour agent work | NOT COMPLETED | Reference monitoring and simulated time do not qualify |
| Main development tool | NOT VERIFIED | Seek organizer confirmation with [provenance](PROVENANCE.md) |
| Owner registration and personal eligibility | NOT VERIFIED | Each participant must verify registration and ownership |
| Video, feedback and submission | NOT COMPLETED | [Recording sequence](DEMO.md) and [draft feedback](SUBMISSION.md) |

Do not assert qualification until all event requirements have been established.
