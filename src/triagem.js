// Triagem de tickets de suporte: categoria, prioridade, fila e resumo.

const CATEGORIAS = ['acesso', 'cobranca', 'defeito', 'duvida', 'solicitacao'];
const PRIORIDADES = ['baixa', 'media', 'alta', 'critica'];
const SENTIMENTOS = ['negativo', 'neutro', 'positivo'];
const FILAS = {
  acesso: 'suporte-acesso',
  cobranca: 'financeiro',
  defeito: 'engenharia',
  duvida: 'suporte-geral',
  solicitacao: 'suporte-geral',
};
const CONFIANCA_MINIMA = 0.6;

const PROMPT_TRIAGEM = [
  'Você faz a triagem de tickets de suporte em português.',
  'Responda só com um objeto JSON com as chaves:',
  `categoria (uma de: ${CATEGORIAS.join(', ')}),`,
  `prioridade (uma de: ${PRIORIDADES.join(', ')}),`,
  `sentimento (uma de: ${SENTIMENTOS.join(', ')}),`,
  'resumo (até 120 caracteres, sem dados pessoais),',
  'confianca (número de 0 a 1).',
  'Se o ticket for ambíguo, use confianca baixa em vez de adivinhar.',
].join('\n');

function prepararTicket(corpo) {
  const ticket = {
    id: String(corpo?.id ?? '').trim(),
    titulo: limitar(corpo?.titulo, 200),
    descricao: limitar(corpo?.descricao, 4000),
    plano: ['basico', 'profissional', 'empresarial'].includes(corpo?.plano) ? corpo.plano : 'basico',
  };
  const erros = [];
  if (!ticket.id) erros.push('id obrigatório');
  if (!ticket.titulo && !ticket.descricao) erros.push('título ou descrição obrigatórios');
  return { ticket, erros };
}

const REGRAS = [
  { categoria: 'acesso', termos: ['senha', 'login', 'acesso', 'bloquead', 'autenticacao', 'nao consigo entrar'] },
  { categoria: 'cobranca', termos: ['cobranca', 'fatura', 'boleto', 'cobrado', 'reembolso', 'pagamento'] },
  { categoria: 'defeito', termos: ['erro', 'falha', 'quebrou', 'nao funciona', 'travando', 'fora do ar', 'lento'] },
  { categoria: 'solicitacao', termos: ['gostaria de', 'solicito', 'preciso de', 'adicionar', 'incluir', 'novo usuario'] },
  { categoria: 'duvida', termos: ['como faco', 'duvida', 'onde fica', 'e possivel', 'como funciona'] },
];

// LLM simulado: regras de palavra-chave, determinísticas, para rodar sem chave.
function classificarSimulado(ticket) {
  const texto = normalizar(`${ticket.titulo} ${ticket.descricao}`);
  const pontos = REGRAS.map((regra) => ({
    categoria: regra.categoria,
    acertos: regra.termos.filter((termo) => texto.includes(termo)).length,
  })).sort((a, b) => b.acertos - a.acertos);

  const [primeira, segunda] = pontos;
  const categoria = primeira.acertos > 0 ? primeira.categoria : 'duvida';
  let confianca = 0.4;
  if (primeira.acertos > 0) {
    confianca = primeira.acertos > segunda.acertos ? Math.min(0.95, 0.65 + 0.1 * primeira.acertos) : 0.5;
  }

  const urgente = ['urgente', 'parado', 'todos os usuarios', 'fora do ar', 'producao'].some((t) => texto.includes(t));
  let prioridade = 'media';
  if (urgente) prioridade = categoria === 'defeito' || categoria === 'acesso' ? 'critica' : 'alta';
  else if (categoria === 'duvida') prioridade = 'baixa';
  if (ticket.plano === 'empresarial' && prioridade === 'media') prioridade = 'alta';

  const negativo = ['absurdo', 'pessimo', 'insatisfeito', 'de novo', 'urgente'].some((t) => texto.includes(t));
  const positivo = ['obrigad', 'parabens', 'otimo'].some((t) => texto.includes(t));

  return {
    categoria,
    prioridade,
    sentimento: negativo ? 'negativo' : positivo ? 'positivo' : 'neutro',
    resumo: limitar(ticket.titulo || ticket.descricao, 120),
    confianca: Math.round(confianca * 100) / 100,
  };
}

function montarPedidoTriagem(ticket, modelo) {
  const usuario = `Título: ${ticket.titulo}\nDescrição: ${ticket.descricao}\nPlano: ${ticket.plano}`;
  return montarPedidoChat(modelo, PROMPT_TRIAGEM, usuario);
}

// Nunca confia na saída do modelo: valores fora do esquema vão para revisão humana.
function validarTriagem(ticket, resultado, fonte) {
  const problemas = [];
  const r = resultado ?? {};
  if (!CATEGORIAS.includes(r.categoria)) problemas.push('categoria fora do esquema');
  if (!PRIORIDADES.includes(r.prioridade)) problemas.push('prioridade fora do esquema');
  if (!SENTIMENTOS.includes(r.sentimento)) problemas.push('sentimento fora do esquema');
  const confianca = Number(r.confianca);
  if (!(confianca >= 0 && confianca <= 1)) problemas.push('confianca inválida');
  else if (confianca < CONFIANCA_MINIMA) problemas.push('confianca abaixo do mínimo');

  const revisao = problemas.length > 0;
  return {
    ticket_id: ticket.id,
    categoria: CATEGORIAS.includes(r.categoria) ? r.categoria : null,
    prioridade: PRIORIDADES.includes(r.prioridade) ? r.prioridade : 'media',
    sentimento: SENTIMENTOS.includes(r.sentimento) ? r.sentimento : 'neutro',
    resumo: limitar(r.resumo, 120),
    fila: revisao ? 'triagem-manual' : FILAS[r.categoria],
    confianca: Number.isFinite(confianca) ? confianca : 0,
    revisao_humana: revisao,
    motivos_revisao: problemas,
    fonte,
  };
}
