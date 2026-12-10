// Funções compartilhadas. Este arquivo é embutido no início de cada nó Code
// pelo scripts/build-workflows.mjs; não use import/export aqui.

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function limitar(texto, maximo) {
  const limpo = String(texto ?? '').replace(/\s+/g, ' ').trim();
  return limpo.length <= maximo ? limpo : `${limpo.slice(0, maximo - 3).trimEnd()}...`;
}

// Lê variável de ambiente do n8n sem quebrar quando o acesso a $env está bloqueado
// (N8N_BLOCK_ENV_ACCESS_IN_NODE). Bloqueado, o fluxo segue no modo simulado.
function lerEnv(obterAmbiente, nome) {
  try {
    return obterAmbiente()?.[nome];
  } catch {
    return undefined;
  }
}

// Extrai o primeiro objeto JSON de uma resposta de LLM (com ou sem cerca de código).
function extrairJson(conteudo) {
  const texto = String(conteudo ?? '');
  const inicio = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (inicio < 0 || fim <= inicio) {
    throw new Error('resposta do LLM sem objeto JSON');
  }
  return JSON.parse(texto.slice(inicio, fim + 1));
}

// Pedido no formato chat completions, aceito por vários provedores e servidores locais.
function montarPedidoChat(modelo, sistema, usuario) {
  return {
    model: modelo,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: sistema },
      { role: 'user', content: usuario },
    ],
  };
}
