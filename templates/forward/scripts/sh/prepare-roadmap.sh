#!/usr/bin/env bash
#
# prepare-roadmap.sh
# Helper específico do skill /reversa-plan.
# Garante que a pasta da feature ativa esteja pronta para receber roadmap, investigation, data-delta, onboarding e interfaces/.
# Emite JSON com caminhos absolutos prontos para o agente usar.
# Pastas lidas de .reversa/state.json (output_folder e forward_folder, padrões _reversa_sdd e _reversa_forward).
#
# Uso:
#   prepare-roadmap.sh [--json]
#
# Códigos de saída:
#   0 = sucesso, JSON emitido
#   1 = active-requirements.json ausente ou inválido
#   2 = feature-dir inválida (absoluta, com .., fora da pasta forward) ou não pôde ser criada
#   3 = uso inválido

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Raiz do projeto: primeira pasta acima do script que contém .reversa/ (fallback: ../../..).
find_root() {
  local d="$SCRIPT_DIR"
  while [ -n "$d" ] && [ "$d" != "/" ] && [ "$d" != "." ]; do
    if [ -d "$d/.reversa" ]; then printf '%s' "$d"; return 0; fi
    d="$(dirname "$d")"
  done
  (cd "$SCRIPT_DIR/../../.." && pwd)
}

# No Git Bash/Cygwin devolve o caminho nativo (C:/...), que consumidores Windows conseguem abrir.
native_dir() {
  case "${OSTYPE:-}" in
    msys*|cygwin*) (cd "$1" && { pwd -W 2>/dev/null || cygpath -m "$PWD" 2>/dev/null || pwd; }) ;;
    *) (cd "$1" && pwd) ;;
  esac
}

# Lê uma chave string do topo de um JSON. Com node decodifica escapes e tolera BOM; sem node cai para grep/sed.
json_get() {
  if command -v node >/dev/null 2>&1; then
    node -e 'try{const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8").replace(/^\uFEFF/,""));const v=o[process.argv[2]];if(typeof v==="string")process.stdout.write(v)}catch(e){}' "$1" "$2"
  else
    grep -o "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$1" 2>/dev/null | head -n 1 | sed 's/.*"\([^"]*\)"$/\1/'
  fi
}

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/	/\\t/g' | awk 'NR>1{printf "\\n"}{printf "%s",$0}'
}

# Normaliza um caminho relativo: barras invertidas viram /, tira ./ do início e / do fim.
norm_rel() {
  local p
  p="$(printf '%s' "$1" | tr '\\' '/')"
  p="${p#./}"
  while [ "${p%/}" != "$p" ]; do p="${p%/}"; done
  printf '%s' "$p"
}

PROJECT_ROOT="$(native_dir "$(find_root)")"
REVERSA_DIR="$PROJECT_ROOT/.reversa"
OUTPUT_FOLDER=""
FORWARD_FOLDER=""
if [ -f "$REVERSA_DIR/state.json" ]; then
  OUTPUT_FOLDER="$(json_get "$REVERSA_DIR/state.json" output_folder)"
  FORWARD_FOLDER="$(json_get "$REVERSA_DIR/state.json" forward_folder)"
fi
[ -n "$OUTPUT_FOLDER" ] || OUTPUT_FOLDER="_reversa_sdd"
[ -n "$FORWARD_FOLDER" ] || FORWARD_FOLDER="_reversa_forward"
SDD_DIR="$PROJECT_ROOT/$(norm_rel "$OUTPUT_FOLDER")"
ACTIVE="$REVERSA_DIR/active-requirements.json"

JSON_MODE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --json) JSON_MODE=1; shift ;;
    *) echo "uso invalido: $1" >&2; exit 3 ;;
  esac
done

if [ ! -f "$ACTIVE" ]; then
  echo "erro: $ACTIVE nao existe. rode reversa-requirements antes." >&2
  exit 1
fi

feature_dir_rel="$(json_get "$ACTIVE" feature-dir)"
if [ -z "$feature_dir_rel" ]; then
  echo "erro: campo feature-dir nao encontrado em $ACTIVE" >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  case "$feature_dir_rel" in
    *\\*) echo "erro: feature-dir com escape JSON em $ACTIVE; instale node para ler este arquivo." >&2; exit 1 ;;
  esac
fi

feature_dir_rel="$(norm_rel "$feature_dir_rel")"
forward_rel="$(norm_rel "$FORWARD_FOLDER")"
invalid=0
case "$feature_dir_rel" in
  /*|[A-Za-z]:*) invalid=1 ;;
esac
case "/$feature_dir_rel/" in
  */../*) invalid=1 ;;
esac
case "$feature_dir_rel/" in
  "$forward_rel"/?*) ;;
  *) invalid=1 ;;
esac
if [ $invalid -eq 1 ]; then
  echo "erro: feature-dir invalida em $ACTIVE: '$feature_dir_rel'. use um caminho relativo dentro de $forward_rel/, sem .." >&2
  exit 2
fi

feature_dir="$PROJECT_ROOT/$feature_dir_rel"

# Contenção física: o ancestral existente mais próximo, com links resolvidos, tem de ficar dentro da raiz
anc="$feature_dir"
while [ ! -d "$anc" ]; do anc="$(dirname "$anc")"; done
anc_phys="$(cd "$anc" && pwd -P)"
root_phys="$(cd "$PROJECT_ROOT" && pwd -P)"
case "$anc_phys/" in
  "$root_phys"/*) ;;
  *) echo "erro: feature-dir invalida em $ACTIVE: '$feature_dir_rel' aponta para fora do projeto (link)." >&2; exit 2 ;;
esac

mkdir -p "$feature_dir/interfaces" || { echo "erro: nao foi possivel criar $feature_dir/interfaces" >&2; exit 2; }

requirements_path="$feature_dir/requirements.md"
roadmap_path="$feature_dir/roadmap.md"
investigation_path="$feature_dir/investigation.md"
data_delta_path="$feature_dir/data-delta.md"
onboarding_path="$feature_dir/onboarding.md"
interfaces_dir="$feature_dir/interfaces"

requirements_present=false
[ -f "$requirements_path" ] && requirements_present=true

roadmap_already=false
[ -f "$roadmap_path" ] && roadmap_already=true

if [ $JSON_MODE -eq 1 ]; then
  printf '{'
  printf '"project-root":"%s",' "$(json_escape "$PROJECT_ROOT")"
  printf '"sdd-dir":"%s",' "$(json_escape "$SDD_DIR")"
  printf '"feature-dir":"%s",' "$(json_escape "$feature_dir")"
  printf '"requirements":{"path":"%s","present":%s},' "$(json_escape "$requirements_path")" "$requirements_present"
  printf '"roadmap":{"path":"%s","already-exists":%s},' "$(json_escape "$roadmap_path")" "$roadmap_already"
  printf '"investigation":"%s",' "$(json_escape "$investigation_path")"
  printf '"data-delta":"%s",' "$(json_escape "$data_delta_path")"
  printf '"onboarding":"%s",' "$(json_escape "$onboarding_path")"
  printf '"interfaces-dir":"%s",' "$(json_escape "$interfaces_dir")"
  printf '"template":"%s"' "$(json_escape "$REVERSA_DIR/templates/roadmap-template.md")"
  printf '}\n'
else
  echo "feature-dir: $feature_dir"
  echo "requirements presente: $requirements_present"
  echo "roadmap ja existe: $roadmap_already"
fi

exit 0
