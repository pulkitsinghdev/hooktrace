# Morning After report API

The report is a pure function of recorded facts. The same records give the same report, byte for byte. Types are in [src/report/types.ts](../src/report/types.ts), and the engine is [engine.ts](../src/report/engine.ts).

## Sources

| `source.kind` | Data | Where |
| --- | --- | --- |
| `cloud-workspace` | Hosted workspace | `GET /workspace/{space}/report` |
| `local-workspace` | Workspace on your computer | Same route, local service |
| `local-archive` | The archived six-hour run | `GET /api/night/report`, local dashboard only |
| `playground` | Synthetic | Built in the browser |

The label travels with every part and export, so synthetic, local and hosted data cannot be confused.

## Routes

Add `hours` (1 to 168, default 12), or `from` and `to` in ISO 8601. Fix both to get the same report again. Any member can read. Each workspace can build 30 reports a minute and 120 an hour. Up to 4 MB of stored payloads, oldest first, are hashed again for each report. The report says how many were left out.

| Route | Content |
| --- | --- |
| `/report` | Everything below, with the normalised record |
| `/report/summary`, `/metrics` | Headline with claim IDs / times and counts |
| `/report/timeline`, `/evidence` | Ordered events / every fact with its SHA-256 |
| `/report/ledger` | Claims with trust, value, calculation, facts, completeness and confidence |
| `/report/comic` | Panels: `scene`, `caption`, `claim`, `facts` |
| `/report/replay`, `/handovers` | Recovery steps / who passed work to whom |
| `/report/attention` | `proposed` steps and `performed` actions, kept apart |
| `/report/briefing` | Spoken lines, using verified and derived claims only |
| `/report/verification`, `/manifest` | Rebuild result / hashes of each section |
| `/report/public` | Sanitised package |
| `/export/json`, `/markdown`, `/html` | Private files |
| `/export/public` | Sanitised file with a short text to share |

Parts return `{version, source, window, [part]}`.

## Time

Each moment counts once, in this order: active work, scheduled wait, waiting only for a person, idle. The four add up to elapsed time. `unresolvedMs` is separate. It is the time in which at least one item needed a person, including overlaps.

## Trust

| Label | Rule |
| --- | --- |
| VERIFIED | Every supporting record has a proof: a payload digest checked again, a recorded receiver response, or a source file that matches its manifest |
| DERIVED | Calculated from records that lack such a proof |
| UNCERTAIN | The records show that the outcome is unknown |
| UNVERIFIED | Text from a model or a person. It is never spoken in the briefing. |

VERIFIED means that the record is consistent. It does not prove the business effect at the receiver.

## Comic scenes

`arrivals`, `delivery`, `retry`, `dead-letter`, `uncertain`, `interrupted`, `duplicate`, `refused`, `handover`, `recovery`, `quiet`, `shift-end`. A scene appears only when its claim exists. The caption is fixed text with recorded numbers.

## Integrity and sharing

The manifest holds a SHA-256 for each section and one for the whole report, over JSON with sorted keys. Verification rebuilds the report from its facts and compares everything. This finds changes made after export. It is not a signature, so it cannot prove who made a report.

Public packages contain counts, durations, captions, calculations and their own digest. They leave out names, addresses, IDs, times of day, notes, gaps and private digests. `completeness` says whether gaps exist.
