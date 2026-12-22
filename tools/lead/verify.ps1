# pwsh tools/lead/verify.ps1
# Build and boot exactly what HEAD holds (not the working tree, which parallel workers may be editing).
# node_modules here is a REAL folder of per-package junctions, minus .cache, so this build's optimizer cache
# (node_modules/.cache/pc-assets) is its own and never touches a running worker's.
# Junctions are ALWAYS removed one by one with rmdir before anything deletes a folder (deleting through a
# junction empties the real package).
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
New-Item -ItemType Directory -Force (Join-Path $repo 'scratch') | Out-Null
$v = Join-Path $repo 'scratch\verify'
$real = Join-Path $repo 'node_modules'

function Remove-Links($dir) {
  $nm = Join-Path $dir 'node_modules'
  if (-not (Test-Path $nm)) { return }
  $item = Get-Item $nm -Force
  if ($item.LinkType) { cmd /c rmdir "$nm"; return }            # old style: one junction for the whole folder
  foreach ($e in Get-ChildItem $nm -Force) {
    if ($e.LinkType) { cmd /c rmdir "$($e.FullName)" }
    elseif ($e.Name -like '@*') { foreach ($s in Get-ChildItem $e.FullName -Force) { if ($s.LinkType) { cmd /c rmdir "$($s.FullName)" } } }
  }
}

Remove-Links $v
if (Test-Path $v) { Remove-Item -Recurse -Force $v }
New-Item -ItemType Directory $v | Out-Null
Set-Location $repo
git archive HEAD | tar -x -C $v
Set-Location $v
New-Item -ItemType Directory node_modules | Out-Null
foreach ($e in Get-ChildItem $real -Force) {
  if ($e.Name -eq '.cache') { continue }
  if ($e.Name -like '@*') {
    New-Item -ItemType Directory "node_modules\$($e.Name)" | Out-Null
    foreach ($s in Get-ChildItem $e.FullName -Force) { cmd /c mklink /J "node_modules\$($e.Name)\$($s.Name)" "$($s.FullName)" | Out-Null }
  } elseif ($e.PSIsContainer) { cmd /c mklink /J "node_modules\$($e.Name)" "$($e.FullName)" | Out-Null }
  else { Copy-Item $e.FullName node_modules\ }
}
try {
  npx tsc --noEmit -p . ; "tsc exit $LASTEXITCODE"
  npx vite build *> ..\verify_build.log ; "build exit $LASTEXITCODE"
  New-Item -ItemType Directory -Force shots\lead | Out-Null
  foreach ($r in @(@('high','--query','q=high'), @('main','--query','bridge=8&stage=4&q=medium'), @('mobile','--mobile'), @('auto'))) {
    $n = $r[0]; $rest = @($r | Select-Object -Skip 1)
    $o = node tools/shot.mjs "shots/lead/$n.png" --dist --wait 5000 @rest 2>&1 | Out-String
    $m = [regex]::Match($o, '"errors":\s*\[[^\]]*\]')
    "$n : $(if ($m.Success) { $m.Value } else { 'NO RESULT: ' + $o.Substring([Math]::Max(0, $o.Length - 300)) })"
  }
} finally {
  Set-Location $repo
  Remove-Links $v
  "links removed; real node_modules ok: $(Test-Path "$real\three\package.json")"
}
