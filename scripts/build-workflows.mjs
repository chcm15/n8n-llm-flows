// Gera workflows/*.json a partir de src/*.js. Fonte única: o código dos nós Code
// vive em src/, com teste, e é embutido no JSON que o n8n importa.
// Uso: node scripts/build-workflows.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, 'src', file), 'utf8').trim();
const header = (files) => `// Gerado por scripts/build-workflows.mjs a partir de ${files.map((f) => `src/${f}`).join(', ')}. Não edite aqui.`;

function codeNode(name, position, files, body) {
  const jsCode = [header(files), ...files.map(read), body.trim()].join('\n\n');
  return {
    parameters: { jsCode },
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position,
  };
}

const LLM_CALL = (montar, interpretar, simular) => `
const modo = String(lerEnv(() => $env, 'LLM_MODE') ?? 'simulado').toLowerCase();
const saida = [];
for (const item of $input.all()) {
  const { entrada, erros } = item.json;
  if (erros.length > 0) {
    saida.push({ json: { entrada, erros, resultado: null, fonte: 'nenhuma' } });
    continue;
  }
  if (modo !== 'real') {
    saida.push({ json: { entrada, erros, resultado: ${simular}(entrada), fonte: 'simulado' } });
    continue;
  }
  const baseUrl = lerEnv(() => $env, 'LLM_BASE_URL');
  const chave = lerEnv(() => $env, 'LLM_API_KEY');
  const modelo = lerEnv(() => $env, 'LLM_MODEL');
  if (!baseUrl || !modelo) {
    throw new Error('LLM_MODE=real exige LLM_BASE_URL e LLM_MODEL');
  }
  let resultado = null;
  try {
    const resposta = await this.helpers.httpRequest({
      method: 'POST',
      url: baseUrl.replace(/\\/$/, '') + '/chat/completions',
      headers: chave ? { Authorization: 'Bearer ' + chave } : {},
      body: ${montar}(entrada, modelo),
      json: true,
      timeout: 30000,
    });
    resultado = ${interpretar}(resposta?.choices?.[0]?.message?.content);
  } catch (erro) {
    // Falha do LLM não derruba o fluxo: a validação manda para revisão humana.
    resultado = { erro_llm: String(erro.message ?? erro).slice(0, 200) };
  }
  saida.push({ json: { entrada, erros, resultado, fonte: 'llm' } });
}
return saida;
`;

function workflow({ id, name, path: webhookPath, files, prepare, montar, simular, validar }) {
  const nodes = [
    {
      parameters: { httpMethod: 'POST', path: webhookPath, responseMode: 'responseNode', options: {} },
      name: 'Webhook',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [0, 0],
      // Sem webhookId o n8n registra a URL de produção com o ID do fluxo e o
      // nome do nó no caminho; com ele, a URL fica /webhook/<path>.
      webhookId: `${webhookPath}-webhook`,
    },
    codeNode('Preparar entrada', [220, 0], files, `
const saida = [];
for (const item of $input.all()) {
  const corpo = item.json.body ?? item.json;
  const { ${prepare.campo}: entrada, erros } = ${prepare.fn}(corpo);
  saida.push({ json: { entrada, erros } });
}
return saida;
`),
    codeNode('Chamar LLM', [440, 0], files, LLM_CALL(montar, 'extrairJson', simular)),
    codeNode('Validar saída', [660, 0], files, `
return $input.all().map((item) => {
  const { entrada, erros, resultado, fonte } = item.json;
  if (erros.length > 0) {
    return { json: { erros } };
  }
  return { json: ${validar}(entrada, resultado, fonte) };
});
`),
    {
      parameters: { respondWith: 'json', responseBody: '={{ $json }}', options: {} },
      name: 'Responder',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [880, 0],
    },
  ];
  const order = nodes.map((n) => n.name);
  const connections = {};
  for (let i = 0; i < order.length - 1; i++) {
    connections[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] };
  }
  return { id, name, active: false, nodes, connections, settings: { executionOrder: 'v1' }, pinData: {}, tags: [] };
}

const workflows = {
  'triagem-tickets.json': workflow({
    id: 'triagemTickets01',
    name: 'Triagem de tickets com LLM',
    path: 'triagem',
    files: ['comum.js', 'triagem.js'],
    prepare: { fn: 'prepararTicket', campo: 'ticket' },
    montar: 'montarPedidoTriagem',
    simular: 'classificarSimulado',
    validar: 'validarTriagem',
  }),
  'extracao-orcamento.json': workflow({
    id: 'extracaoDados001',
    name: 'Extração estruturada de pedidos de orçamento',
    path: 'extracao',
    files: ['comum.js', 'extracao.js'],
    prepare: { fn: 'prepararTexto', campo: 'pedido' },
    montar: 'montarPedidoExtracao',
    simular: 'extrairSimulado',
    validar: 'validarExtracao',
  }),
};

const check = process.argv.includes('--check');
let stale = 0;
for (const [file, content] of Object.entries(workflows)) {
  const target = path.join(root, 'workflows', file);
  const text = `${JSON.stringify(content, null, 2)}\n`;
  if (check) {
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== text) {
      console.error(`desatualizado: workflows/${file} (rode node scripts/build-workflows.mjs)`);
      stale++;
    }
  } else {
    fs.writeFileSync(target, text);
    console.log(`gerado: workflows/${file}`);
  }
}
process.exit(stale ? 1 : 0);
