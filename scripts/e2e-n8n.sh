#!/usr/bin/env bash
# Sobe o n8n de verdade, importa os fluxos exportados e confere cada exemplo
# chamando o webhook de produção.
set -euo pipefail

base=http://127.0.0.1:5678
docker compose up -d

for _ in $(seq 120); do
  if curl -sf "$base/healthz" >/dev/null; then break; fi
  sleep 1
done
curl -sf "$base/healthz" >/dev/null || { docker compose logs; exit 1; }

check() {
  local path="$1" entrada="$2" saida="${2%.entrada.json}.saida.json"
  local resposta
  for _ in $(seq 30); do
    # O webhook só responde depois que o fluxo termina de ativar.
    if resposta=$(curl -sf -X POST -H 'Content-Type: application/json' --data @"$entrada" "$base/webhook/$path"); then
      break
    fi
    sleep 1
  done
  node -e '
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    assert.deepEqual(JSON.parse(process.argv[1]), JSON.parse(fs.readFileSync(process.argv[2], "utf8")));
  ' "$resposta" "$saida"
  echo "ok: $entrada"
}

for f in examples/triagem/*.entrada.json; do check triagem "$f"; done
for f in examples/extracao/*.entrada.json; do check extracao "$f"; done
