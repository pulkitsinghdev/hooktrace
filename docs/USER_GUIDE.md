# Operate HookTrace

From a clone with Node 24 and Git, run npm ci, npm run build and npm run dashboard. Open http://127.0.0.1:4173. Leave that terminal open. Use npm.cmd if Windows blocks npm.ps1. No credentials are needed for the sample.

## Set up a workspace

The selector opens the built-in Credit ledger or another saved workspace. In Workspace choose New workspace, give it a unique name, set a delay from 0 to 3000 ms and optionally enable review. Create it, then select Run sample. Delay applies between sequential duplicates and before the crash retry. Save settings only affects future jobs. Archive hides a custom workspace while preserving its evidence. Restore it from Workspace. Each new job uses fresh ledgers.

To create and reopen a workspace through the same API from a second PowerShell terminal, use a unique name and the loopback service.

~~~powershell
$base = 'http://127.0.0.1:4173'
$headers = @{ Origin = $base; 'X-HookTrace' = 'local' }
function Invoke-HookTraceAction($route, $body) {
  Invoke-RestMethod "$base/api/$route" -Method Post -Headers $headers -ContentType 'application/json' -Body ($body | ConvertTo-Json)
}
$space = Invoke-HookTraceAction 'spaces' @{action='create'; name='Retry study'; retryDelayMs=500; review=$false}
(Invoke-RestMethod "$base/api/settings").spaces
$job = Invoke-HookTraceAction 'jobs' @{action='start'; workspace=$space.id}
$id = $job.id
Invoke-RestMethod "$base/api/jobs/$id"
~~~

## Follow the evidence

- Overview compares faulty and reference balances. Workspace shows the route map and contract after measurement. The job selector switches history within a workspace.
- Scenarios shows request time, event ID, byte count, status and receiver decisions. A lost ACK is stored as 0, never HTTP success. Each temporary SQLite database is removed after measurement. The crash retry reopens the same ledger.
- Agent activity distinguishes deterministic stages from persisted diagnosis and review. A sample has no live messages. For an older live run inspect the measured inputs, validated answer, recipient, attempts and timestamps. An unresolved intent requires investigation.
- Repair review shows the exact before and proposed after text. When review is enabled the runner pauses before the reference worker. Choose Approve reference comparison and continue to authorize only that comparison. The proposal is bound to the job and measured input. No merge or change to the application occurs.
- Verification repeats all eight measurements and checks types, lint and tests. Watch skips the code checks. Reference only means no live code change was accepted. A local pending gate is separate from the repository's CI gate.
- Recovery & audit shows the workflow ID, next operation, retention and replay. Open **Morning report** or navigate to `/#morning-report`. Select a job and workspace. The report shows the stored baseline, comparison (when available), decision, checks, recovery evidence and human actions. Unfinished jobs use a preliminary handover through the last recorded timestamp. Unknown accounting never counts as zero. Use the timeline filter to inspect recovery events.
- Local Omega audits appear under the Credit ledger workspace. These read-only records use the existing private SQLite journal. They show the measured fixture and receipts without implying a repair or Cloud analysis. A pending intent has no verified response. Never repeat it automatically.
- **Private Markdown** downloads a portable summary of the displayed evidence. **Print / Save PDF** includes the full timeline. **Export private JSON report** keeps the detailed local API record. It is unavailable in static snapshots. Treat all exports as private. Review and redact before sharing.
- The [hosted service architecture](HOSTED-ARCHITECTURE.md) describes a separate future service. Keep the dashboard on loopback.

## Stop and recover

Cancel run stops the dashboard's own sample process. Select Resume when available. For a terminal run, use npm run demo and note its ID. Press Ctrl+C during scenarios and use npm run resume -- ID in the same checkout. For a reproducible process kill use node scripts/process-drill.mjs. On Windows a runner killed in a child check may leave the finite check finishing independently.

~~~powershell
Invoke-HookTraceAction 'jobs' @{action='cancel'; id=$id}
# Wait for Cancelled. Inspect the audit before continuing.
Invoke-HookTraceAction 'jobs' @{action='resume'; id=$id}
Invoke-WebRequest "$base/api/jobs/$id/report" -OutFile "runs/$id/export.json"
~~~

These actions require a running dashboard job and a resumable state respectively. Export again after completion to include the outcome. The dashboard allows one managed job at a time. If a job is uncertain, inspect its intent, private workspace.json, Git status, patch and native completion evidence. Preserve the folder. There is no automatic reconciliation of unknown coding work. Damaged evidence requires human review.

## Integrations and troubleshooting

Workspace shows the provider target and whether local Cloud environment variables exist. Authentication is not inferred from a configured profile. Use node scripts/preflight.mjs --tirion to inspect the installed CLI without making a request. New audit and repair jobs stop at the transport interlock. Historical live work required an isolated, sandboxed Tirion installation, profile chatgpt, service openai_codex, gpt-6.3-astra and subscription billing. The retained adapter also requires HOOKTRACE_TIRION_PATH pointing to the trusted absolute CLI binary. It never uses that setting to bypass the missing hard attempt limit.

A completed trusted repair can be rechecked on clean main with npm run gate -- ID after privately configuring SONAR_PROJECT_KEY and SONAR_TOKEN in that process. The reader requires the exact candidate, revision, a post-receipt analysis and an actual gate. Keep tokens out of files and logs. For a fresh clone with no repair, inspect the Actions link in the README.

If no page appears, build first and verify the loopback port. If an action fails, check archived workspaces, duplicate names, pending jobs and the last audit event. An interrupted scenario repeats in a fresh ledger. An interrupted coding intent without a result must never be launched again on assumption.
