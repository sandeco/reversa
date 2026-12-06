#!/usr/bin/env bash
#
# verify-prerequisites.sh
# Helper genérico de pré-condições, chamado pelos skills forward do Reversa.
#
# Saída padrão JSON em uma única linha. O agente lê e age conforme os campos.
# Sem dependências externas além de bash; node opcional (decodifica escapes JSON e tolera BOM).
# Pastas lidas de .reversa/state.json (output_folder e forward_folder, padrões _reversa_sdd e _reversa_forward).
#
# Uso:
#   verify-prerequisites.sh [--json] [--require <campo>[,<campo>...]] [--require <campo>] ...
#
# Campos suportados em --require:
#   active-requirements   Exige que .reversa/active-requirements.json exista.
#   feature-dir           Exige que a pasta apontada por active-requirements exista.
#   requirements          Exige feature-dir/requirements.md.
#   roadmap               Exige feature-dir/roadmap.md.
#   actions               Exige feature-dir/actions.md.
#   sdd                   Exige a pasta de saída (output_folder, padrão _reversa_sdd/) presente.
#   principles            Exige .reversa/principles.md.
#
# Códigos de saída:
#   0 = todos os requisitos batem
#   1 = pelo menos um requisito faltou (detalhes no JSON)
#   2 = uso inválido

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
FORWARD_DIR="$PROJECT_ROOT/$(norm_rel "$FORWARD_FOLDER")"
ACTIVE="$REVERSA_DIR/active-requirements.json"

JSON_MODE=0
REQUIRES=()

while [ $# -gt 0 ]; do
  case "$1" in
    --json) JSON_MODE=1; shift ;;
    --require)
      if [ $# -lt 2 ] || [ -z "$2" ]; then echo "uso invalido: --require sem valor" >&2; exit 2; fi
      old_ifs="$IFS"; IFS=','
      for r in $2; do REQUIRES+=("$r"); done
      IFS="$old_ifs"
      shift 2 ;;
    *) echo "uso invalido: $1" >&2; exit 2 ;;
  esac
done

missing=()
feature_dir=""

if [ -f "$ACTIVE" ]; then
  feature_dir_rel="$(json_get "$ACTIVE" feature-dir)"
  if ! command -v node >/dev/null 2>&1; then
    # sem node os escapes JSON nao sao decodificados; melhor nao apontar para a pasta errada
    case "$feature_dir_rel" in *\\*) feature_dir_rel="" ;; esac
  fi
  if [ -n "$feature_dir_rel" ]; then
    feature_dir="$PROJECT_ROOT/$(printf '%s' "$feature_dir_rel" | tr '\\' '/')"
  fi
fi

check_one() {
  local name="$1"
  case "$name" in
    active-requirements)
      [ -f "$ACTIVE" ] || missing+=("active-requirements")
      ;;
    feature-dir)
      if [ -z "$feature_dir" ] || [ ! -d "$feature_dir" ]; then
        missing+=("feature-dir")
      fi
      ;;
    requirements)
      [ -n "$feature_dir" ] && [ -f "$feature_dir/requirements.md" ] || missing+=("requirements")
      ;;
    roadmap)
      [ -n "$feature_dir" ] && [ -f "$feature_dir/roadmap.md" ] || missing+=("roadmap")
      ;;
    actions)
      [ -n "$feature_dir" ] && [ -f "$feature_dir/actions.md" ] || missing+=("actions")
      ;;
    sdd)
      [ -d "$SDD_DIR" ] || missing+=("sdd")
      ;;
    principles)
      [ -f "$REVERSA_DIR/principles.md" ] || missing+=("principles")
      ;;
    *)
      missing+=("desconhecido:$name")
      ;;
  esac
}

for r in ${REQUIRES[@]+"${REQUIRES[@]}"}; do
  [ -n "$r" ] && check_one "$r"
done

emit_json() {
  printf '{'
  printf '"project-root":"%s",' "$(json_escape "$PROJECT_ROOT")"
  printf '"reversa-dir":"%s",' "$(json_escape "$REVERSA_DIR")"
  printf '"sdd-dir":"%s",' "$(json_escape "$SDD_DIR")"
  printf '"forward-dir":"%s",' "$(json_escape "$FORWARD_DIR")"
  printf '"active-requirements":"%s",' "$(json_escape "$ACTIVE")"
  printf '"feature-dir":"%s",' "$(json_escape "$feature_dir")"
  printf '"missing":['
  local first=1
  for m in "${missing[@]:-}"; do
    if [ -z "$m" ]; then continue; fi
    if [ $first -eq 1 ]; then first=0; else printf ','; fi
    printf '"%s"' "$(json_escape "$m")"
  done
  printf ']}'
  printf '\n'
}

if [ $JSON_MODE -eq 1 ]; then
  emit_json
else
  if [ ${#missing[@]} -eq 0 ]; then
    echo "ok"
  else
    echo "faltando: ${missing[*]}"
  fi
fi

if [ ${#missing[@]} -eq 0 ]; then
  exit 0
else
  exit 1
fi
