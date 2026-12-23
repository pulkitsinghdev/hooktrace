# UI handover

The interface works and is deliberately plain. A redesign can replace any component without changing the server or the report engine.

## Contracts to keep

- **Client and types:** `web/api.ts`. All calls go through `api<T>()`, which throws `ApiError` with `code` and `status`. See the [API](API.md).
- **Reports:** `src/report/types.ts`. `Night` in `web/night.tsx` renders any `Report`. `Showcase` renders the public package. See the [report API](REPORT-API.md).
- **Playground:** `simulate(ids)` in `web/simulate.ts` returns a normal `Report` from fixed scenarios.
- **One-time links:** `#verify=`, `#reset=`, `#invite=` and `#forgot`. Read them once and clear the address bar at once.
- **Always visible:** the source label (hosted, local, archive or synthetic), trust labels, uncertain outcomes and the warning before sending an uncertain or delivered event again.

## Screens ready for redesign

Entry and account forms, inbox, sources, destinations, incidents and deliveries, Morning After, settings, playground, six-hour run, quick start and the policy pages. Loading, empty, error, limit and read-only states exist on each data screen.

## Events for an animated agent

Drive visual states from recorded data only. Never show work that has no record.

| State | Source |
| --- | --- |
| idle | No due work: `metrics.queue.waiting` is 0 |
| waiting | Jobs in `queued` or `retry`, with `due` |
| working | Job in `sending`, or a diagnosis turn in an archived report |
| success, recovered | Job `delivered`, or a report execution with `recovered: true` |
| needs a person | Open incident, or `approval`, `dead`, `uncertain` |
| handing over | Report `handovers[]` |
| diagnosis proposed, approved, completed, rejected | `tasks[].state` in an incident |

Report panels carry `scene`, `caption`, `claim` and `facts`. An animation can map `scene` to a pose and link to the claim. There is no push channel. Poll `/metrics` and `/incidents` no more than every 30 seconds, so a free database can sleep.

## Voice input boundary

Voice input is not implemented, and the content policy currently blocks the microphone. If it is added:

- keep recognition on the device, or ask for consent before any audio leaves it
- produce text that fills a visible field, and let the person submit it
- never trigger replay, approve, delete or secret actions by voice alone
- change `Permissions-Policy` in `server.ts` for that page only

`Listen` in `web/night.tsx` is output only. It uses voices installed on the device and reads `report.briefing`, which contains verified and derived claims only.

## Known interface gaps

- Pages do not scroll sideways at 375 px, but the phone navigation takes much of the first screen, and wide attempt tables scroll inside their own box.
- Buttons wrap in long rows on phones. Confirmation uses the browser's dialog.
- Times are in UTC only. There is no light theme.
- Not checked with a screen reader. Labels, focus outlines, status regions and reduced motion are in place.
