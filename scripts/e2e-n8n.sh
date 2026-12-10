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
  local status=000
  for _ in $(seq 30); do
    status=$(curl -s -o resposta.json -w '%{http_code}' -X POST \
      -H 'Content-Type: application/json' --data @"$entrada" "$base/webhook/$path" || true)
    # 404 enquanto o webhook ainda não foi registrado; qualquer outro código encerra.
    [ "$status" != "404" ] && [ "$status" != "000" ] && break
    sleep 1
  done
  if [ "$status" != "200" ]; then
    echo "falhou: $entrada respondeu HTTP $status" >&2
    cat resposta.json >&2
    return 1
  fi
  node -e '
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    const [resposta, saida] = process.argv.slice(1).map((f) => fs.readFileSync(f, "utf8"));
    try {
      assert.deepEqual(JSON.parse(resposta), JSON.parse(saida));
    } catch (erro) {
      console.error("resposta recebida:", resposta);
      throw erro;
    }
  ' resposta.json "$saida"
  echo "ok: $entrada"
}

for f in examples/triagem/*.entrada.json; do check triagem "$f"; done
for f in examples/extracao/*.entrada.json; do check extracao "$f"; done
