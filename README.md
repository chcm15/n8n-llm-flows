# n8n-llm-flows

Dois fluxos n8n exportáveis com LLM: triagem de tickets de suporte e extração estruturada de pedidos de orçamento. Rodam com LLM simulado por padrão e trazem entrada e saída de exemplo testadas no CI, inclusive num n8n de verdade.

Projeto de estudo pessoal, com dados sintéticos.

## Problema

Fluxos de automação com LLM costumam viver só dentro da ferramenta: o código dos nós não tem teste, a saída do modelo é usada sem conferência e ninguém consegue rodar o exemplo sem uma chave paga. Aqui o código dos nós fica em arquivos com teste, o JSON importável é gerado a partir deles, toda saída do modelo passa por validação de esquema, e o modo padrão é um LLM simulado e determinístico.

## Arquitetura

```mermaid
flowchart LR
    wh["Webhook (POST /webhook/triagem ou /webhook/extracao)"]
    prep["Code: Preparar entrada"]
    llm["Code: Chamar LLM"]
    sim["LLM simulado (regras determinísticas)"]
    real["API chat completions (opcional)"]
    val["Code: Validar saída"]
    resp["Responder ao webhook"]

    wh --> prep --> llm
    llm -->|"LLM_MODE vazio ou simulado"| sim
    llm -->|"LLM_MODE=real"| real
    sim --> val
    real --> val
    val -->|"JSON validado ou revisão humana"| resp
```

- [src/](src) tem a lógica: [comum.js](src/comum.js), [triagem.js](src/triagem.js) e [extracao.js](src/extracao.js).
- [scripts/build-workflows.mjs](scripts/build-workflows.mjs) gera [workflows/](workflows) embutindo o código de `src/` nos nós Code. O CI falha se o JSON estiver diferente do gerado.
- [examples/](examples) tem cada entrada com a saída esperada.

| Fluxo | Entrada | Saída |
| --- | --- | --- |
| Triagem de tickets | `id`, `titulo`, `descricao`, `plano` | categoria, prioridade, sentimento, resumo, fila, confiança, revisão humana e motivos |
| Extração de orçamento | `id`, `texto` livre | cliente (nome, e-mail, telefone), itens com quantidade, prazo ISO, orçamento máximo, campos faltantes, revisão humana |

## Como rodar

Requisitos: Node 22. Docker para o n8n.

```bash
npm test                 # fluxos executados fora do n8n, com LLM simulado e LLM falso
docker compose up -d     # n8n em http://localhost:5678 com os fluxos importados e ativos

curl -s -X POST http://localhost:5678/webhook/triagem \
  -H 'Content-Type: application/json' \
  --data @examples/triagem/01-acesso-critico.entrada.json

bash scripts/e2e-n8n.sh  # confere todos os exemplos no n8n, igual ao CI
```

LLM real é opcional. Preencha um `.env` (veja [.env.example](.env.example)) com `LLM_MODE=real`, `LLM_BASE_URL` de uma API compatível com chat completions (um servidor local também serve), `LLM_MODEL` e, se a API exigir, `LLM_API_KEY`. Depois, `docker compose up -d` de novo.

Para importar em outro n8n: Workflows, Import from File, e escolha um arquivo de [workflows/](workflows).

Ao mudar algo em `src/`: `npm run build`, `npm run examples` para regravar as saídas e revise o diff.

## Decisões

- **Código dos nós fora do JSON.** Código dentro de um JSON exportado não tem lint, diff legível nem teste. O gerador mantém uma fonte só, e o CI garante que o JSON corresponde a ela.
- **Os testes executam o JSON exportado, não só `src/`.** [tests/runner.mjs](tests/runner.mjs) roda os `jsCode` dos nós na ordem das conexões, simulando `$input`, `$env` e `this.helpers`. E o job `n8n` do CI sobe a imagem oficial, importa os arquivos e chama os webhooks.
- **LLM simulado por padrão.** Regras de palavra-chave e expressões regulares, determinísticas: qualquer pessoa roda o exemplo sem chave e os testes não variam.
- **Nunca confiar na saída do modelo.** Categoria, prioridade e sentimento fora da lista, confiança abaixo de 0,6, quantidade não inteira, e-mail ou data inválidos: o valor é descartado e o caso vai para a fila `triagem-manual` com o motivo. Falha de rede do LLM também vira revisão humana, não erro 500.
- **Ambíguo vai para pessoa.** O prompt pede confiança baixa em vez de palpite, e o simulado faz o mesmo em empate.
- **Temperatura 0 e `response_format` JSON.** O formato chat completions é aceito por vários provedores e por servidores locais, então trocar de modelo é trocar variável de ambiente.
- **Chave só por variável de ambiente.** Nenhum nó tem credencial e o teste confere isso. Se o n8n bloquear `$env` (`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`), o fluxo cai no modo simulado em vez de quebrar.

## Testes e validações

- `npm run check`: os JSON em `workflows/` são iguais ao que o gerador produz.
- `npm test`: 19 testes. Cada exemplo de entrada produz a saída esperada; conexões formam uma cadeia do webhook à resposta; nada de credencial no JSON; `$env` bloqueado cai no simulado; com LLM falso, resposta válida aceita, valores inventados e LLM fora do ar mandados para revisão, e modo real sem configuração com erro claro.
- Job `n8n`: n8n 1.64.0 em container, fluxos importados e ativados pela CLI, os 8 exemplos chamados pelos webhooks de produção e comparados com as saídas.
- Varredura de GUIDs e IPs e `gitleaks` em todo o histórico.

## Limitações e próximos passos

- Regras do simulado são simples de propósito: servem para teste e demonstração, não como classificador.
- Erro de entrada responde 200 com a lista `erros`. Próximo passo: código 422 no nó de resposta.
- Em produção, a chamada ao LLM iria num nó HTTP Request com credencial do n8n, e não com chave lida do ambiente.
- Sem avaliação com LLM real: falta um conjunto rotulado e uma métrica de acerto por categoria para comparar modelos e prompts.

## Licença

[MIT](LICENSE)
