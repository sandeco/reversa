#!/usr/bin/env bash
#
# prepare-roadmap.sh
# Helper específico do skill /reversa-plan.
# Garante que a pasta da feature ativa esteja pronta para receber roadmap, investigation, data-delta, onboarding e interfaces/.
# Emite JSON com caminhos absolutos prontos para o agente usar.
#
# Uso:
#   prepare-roadmap.sh [--json]
#
# Códigos de saída:
#   0 = sucesso, JSON emitido
#   1 = active-requirements.json ausente ou inválido
#   2 = feature-dir não existe e não pôde ser criada
#   3 = uso inválido

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
REVERSA_DIR="$PROJECT_ROOT/.reversa"
SDD_DIR="$PROJECT_ROOT/_reversa_sdd"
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

feature_dir_rel="$(grep -o '"feature-dir"[[:space:]]*:[[:space:]]*"[^"]*"' "$ACTIVE" | sed 's/.*"\([^"]*\)"$/\1/' | head -n 1)"
if [ -z "$feature_dir_rel" ]; then
  echo "erro: campo feature-dir nao encontrado em $ACTIVE" >&2
  exit 1
fi

feature_dir="$PROJECT_ROOT/$feature_dir_rel"
mkdir -p "$feature_dir/interfaces" || { echo "erro: nao foi possivel criar $feature_dir/interfaces" >&2; exit 2; }

requirements_path="$feature_dir/requirements.md"
roadmap_path="$feature_dir/roadmap.md"
investigation_path="$feature_dir/investigation.md"
data_delta_path="$feature_dir/data-delta.md"
onboarding_path="$feature_dir/onboarding.md"
interfaces_dir="$feature_dir/interfaces"

requirements_present=0
[ -f "$requirements_path" ] && requirements_present=1

roadmap_already=0
[ -f "$roadmap_path" ] && roadmap_already=1

if [ $JSON_MODE -eq 1 ]; then
  node -e '
    const [root, sdd, feature, req, present, roadmap, exists, investigation,
      delta, onboarding, interfaces, template] = process.argv.slice(1);
    console.log(JSON.stringify({
      "project-root": root, "sdd-dir": sdd, "feature-dir": feature,
      requirements: { path: req, present: Number(present) },
      roadmap: { path: roadmap, "already-exists": Number(exists) },
      investigation, "data-delta": delta, onboarding, "interfaces-dir": interfaces, template
    }));
  ' -- "$PROJECT_ROOT" "$SDD_DIR" "$feature_dir" "$requirements_path" "$requirements_present" \
    "$roadmap_path" "$roadmap_already" "$investigation_path" "$data_delta_path" \
    "$onboarding_path" "$interfaces_dir" "$REVERSA_DIR/templates/roadmap-template.md" || exit 1
else
  echo "feature-dir: $feature_dir"
  echo "requirements presente: $requirements_present"
  echo "roadmap ja existe: $roadmap_already"
fi

exit 0
