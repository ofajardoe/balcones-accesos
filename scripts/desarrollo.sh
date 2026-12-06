#!/usr/bin/env bash
# Entorno de desarrollo completo en el servidor, sin tocar el Supabase real:
#   Supabase local (Docker) + puente con simulador (Docker) + app (Vite).
# Desde el portátil se usa con un túnel SSH (ver docs/desarrollo-local.md).
#
#   scripts/desarrollo.sh          arranca todo (Ctrl+C detiene puente y app)
#   scripts/desarrollo.sh reset    base local y simulador a cero (migraciones + seed)
#   scripts/desarrollo.sh parar    detiene también Supabase local
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"
export NVM_DIR="$HOME/.nvm"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
supabase() { npx --prefix web supabase --workdir "$RAIZ" "$@"; }

# Puente con simulador (mismos aparatos que supabase/seed.sql). El simulador
# guarda todo en memoria: recrear el contenedor deja los aparatos como al principio.
arrancar_puente() {
  docker rm -f balcones-puente-dev >/dev/null 2>&1 || true
  docker run -d --name balcones-puente-dev --network host \
    -v "$RAIZ/bridge":/app:ro python:3.12-slim \
    sh -c "cp -r /app /tmp/b && cd /tmp/b && pip install -q --root-user-action=ignore --disable-pip-version-check . \
           && python -u -m puente --simulador --desarrollo --config config.ejemplo.json" >/dev/null
  for _ in $(seq 90); do
    docker logs balcones-puente-dev 2>&1 | grep -q "Código de emparejamiento" && break
    sleep 1
  done
  docker logs balcones-puente-dev 2>&1 | grep -E "Puente|Código" | sed 's/^ */  /'
}

case "${1:-}" in
  parar) docker rm -f balcones-puente-dev >/dev/null 2>&1 || true; supabase stop; exit 0 ;;
  reset) supabase db reset; arrancar_puente; exit 0 ;;
esac

# 1. Supabase local
if ! supabase status >/dev/null 2>&1; then
  echo "Arrancando Supabase local (la primera vez descarga imágenes)…"
  supabase start
fi

# 2. Variables de la app para desarrollo (archivo ignorado por git)
eval "$(supabase status -o env | grep -E '^(API_URL|ANON_KEY|PUBLISHABLE_KEY)=')"
CLAVE="${PUBLISHABLE_KEY:-${ANON_KEY:-}}"
cat > web/.env.development.local <<EOF
# Generado por scripts/desarrollo.sh: apunta a la base LOCAL, no al proyecto real.
VITE_SUPABASE_URL=$API_URL
VITE_SUPABASE_ANON_KEY=$CLAVE
EOF

# 3. Puente
arrancar_puente
trap 'docker rm -f balcones-puente-dev >/dev/null 2>&1 || true' EXIT

echo
echo "App:        http://localhost:5173/balcones-accesos/"
echo "Supabase:   http://127.0.0.1:54323 (Studio)"
echo "Cuentas de prueba: ver supabase/seed.sql"
echo "Código del puente: docker logs balcones-puente-dev"
echo

# 4. App
cd web && npx vite
