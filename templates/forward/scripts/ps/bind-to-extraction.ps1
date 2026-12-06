# bind-to-extraction.ps1
# Helper que lê a pasta de saída da pipeline reversa (output_folder do .reversa/state.json, padrão _reversa_sdd/) e devolve um JSON com as fontes canônicas que os skills forward devem consultar.
#
# Uso:
#   bind-to-extraction.ps1 [-Json] [-For <comando>]
#
# -For requirements   architecture, domain, inventory, principles
# -For plan           architecture, c4-context, state-machines, dependencies, code-analysis, principles
# -For to-do          architecture, code-analysis
# -For audit          architecture, domain
# -For coding         architecture, domain, code-analysis
# sem -For            todos os arquivos do _reversa_sdd
# principles é lido de .reversa/principles.md; os demais, da pasta de saída.
#
# Códigos de saída: 0 ok, 1 _reversa_sdd ausente, 2 uso inválido (argumento desconhecido, -For vazio ou desconhecido).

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

$outputFolder = '_reversa_sdd'
$statePath = Join-Path $reversaDir 'state.json'
if (Test-Path -LiteralPath $statePath) {
  try {
    $state = Get-Content -LiteralPath $statePath -Raw -Encoding utf8 | ConvertFrom-Json
    if ($state.output_folder) { $outputFolder = [string]$state.output_folder }
  } catch { }
}
$sddDir = Join-Path $projectRoot $outputFolder

# -For é lido de $args para que argumento invalido saia com 2 tambem sob powershell -File.
$validTargets = 'requirements, plan, to-do, todo, audit, coding'
$For = ''
$forGiven = $false
for ($i = 0; $i -lt $args.Count; $i++) {
  $a = [string]$args[$i]
  if ($a -eq '-For') {
    $forGiven = $true
    if ($i + 1 -lt $args.Count) { $i++; $For = [string]$args[$i] }
  } else {
    [Console]::Error.WriteLine("uso invalido: $a")
    exit 2
  }
}

$wanted = switch ($For) {
  'requirements' { @('architecture.md','domain.md','inventory.md','principles.md') }
  'plan'         { @('architecture.md','c4-context.md','state-machines.md','dependencies.md','code-analysis.md','principles.md') }
  'to-do'        { @('architecture.md','code-analysis.md') }
  'todo'         { @('architecture.md','code-analysis.md') }
  'audit'        { @('architecture.md','domain.md') }
  'coding'       { @('architecture.md','domain.md','code-analysis.md') }
  default        {
    if ($forGiven) {
      [Console]::Error.WriteLine("uso invalido: -For '$For'. valores validos: $validTargets")
      exit 2
    }
    @('architecture.md','c4-context.md','code-analysis.md','confidence-report.md','dependencies.md','domain.md','inventory.md','questions.md','state-machines.md')
  }
}

if (-not (Test-Path -LiteralPath $sddDir -PathType Container)) {
  [Console]::Error.WriteLine("erro: $sddDir nao existe. rode a pipeline reversa antes.")
  exit 1
}

$present = New-Object System.Collections.Generic.List[string]
$absent  = New-Object System.Collections.Generic.List[string]

foreach ($f in $wanted) {
  if ($f -eq 'principles.md') { $full = Join-Path $reversaDir $f } else { $full = Join-Path $sddDir $f }
  if (Test-Path -LiteralPath $full) {
    $present.Add($full) | Out-Null
  } else {
    $absent.Add($f) | Out-Null
  }
}

$result = [ordered]@{
  'sdd-dir' = $sddDir
  'target'  = $For
  'present' = @($present)
  'absent'  = @($absent)
}

if ($Json) {
  $result | ConvertTo-Json -Compress -Depth 4 | Write-Output
} else {
  Write-Output 'presentes:'
  foreach ($p in $present) { Write-Output "  $p" }
  Write-Output 'ausentes:'
  foreach ($a in $absent) { Write-Output "  $a" }
}

exit 0
