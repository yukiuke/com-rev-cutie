#!/usr/bin/env bash
# Host-side lifecycle helper for the local dev stack.
# Node tooling runs in the Toolbx container; Postgres/Redis run via `podman compose`.
set -euo pipefail

TOOLBOX_NAME="${TOOLBOX_NAME:-com-rev-cutie}"
TOOLBOX_IMAGE="${TOOLBOX_IMAGE:-registry.fedoraproject.org/fedora-toolbox:44}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Host PATH may contain nvm/asdf shims that leak into the toolbox; pin a clean one.
CLEAN_PATH="/usr/local/bin:/usr/bin:/bin"

log() { printf '\033[1;35m[dev]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[dev]\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: scripts/dev.sh <command> [args]

  setup [-y]    First-time setup: toolbox + Node 22, npm ci, .env, services, migrate, seed
  up            Start Postgres/Redis and the toolbox container
  down          Stop Postgres/Redis and the toolbox container (data is kept)
  status        Show container and service health
  run <cmd...>  Run a command inside the toolbox with .env loaded
                e.g. scripts/dev.sh run npm run dev

Environment: TOOLBOX_NAME (default: $TOOLBOX_NAME), TOOLBOX_IMAGE (default: $TOOLBOX_IMAGE)
EOF
}

ensure_host() {
  [[ -f /run/.toolboxenv || -f /run/.containerenv ]] && die "Run this script on the host, not inside a container."
  command -v podman >/dev/null || die "podman is not installed."
  command -v toolbox >/dev/null || die "toolbox is not installed."
}

toolbox_exists() { podman container exists "$TOOLBOX_NAME"; }

in_toolbox() {
  toolbox run -c "$TOOLBOX_NAME" env PATH="$CLEAN_PATH" HOME="$HOME" bash -c "cd '$ROOT' && $1"
}

compose() { (cd "$ROOT" && PODMAN_COMPOSE_WARNING_LOGS=false podman compose "$@"); }

ensure_compose_socket() {
  # The docker-compose provider talks to Podman through its API socket.
  if command -v systemctl >/dev/null && ! systemctl --user is-active --quiet podman.socket; then
    log "Starting podman.socket (user session only, not enabled at boot)"
    systemctl --user start podman.socket
  fi
}

wait_for_services() {
  log "Waiting for Postgres and Redis to become ready"
  for _ in $(seq 1 30); do
    if compose exec -T postgres sh -c 'pg_isready -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"' 2>/dev/null \
      && compose exec -T redis redis-cli ping 2>/dev/null | grep -q PONG; then
      log "Services ready"
      return 0
    fi
    sleep 2
  done
  die "Services did not become ready within 60s. Check: podman compose logs"
}

cmd_up() {
  ensure_host
  ensure_compose_socket
  compose up -d
  wait_for_services
  if toolbox_exists; then
    podman start "$TOOLBOX_NAME" >/dev/null
    log "Toolbox '$TOOLBOX_NAME' running"
  else
    log "Toolbox '$TOOLBOX_NAME' not found; run: scripts/dev.sh setup"
  fi
}

cmd_down() {
  ensure_host
  ensure_compose_socket
  compose stop
  if toolbox_exists; then
    podman stop "$TOOLBOX_NAME" >/dev/null
    log "Toolbox '$TOOLBOX_NAME' stopped"
  fi
}

cmd_status() {
  ensure_host
  podman ps -a --filter "name=^${TOOLBOX_NAME}" --format '{{.Names}}\t{{.Status}}'
}

cmd_run() {
  ensure_host
  [[ $# -gt 0 ]] || die "Usage: scripts/dev.sh run <cmd...>"
  toolbox_exists || die "Toolbox '$TOOLBOX_NAME' not found; run: scripts/dev.sh setup"
  local quoted
  printf -v quoted '%q ' "$@"
  in_toolbox "if [ -f .env ]; then set -a; . ./.env; set +a; fi; $quoted"
}

cmd_setup() {
  ensure_host
  local assume_yes=false
  [[ "${1:-}" == "-y" ]] && assume_yes=true

  if ! toolbox_exists; then
    if ! podman image exists "$TOOLBOX_IMAGE"; then
      log "Toolbox image $TOOLBOX_IMAGE is not present locally (~2.2 GB on disk once pulled)."
      if ! $assume_yes; then
        read -r -p "Pull it now? [y/N] " reply
        [[ "$reply" =~ ^[Yy]$ ]] || die "Aborted. Pull the image yourself or set TOOLBOX_IMAGE to a local one."
      fi
    fi
    log "Creating toolbox '$TOOLBOX_NAME' from $TOOLBOX_IMAGE"
    toolbox create -y -c "$TOOLBOX_NAME" --image "$TOOLBOX_IMAGE"
  fi

  if ! in_toolbox 'command -v node >/dev/null && [ "$(node -p "process.versions.node.split(\".\")[0]")" -ge 22 ]'; then
    log "Installing Node.js 22 inside the toolbox"
    in_toolbox 'sudo dnf install -y nodejs22 nodejs22-npm'
  fi

  if [[ ! -f "$ROOT/.env" ]]; then
    log "Creating .env from .env.example with a fresh AUTH_SECRET"
    local secret
    secret="$(head -c 32 /dev/urandom | base64)"
    sed "s|^AUTH_SECRET=.*|AUTH_SECRET=${secret}|" "$ROOT/.env.example" >"$ROOT/.env"
  fi

  log "Installing npm dependencies (npm ci)"
  in_toolbox 'npm ci --no-audit --no-fund'

  cmd_up
  log "Applying migrations and seeding sample data"
  cmd_run npm run db:migrate
  cmd_run npm run db:seed
  log "Done. Start the app with: scripts/dev.sh run npm run dev"
}

case "${1:-}" in
  setup) shift; cmd_setup "$@" ;;
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  run) shift; cmd_run "$@" ;;
  -h | --help | help | "") usage ;;
  *) usage; exit 1 ;;
esac
