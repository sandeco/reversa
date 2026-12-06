# verify-prerequisites.ps1
# Helper genérico de pré-condições, chamado pelos skills forward do Reversa.
# Saída padrão JSON em uma única linha.
# Pastas lidas de .reversa/state.json (output_folder e forward_folder, padrões _reversa_sdd e _reversa_forward).
#
# Uso:
#   verify-prerequisites.ps1 [-Json] [-Require <campo>[,<campo>...]] [-Require <campo>] ...
#   Exemplo: powershell -File verify-prerequisites.ps1 -Json -Require active-requirements,feature-dir
#
# Campos suportados:
#   active-requirements, feature-dir, requirements, roadmap, actions, sdd, principles
#
# Códigos de saída: 0 ok, 1 faltando algo, 2 uso inválido.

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
$reversaDir  = Join-Path $projectRoot '.reversa'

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
$sddDir      = Join-Path $projectRoot $outputFolder
$forwardDir  = Join-Path $projectRoot $forwardFolder
$active      = Join-Path $reversaDir 'active-requirements.json'

# -Require é lido de $args: aceita -Require repetido e lista separada por virgula, tambem sob powershell -File.
$Require = New-Object System.Collections.Generic.List[string]
for ($i = 0; $i -lt $args.Count; $i++) {
  $a = [string]$args[$i]
  if ($a -ne '-Require') {
    [Console]::Error.WriteLine("uso invalido: $a")
    exit 2
  }
  $before = $Require.Count
  if ($i + 1 -lt $args.Count) {
    $i++
    foreach ($v in @($args[$i])) {
      foreach ($part in ([string]$v -split ',')) {
        if ($part.Trim()) { $Require.Add($part.Trim()) | Out-Null }
      }
    }
  }
  if ($Require.Count -eq $before) {
    [Console]::Error.WriteLine('uso invalido: -Require sem valor')
    exit 2
  }
}

$missing  = New-Object System.Collections.Generic.List[string]
$featureDir = ''

if (Test-Path -LiteralPath $active) {
  try {
    $payload    = Get-Content -LiteralPath $active -Raw -Encoding utf8 | ConvertFrom-Json
    $rel        = $payload.'feature-dir'
    if ($rel) { $featureDir = [System.IO.Path]::GetFullPath((Join-Path $projectRoot (([string]$rel).Replace('\', '/')))) }
  } catch {
    # JSON invalido, deixa featureDir vazio
  }
}

function Test-One {
  param([string]$Name)
  switch ($Name) {
    'active-requirements' {
      if (-not (Test-Path -LiteralPath $active)) { $missing.Add('active-requirements') | Out-Null }
    }
    'feature-dir' {
      if (-not $featureDir -or -not (Test-Path -LiteralPath $featureDir -PathType Container)) {
        $missing.Add('feature-dir') | Out-Null
      }
    }
    'requirements' {
      if (-not $featureDir -or -not (Test-Path -LiteralPath (Join-Path $featureDir 'requirements.md'))) {
        $missing.Add('requirements') | Out-Null
      }
    }
    'roadmap' {
      if (-not $featureDir -or -not (Test-Path -LiteralPath (Join-Path $featureDir 'roadmap.md'))) {
        $missing.Add('roadmap') | Out-Null
      }
    }
    'actions' {
      if (-not $featureDir -or -not (Test-Path -LiteralPath (Join-Path $featureDir 'actions.md'))) {
        $missing.Add('actions') | Out-Null
      }
    }
    'sdd' {
      if (-not (Test-Path -LiteralPath $sddDir -PathType Container)) { $missing.Add('sdd') | Out-Null }
    }
    'principles' {
      if (-not (Test-Path -LiteralPath (Join-Path $reversaDir 'principles.md'))) { $missing.Add('principles') | Out-Null }
    }
    default {
      $missing.Add("desconhecido:$Name") | Out-Null
    }
  }
}

foreach ($r in $Require) {
  if ($r) { Test-One -Name $r }
}

$result = [ordered]@{
  'project-root'         = $projectRoot
  'reversa-dir'          = $reversaDir
  'sdd-dir'              = $sddDir
  'forward-dir'          = $forwardDir
  'active-requirements'  = $active
  'feature-dir'          = $featureDir
  'missing'              = @($missing)
}

if ($Json) {
  $result | ConvertTo-Json -Compress -Depth 4 | Write-Output
} else {
  if ($missing.Count -eq 0) {
    Write-Output 'ok'
  } else {
    Write-Output ("faltando: " + ($missing -join ', '))
  }
}

if ($missing.Count -eq 0) { exit 0 } else { exit 1 }
