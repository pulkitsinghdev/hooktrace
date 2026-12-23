# Windows PowerShell 5.1 or PowerShell 7. Copy-only; no Ollama API, WSL, or network.
[CmdletBinding()]
param(
    [string]$Source = "$env:USERPROFILE\.ollama\models",
    [Parameter(Mandatory=$true)][string]$Export
)
$ErrorActionPreference = 'Stop'
$ManifestRel = 'manifests\registry.ollama.ai\library\gemma3\1b'
$ManifestSha = '97558784bdc9175075a72655bf360b15da17df6b3b9e5182af9f8c0c8e58ba7c'
$Weights = 'sha256:2f8c3d137f2496dcb4019e17a50f2974b89c1be1a742db3c80cc86f91cafeeef'

function Assert-Regular([string]$Path, [long]$Size, [string]$Sha) {
    $i = Get-Item -LiteralPath $Path -Force
    if ($i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $i.Length -ne $Size) { throw "Unexpected file type or size: $Path" }
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Sha) {
        throw "SHA-256 mismatch: $Path"
    }
}
function Assert-DirectoryChain([string]$Path) {
    for ($d = Get-Item -LiteralPath $Path -Force; $null -ne $d; $d = $d.Parent) {
        if (!$d.PSIsContainer -or ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Expected a real directory, not a junction/link: $($d.FullName)"
        }
    }
}

$Export = [IO.Path]::GetFullPath($Export)
if ($Export -notmatch '^[A-Za-z]:\\' -or (Test-Path -LiteralPath $Export)) {
    throw 'Choose a new folder on a local Windows drive; existing paths are not overwritten.'
}
Assert-DirectoryChain ([IO.Path]::GetDirectoryName($Export))
$Manifest = Join-Path $Source $ManifestRel
Assert-DirectoryChain ([IO.Path]::GetDirectoryName($Manifest))
$Blobs = Join-Path $Source 'blobs'
Assert-DirectoryChain $Blobs
$size = (Get-Item -LiteralPath $Manifest -Force).Length
if ($size -lt 1 -or $size -gt 65536) { throw 'Unexpected manifest size.' }
Assert-Regular $Manifest $size $ManifestSha
$m = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$entries = @($m.config) + @($m.layers)
$weight = @($m.layers | Where-Object { $_.mediaType -ceq 'application/vnd.ollama.image.model' })
if ($m.schemaVersion -ne 2 -or $entries.Count -ne 5 -or $weight.Count -ne 1 -or
    $weight[0].digest -cne $Weights -or $weight[0].size -ne 806058400) {
    throw 'Unexpected Gemma manifest descriptors.'
}
foreach ($e in $entries) {
    if ($e.digest -cnotmatch '^sha256:[a-f0-9]{64}$' -or $e.size -le 0) { throw 'Invalid descriptor.' }
    $blob = $e.digest.Replace(':','-')
    Assert-Regular (Join-Path $Blobs $blob) $e.size $e.digest.Substring(7)
}
# CreateNew behavior for the directory, and never replace an existing model file.
[void](New-Item -ItemType Directory -Path $Export)
$TargetManifest = Join-Path $Export $ManifestRel
$TargetBlobs = Join-Path $Export 'blobs'
[void][IO.Directory]::CreateDirectory(([IO.Path]::GetDirectoryName($TargetManifest)))
[void][IO.Directory]::CreateDirectory($TargetBlobs)
[IO.File]::Copy($Manifest,$TargetManifest,$false)
Assert-Regular $TargetManifest $size $ManifestSha
foreach ($e in $entries) {
    $blob = $e.digest.Replace(':','-')
    $dest = Join-Path $TargetBlobs $blob
    [IO.File]::Copy((Join-Path $Blobs $blob),$dest,$false)
    Assert-Regular $dest $e.size $e.digest.Substring(7)
}
Write-Output "Verified export: $Export (manifest and 5 referenced blobs; no credentials copied)."
