# Guided publication

This guide covers reviewed static playground snapshots. Keep both local listeners private. The [workspace runbook](LOCAL-PLATFORM.md) covers the single-owner local deployment and restore procedure.

## 1. Confirm local readiness

~~~powershell
git status --short --branch
git log -1 --oneline
git remote -v
npm.cmd ci
npm.cmd run check
npm.cmd run recovery
~~~

Expect a clean main branch, a local commit and successful checks. A new repository normally has no remote. Stop here if any check fails. Review the log files manually and copy only selected safe evidence under runs/published/ before a separate commit. Never stage .env or raw job directories.

## 2. GitHub checkpoint

Stop before authentication and publication. After you approve, sign in personally and create an empty GitHub repository without generated files. A public project exposes all commits and history. Review the license, provenance and every committed file first. With your own confirmed URL, the following commands add the remote locally and inspect it.

~~~powershell
$RepositoryUrl = Read-Host 'Paste the newly created GitHub HTTPS repository URL'
git remote add origin $RepositoryUrl
git remote -v
~~~

If origin already exists, inspect it rather than replacing it. Stop again before pushing. After approval, git push -u origin main publishes the branch. Expect a tracking branch and a GitHub commit matching git rev-parse HEAD. The initial main scan will fail if Sonar is not configured yet. Keep that failure visible.

## 3. SonarQube Cloud checkpoint

Stop before account linking or secret entry. Import the repository on [SonarQube Cloud](https://sonarcloud.io/), confirm the correct organization, main branch and plan, then choose CI-based analysis. Avoid running automatic analysis alongside CI. In GitHub Actions settings add SONAR_PROJECT_KEY and SONAR_ORGANIZATION as repository variables and SONAR_TOKEN as a secret. Follow the [official setup](https://docs.sonarsource.com/sonarqube-cloud/). Never include a token in a command, file, screenshot or chat.

Rerun the main workflow for the intended SHA. Inspect scanner output, the Cloud main branch revision and every gate condition. Correct failures in source and tests. Never relax the gate. In a local PowerShell session with privately configured read access, run npm.cmd run gate -- <repair-id>. The reader requires the latest matching main revision, reviewed candidate digest and a post-repair analysis. An unavailable or unsupported API leaves review pending. Configure protected branches and verified pre-merge checks separately before accepting contributions.

## 4. Dashboard checkpoint

For a static demo, start npm.cmd run dashboard locally. In another terminal, after manually inspecting the selected API response for private metadata, create a snapshot. It contains operational IDs, code excerpts and timestamps. Obtain approval before making it public.

~~~powershell
$RunId = [guid](Read-Host 'Reviewed run UUID')
$Snapshot = Invoke-RestMethod "http://127.0.0.1:4173/api/jobs/$RunId"
$Snapshot | ConvertTo-Json -Depth 30
~~~

Stop for review. After approval, generate a static build. The JSON file is written only to ignored dist.

~~~powershell
$env:VITE_SNAPSHOT = '1'
try {
  npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
  $Path = Join-Path (Get-Location) 'dist/snapshot.json'
  [IO.File]::WriteAllText($Path, ($Snapshot | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false))
} finally {
  Remove-Item Env:VITE_SNAPSHOT -ErrorAction SilentlyContinue
}
~~~

Preview the reviewed output locally with npm.cmd exec -- vite preview --host 127.0.0.1. Stop before deployment. After approval, use the static host's direct upload flow for dist only. Verify the deployed label says snapshot and the run ID matches. A snapshot cannot show new work. Rebuilding clears the snapshot.

Keep the worker local initially. A persistent hosted worker would require a private service with a writable persistent volume for runs, sandbox support for Tirion, restricted API access and a separate recovery test. The loopback API is unsuitable for public hosting. No deployment or purchase is included.
