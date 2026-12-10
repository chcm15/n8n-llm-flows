import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { loadWorkflow, nodeOrder, readExample, root, runWorkflow } from './runner.mjs';

const FLOWS = { triagem: 'triagem-tickets.json', extracao: 'extracao-orcamento.json' };

for (const [kind, file] of Object.entries(FLOWS)) {
  const dir = path.join(root, 'examples', kind);
  for (const entrada of fs.readdirSync(dir).filter((f) => f.endsWith('.entrada.json'))) {
    test(`${kind}: ${entrada} produz a saída de exemplo`, async () => {
      const [saida] = await runWorkflow(file, readExample(kind, entrada));
      assert.deepEqual(saida, readExample(kind, entrada.replace('.entrada.json', '.saida.json')));
    });
  }

  test(`${kind}: conexões ligam nós existentes, em cadeia, do webhook à resposta`, () => {
    const workflow = loadWorkflow(file);
    const names = new Set(workflow.nodes.map((n) => n.name));
    for (const [from, conn] of Object.entries(workflow.connections)) {
      assert.ok(names.has(from), from);
      for (const target of conn.main.flat()) assert.ok(names.has(target.node), target.node);
    }
    const order = nodeOrder(workflow).map((n) => n.type);
    assert.equal(order.length, workflow.nodes.length);
    assert.equal(order[0], 'n8n-nodes-base.webhook');
    assert.equal(order.at(-1), 'n8n-nodes-base.respondToWebhook');
  });

  test(`${kind}: nenhuma credencial ou chave embutida no JSON`, () => {
    const workflow = loadWorkflow(file);
    const text = JSON.stringify(workflow);
    assert.equal(workflow.nodes.some((n) => n.credentials), false);
    assert.doesNotMatch(text, /sk-[A-Za-z0-9]{16,}|Bearer [A-Za-z0-9]{16,}/);
  });

  test(`${kind}: env bloqueado no n8n cai no modo simulado`, async () => {
    const blocked = new Proxy({}, { get() { throw new Error('acesso a env bloqueado'); } });
    const [first] = fs.readdirSync(dir).filter((f) => f.endsWith('.entrada.json'));
    const [saida] = await runWorkflow(file, readExample(kind, first), { env: blocked });
    assert.equal(saida.fonte, 'simulado');
  });
}

const REAL = { LLM_MODE: 'real', LLM_BASE_URL: 'http://llm.example.com/v1', LLM_MODEL: 'modelo-de-teste' };
const ticket = readExample('triagem', '02-cobranca.entrada.json');

function fakeLlm(content, calls = []) {
  return {
    async httpRequest(options) {
      calls.push(options);
      return { choices: [{ message: { content } }] };
    },
  };
}

test('triagem real: resposta válida do LLM é aceita e o pedido segue o formato chat', async () => {
  const calls = [];
  const content = '```json\n{"categoria":"cobranca","prioridade":"alta","sentimento":"negativo","resumo":"Cobrança duplicada","confianca":0.9}\n```';
  const [saida] = await runWorkflow('triagem-tickets.json', ticket, { env: REAL, helpers: fakeLlm(content, calls) });
  assert.equal(saida.fonte, 'llm');
  assert.equal(saida.fila, 'financeiro');
  assert.equal(saida.revisao_humana, false);
  assert.equal(calls[0].url, 'http://llm.example.com/v1/chat/completions');
  assert.equal(calls[0].body.temperature, 0);
  assert.equal(calls[0].body.model, 'modelo-de-teste');
});

test('triagem real: categoria inventada pelo LLM vai para revisão humana', async () => {
  const content = '{"categoria":"vendas","prioridade":"altissima","sentimento":"neutro","resumo":"x","confianca":0.99}';
  const [saida] = await runWorkflow('triagem-tickets.json', ticket, { env: REAL, helpers: fakeLlm(content) });
  assert.equal(saida.revisao_humana, true);
  assert.equal(saida.fila, 'triagem-manual');
  assert.deepEqual(saida.motivos_revisao, ['categoria fora do esquema', 'prioridade fora do esquema']);
});

test('triagem real: LLM fora do ar não derruba o fluxo', async () => {
  const helpers = { async httpRequest() { throw new Error('ECONNREFUSED'); } };
  const [saida] = await runWorkflow('triagem-tickets.json', ticket, { env: REAL, helpers });
  assert.equal(saida.revisao_humana, true);
  assert.equal(saida.fila, 'triagem-manual');
});

test('extração real: quantidade não inteira e e-mail inválido são descartados', async () => {
  const pedido = readExample('extracao', '01-pedido-completo.entrada.json');
  const content = JSON.stringify({
    cliente: { nome: 'Marina Duarte', email: 'sem-arroba', telefone: null },
    itens: [{ descricao: 'cadeiras', quantidade: 12 }, { descricao: 'mesas', quantidade: 2.5 }],
    prazo: '2027-13-40',
    orcamento_maximo: 8500,
  });
  const [saida] = await runWorkflow('extracao-orcamento.json', pedido, { env: REAL, helpers: fakeLlm(content) });
  assert.deepEqual(saida.itens, [{ descricao: 'cadeiras', quantidade: 12 }]);
  assert.equal(saida.cliente.email, null);
  assert.equal(saida.prazo, null);
  assert.equal(saida.revisao_humana, true);
});

test('modo real sem configuração falha com mensagem clara', async () => {
  await assert.rejects(
    runWorkflow('triagem-tickets.json', ticket, { env: { LLM_MODE: 'real' } }),
    /LLM_BASE_URL e LLM_MODEL/,
  );
});
