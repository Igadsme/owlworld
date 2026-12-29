# Shared by the scripts in this folder.
set -eu
cd "$(dirname "$0")/.."
ENV_FILE="${ENV_FILE:-.env}"
[ -f "$ENV_FILE" ] || { echo "Missing deploy/$ENV_FILE. Copy .env.example and fill it in." >&2; exit 1; }
compose() {
  # COMPOSE_FILES lets staging add its override: COMPOSE_FILES="compose.yml compose.staging.yml"
  set -- $(for file in ${COMPOSE_FILES:-compose.yml}; do printf -- '-f %s ' "$file"; done) --env-file "$ENV_FILE" "$@"
  docker compose "$@"
}
