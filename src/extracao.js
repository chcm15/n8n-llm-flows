// Extração estruturada: transforma um pedido de orçamento em texto livre em JSON.

const PROMPT_EXTRACAO = [
  'Extraia dados de um pedido de orçamento em português.',
  'Responda só com um objeto JSON com as chaves:',
  'cliente: { nome, email, telefone },',
  'itens: lista de { descricao, quantidade (inteiro) },',
  'prazo (data AAAA-MM-DD ou null),',
  'orcamento_maximo (número em reais ou null).',
  'Use null para o que não estiver no texto. Não invente valores.',
].join('\n');

const NUMEROS_ESCRITOS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };

function prepararTexto(corpo) {
  const pedido = { id: String(corpo?.id ?? '').trim(), texto: limitar(corpo?.texto, 6000) };
  const erros = [];
  if (!pedido.id) erros.push('id obrigatório');
  if (!pedido.texto) erros.push('texto obrigatório');
  return { pedido, erros };
}

function extrairItens(texto) {
  const base = normalizar(texto);
  // "um" ou "uma" logo depois de preposição ("para um evento") é artigo, não quantidade.
  const padrao = /\b(\d{1,4}|(?<!\b(?:para|de|em|por|com|a)\s)(?:um|uma)|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:unidades?\s+de\s+)?([a-z][a-z ]{2,40}?)(?=\s+(?:e|ate|para|com)\s|[,.;]|$)/g;
  const itens = [];
  for (const [, quantidade, descricao] of base.matchAll(padrao)) {
    const numero = NUMEROS_ESCRITOS[quantidade] ?? Number.parseInt(quantidade, 10);
    // Ignora números que são parte de data, valor ou telefone.
    if (/^(dias?|reais|mil|horas?)\b/.test(descricao)) continue;
    itens.push({ descricao: descricao.trim(), quantidade: numero });
  }
  return itens;
}

// LLM simulado: expressões regulares determinísticas, para rodar sem chave.
function extrairSimulado(pedido) {
  const texto = pedido.texto;
  const email = texto.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? null;
  const telefone = texto.match(/\(?\d{2}\)?\s?9?\d{4}-?\d{4}/)?.[0] ?? null;
  const nome = texto.match(/(?:[Ss]ou (?:o |a )?|[Mm]eu nome é |[Mm]e chamo )([A-ZÀ-Ý][a-zà-ÿ]+(?: [A-ZÀ-Ý][a-zà-ÿ]+)*)/)?.[1] ?? null;

  const data = texto.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  const prazo = data ? `${data[3]}-${data[2]}-${data[1]}` : null;

  const valor = texto.match(/R\$\s?([\d.]+(?:,\d{2})?)/);
  const orcamento = valor ? Number(valor[1].replace(/\./g, '').replace(',', '.')) : null;

  // Remove valor, data e telefone antes de procurar itens.
  const semNumerosSoltos = texto
    .replace(/R\$\s?[\d.,]+/g, ' ')
    .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, ' ')
    .replace(/\(?\d{2}\)?\s?9?\d{4}-?\d{4}/g, ' ');

  return {
    cliente: { nome, email, telefone },
    itens: extrairItens(semNumerosSoltos),
    prazo,
    orcamento_maximo: orcamento,
  };
}

function montarPedidoExtracao(pedido, modelo) {
  return montarPedidoChat(modelo, PROMPT_EXTRACAO, pedido.texto);
}

function validarExtracao(pedido, resultado, fonte) {
  const r = resultado ?? {};
  const cliente = r.cliente ?? {};
  const email = typeof cliente.email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cliente.email) ? cliente.email.toLowerCase() : null;
  const itens = Array.isArray(r.itens)
    ? r.itens
        .filter((i) => typeof i?.descricao === 'string' && Number.isInteger(i?.quantidade) && i.quantidade > 0)
        .map((i) => ({ descricao: limitar(i.descricao, 80), quantidade: i.quantidade }))
    : [];
  const prazo = typeof r.prazo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.prazo) && !Number.isNaN(Date.parse(r.prazo)) ? r.prazo : null;
  const orcamento = typeof r.orcamento_maximo === 'number' && r.orcamento_maximo > 0 ? r.orcamento_maximo : null;

  const saida = {
    pedido_id: pedido.id,
    cliente: {
      nome: typeof cliente.nome === 'string' && cliente.nome.trim() ? limitar(cliente.nome, 80) : null,
      email,
      telefone: typeof cliente.telefone === 'string' ? cliente.telefone : null,
    },
    itens,
    prazo,
    orcamento_maximo: orcamento,
  };
  const faltantes = [];
  if (!saida.cliente.nome) faltantes.push('cliente.nome');
  if (!saida.cliente.email) faltantes.push('cliente.email');
  if (itens.length === 0) faltantes.push('itens');
  if (!prazo) faltantes.push('prazo');
  if (orcamento === null) faltantes.push('orcamento_maximo');

  // Sem quem pediu ou sem o que foi pedido, não há como responder o orçamento.
  const essenciais = ['cliente.nome', 'cliente.email', 'itens'];
  return {
    ...saida,
    campos_faltantes: faltantes,
    revisao_humana: faltantes.some((campo) => essenciais.includes(campo)),
    fonte,
  };
}
