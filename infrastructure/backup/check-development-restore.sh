#!/usr/bin/env bash
# Local fictional Compose data only. Never accepts a restore destination or production URL.
set -euo pipefail
export MSYS_NO_PATHCONV=1
project=nexora-shalinda-dev
image=postgres:16-alpine
for service in postgres-control postgres-tenant; do
  source_id="$project-$service-1"
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$source_id")" == "$project" ]]
  [[ "$(docker inspect --format '{{.Config.Image}}' "$source_id")" == "$image" ]]
done
export POSTGRES_PASSWORD
POSTGRES_PASSWORD="$(openssl rand -hex 32)"
target="$(docker run --rm -d --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD "$image")"
unset POSTGRES_PASSWORD
trap 'docker stop "$target" >/dev/null' EXIT
for attempt in {1..40}; do
  if docker exec "$target" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
verify_copy() {
  local service=$1 role=$2 db=$3 query=$4 before after
  local source_id="$project-$service-1"
  before="$(docker exec "$source_id" psql -XAt -v ON_ERROR_STOP=1 -U "$role" -d "$db" -c "$query")"
  docker exec "$target" createdb -U postgres "$db"
  docker exec "$source_id" pg_dump -U "$role" -Fc --no-owner --no-privileges "$db" |
    docker exec -i "$target" pg_restore -U postgres --exit-on-error --no-owner --no-privileges --single-transaction -d "$db"
  after="$(docker exec "$target" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d "$db" -c "$query")"
  [[ -n "$before" && "$before" == "$after" ]] || { echo "Count mismatch on $service. Check for concurrent writes." >&2; exit 1; }
  echo "$service restore matched selected table counts"
}
verify_copy postgres-control nexora_control nexora_control_plane \
  'SELECT (SELECT count(*) FROM _prisma_migrations), (SELECT count(*) FROM clients), (SELECT count(*) FROM operational_events), (SELECT count(*) FROM admin_audit_logs)'
verify_copy postgres-tenant nexora_tenant_dev nexora_tenant_demo_restaurant \
  'SELECT (SELECT count(*) FROM _prisma_migrations), (SELECT count(*) FROM sales), (SELECT count(*) FROM inventory_balances), (SELECT count(*) FROM warranty_records), (SELECT count(*) FROM core_exchange_records)'
