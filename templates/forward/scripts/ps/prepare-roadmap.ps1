# prepare-roadmap.ps1
# Helper específico do skill /reversa-plan.
# Garante que a pasta da feature ativa exista e devolve caminhos absolutos prontos.
# Pastas lidas de .reversa/state.json (output_folder e forward_folder, padrões _reversa_sdd e _reversa_forward).
#
# Uso:
#   prepare-roadmap.ps1 [-Json]
#
# Códigos de saída: 0 ok, 1 active-requirements ausente/invalido, 2 feature-dir invalida (absoluta, com .., fora da pasta forward) ou nao pode ser criada, 3 uso invalido.

param(
  [switch]$Json
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

# Raiz do projeto: primeira pasta acima do script que contém .reversa\ (fallback: ..\..\..).
$scriptDir   = Split-Path -Parent $PSCommandPath
$projectRoot = $null
$d = $scriptDir
while ($d) {
  if (Test-Path -LiteralPath (Join-Path $d '.reversa') -PathType Container) { $projectRoot = $d; break }
  $d = Split-Path -Parent $d
}
if (-not $projectRoot) { $projectRoot = (Resolve-Path (Join-Path $scriptDir '..\..\..')).Path }
$reversaDir = Join-Path $projectRoot '.reversa'

$outputFolder  = '_reversa_sdd'
$forwardFolder = '_reversa_forward'
$statePath = Join-Path $reversaDir 'state.json'
if (Test-Path -LiteralPath $statePath) {
  try {
    $state = Get-Content -LiteralPath $statePath -Raw -Encoding utf8 | ConvertFrom-Json
    if ($state.output_folder)  { $outputFolder  = [string]$state.output_folder }
    if ($state.forward_folder) { $forwardFolder = [string]$state.forward_folder }
  } catch { }
}
$sddDir = Join-Path $projectRoot $outputFolder
$active = Join-Path $reversaDir 'active-requirements.json'

if ($args.Count -gt 0) {
  [Console]::Error.WriteLine("uso invalido: $($args[0])")
  exit 3
}

if (-not (Test-Path -LiteralPath $active)) {
  [Console]::Error.WriteLine("erro: $active nao existe. rode reversa-requirements antes.")
  exit 1
}

try {
  $payload = Get-Content -LiteralPath $active -Raw -Encoding utf8 | ConvertFrom-Json
} catch {
  [Console]::Error.WriteLine("erro: active-requirements.json esta invalido: $($_.Exception.Message)")
  exit 1
}

$rel = $payload.'feature-dir'
if (-not $rel) {
  [Console]::Error.WriteLine("erro: campo feature-dir ausente em $active")
  exit 1
}

# Normaliza (barras invertidas viram /, sem ./ no inicio nem / no fim) e exige caminho relativo dentro da pasta forward.
function ConvertTo-RelPath([string]$p) {
  $p = $p.Replace('\', '/')
  if ($p.StartsWith('./')) { $p = $p.Substring(2) }
  return $p.TrimEnd('/')
}
$rel = ConvertTo-RelPath ([string]$rel)
$fwd = ConvertTo-RelPath $forwardFolder
$invalid = ($rel -match '^(/|[A-Za-z]:)') -or
           (('/' + $rel + '/') -like '*/../*') -or
           (-not $rel.StartsWith($fwd + '/', [System.StringComparison]::Ordinal)) -or
           ($rel.Length -le ($fwd.Length + 1))
if ($invalid) {
  [Console]::Error.WriteLine("erro: feature-dir invalida em ${active}: '$rel'. use um caminho relativo dentro de $fwd/, sem ..")
  exit 2
}

$featureDir    = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $rel))
$interfacesDir = Join-Path $featureDir 'interfaces'

# Contenção física: nenhuma pasta existente entre a raiz e a feature pode ser link (junction/symlink)
$rootFull = [System.IO.Path]::GetFullPath($projectRoot).TrimEnd('\', '/')
$d = $featureDir
while ($d -and ($d.TrimEnd('\', '/') -ne $rootFull)) {
  if (Test-Path -LiteralPath $d) {
    $item = Get-Item -LiteralPath $d -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
      [Console]::Error.WriteLine("erro: feature-dir invalida em ${active}: '$rel' aponta para fora do projeto (link).")
      exit 2
    }
  }
  $d = Split-Path -Parent $d
}

try {
  New-Item -ItemType Directory -Force -Path $interfacesDir | Out-Null
} catch {
  [Console]::Error.WriteLine("erro: nao foi possivel criar $($interfacesDir): $($_.Exception.Message)")
  exit 2
}

$requirementsPath  = Join-Path $featureDir 'requirements.md'
$roadmapPath       = Join-Path $featureDir 'roadmap.md'
$investigationPath = Join-Path $featureDir 'investigation.md'
$dataDeltaPath     = Join-Path $featureDir 'data-delta.md'
$onboardingPath    = Join-Path $featureDir 'onboarding.md'

$result = [ordered]@{
  'project-root' = $projectRoot
  'sdd-dir'      = $sddDir
  'feature-dir'  = $featureDir
  'requirements' = [ordered]@{
    path    = $requirementsPath
    present = (Test-Path -LiteralPath $requirementsPath)
  }
  'roadmap' = [ordered]@{
    path             = $roadmapPath
    'already-exists' = (Test-Path -LiteralPath $roadmapPath)
  }
  'investigation'  = $investigationPath
  'data-delta'     = $dataDeltaPath
  'onboarding'     = $onboardingPath
  'interfaces-dir' = $interfacesDir
  'template'       = (Join-Path $reversaDir 'templates\roadmap-template.md')
}

if ($Json) {
  $result | ConvertTo-Json -Compress -Depth 4 | Write-Output
} else {
  Write-Output "feature-dir: $featureDir"
  Write-Output "requirements presente: $($result.requirements.present)"
  Write-Output "roadmap ja existe: $($result.roadmap.'already-exists')"
}

exit 0
