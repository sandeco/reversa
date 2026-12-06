#!/usr/bin/env bash
#
# bind-to-extraction.sh
# Helper que lê a pasta de saída da pipeline reversa (output_folder do .reversa/state.json, padrão _reversa_sdd/) e devolve um JSON com as fontes canônicas que os skills forward devem consultar como contexto.
# Diferencial REVERSA: skills forward jamais partem do zero, sempre amarram raciocínio nos artefatos da pipeline reversa.
#
# Uso:
#   bind-to-extraction.sh [--json] [--for <comando>]
#
# Argumentos:
#   --for requirements   Lista architecture, domain, inventory, principles
#   --for plan           Lista architecture, c4-context, state-machines, dependencies, code-analysis, principles
#   --for to-do          Lista architecture, code-analysis
#   --for audit          Lista architecture, domain
#   --for coding         Lista architecture, domain, code-analysis (para gerar legacy-impact)
#   sem --for            Lista todos os arquivos presentes em _reversa_sdd/
#   principles é lido de .reversa/principles.md; os demais, da pasta de saída.
#
# Códigos de saída:
#   0 = sucesso
#   1 = _reversa_sdd ausente
#   2 = uso inválido (argumento desconhecido, --for vazio ou desconhecido)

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
[ -f "$REVERSA_DIR/state.json" ] && OUTPUT_FOLDER="$(json_get "$REVERSA_DIR/state.json" output_folder)"
[ -n "$OUTPUT_FOLDER" ] || OUTPUT_FOLDER="_reversa_sdd"
SDD_DIR="$PROJECT_ROOT/$(norm_rel "$OUTPUT_FOLDER")"

VALID_TARGETS="requirements, plan, to-do, todo, audit, coding"

JSON_MODE=0
TARGET=""
FOR_GIVEN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --json) JSON_MODE=1; shift ;;
    --for) shift; FOR_GIVEN=1; TARGET="${1:-}"; [ $# -gt 0 ] && shift ;;
    *) echo "uso invalido: $1" >&2; exit 2 ;;
  esac
done

declare -a wanted

case "$TARGET" in
  requirements) wanted=("architecture.md" "domain.md" "inventory.md" "principles.md") ;;
  plan)         wanted=("architecture.md" "c4-context.md" "state-machines.md" "dependencies.md" "code-analysis.md" "principles.md") ;;
  to-do|todo)   wanted=("architecture.md" "code-analysis.md") ;;
  audit)        wanted=("architecture.md" "domain.md") ;;
  coding)       wanted=("architecture.md" "domain.md" "code-analysis.md") ;;
  *)
    if [ $FOR_GIVEN -eq 1 ]; then
      echo "uso invalido: --for '$TARGET'. valores validos: $VALID_TARGETS" >&2
      exit 2
    fi
    wanted=("architecture.md" "c4-context.md" "code-analysis.md" "confidence-report.md" "dependencies.md" "domain.md" "inventory.md" "questions.md" "state-machines.md") ;;
esac

if [ ! -d "$SDD_DIR" ]; then
  echo "erro: $SDD_DIR nao existe. rode a pipeline reversa antes." >&2
  exit 1
fi

declare -a present
declare -a absent

for f in "${wanted[@]}"; do
  if [ "$f" = "principles.md" ]; then full="$REVERSA_DIR/$f"; else full="$SDD_DIR/$f"; fi
  if [ -f "$full" ]; then
    present+=("$full")
  else
    absent+=("$f")
  fi
done

emit_json() {
  printf '{'
  printf '"sdd-dir":"%s",' "$(json_escape "$SDD_DIR")"
  printf '"target":"%s",' "$(json_escape "$TARGET")"
  printf '"present":['
  local first=1
  for f in "${present[@]:-}"; do
    [ -z "$f" ] && continue
    if [ $first -eq 1 ]; then first=0; else printf ','; fi
    printf '"%s"' "$(json_escape "$f")"
  done
  printf '],'
  printf '"absent":['
  first=1
  for f in "${absent[@]:-}"; do
    [ -z "$f" ] && continue
    if [ $first -eq 1 ]; then first=0; else printf ','; fi
    printf '"%s"' "$(json_escape "$f")"
  done
  printf ']'
  printf '}\n'
}

if [ $JSON_MODE -eq 1 ]; then
  emit_json
else
  echo "presentes:"
  for f in "${present[@]:-}"; do
    [ -n "$f" ] && echo "  $f"
  done
  echo "ausentes:"
  for f in "${absent[@]:-}"; do
    [ -n "$f" ] && echo "  $f"
  done
fi

exit 0
