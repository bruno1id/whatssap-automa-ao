// O "cérebro": conversa com a Claude API e usa ferramentas para mexer no funil
const config = require('./config');
const db = require('./db');
const { ETAPAS } = require('./padroes');
const { preencher, localParaIso, agoraLocalTexto, formatarDataHora } = require('./util');

// Preço em US$ por milhão de tokens (tabela oficial da Anthropic, dez/2026)
const PRECOS = {
  'claude-haiku-5-5': { entrada: 0.10, saida: 0.50, cacheLeitura: 0.01 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cacheLeitura: 0.10 },
  'claude-opus-5-5': { entrada: 4, saida: 20, cacheLeitura: 0.20 },
};

function custo(modelo, u) {
  const p = PRECOS[modelo] || PRECOS['claude-haiku-5-5'];
  const escrita = p.entrada * 1.25; // gravação de cache de 5 min
  return ((u.input_tokens || 0) * p.entrada +
    (u.output_tokens || 0) * p.saida +
    (u.cache_read_input_tokens || 0) * p.cacheLeitura +
    (u.cache_creation_input_tokens || 0) * escrita) / 1e6;
}

const FERRAMENTAS = [
  {
    name: 'atualizar_lead',
    description: 'Registra no CRM o que você descobriu sobre o cliente. Envie só os campos que souber.',
    input_schema: {
      type: 'object',
      properties: {
        nome: { type: 'string', description: 'Nome do cliente' },
        objetivo: { type: 'string', enum: ['morar', 'investir', 'morar e investir'] },
        bairro: { type: 'string', description: 'Bairro ou região de interesse' },
        tipo_imovel: { type: 'string', description: 'Ex.: studio, apartamento 2 quartos, casa' },
        orcamento: { type: 'string', description: 'Faixa de orçamento, ex.: até R$ 400 mil' },
        pagamento: { type: 'string', description: 'À vista, financiamento, parcelamento direto...' },
        prazo: { type: 'string', description: 'Quando pretende comprar' },
        temperatura: { type: 'string', enum: ['frio', 'morno', 'quente'] },
        notas: { type: 'string', description: 'Observações úteis para o corretor (curtas)' },
      },
    },
  },
  {
    name: 'mover_etapa',
    description: 'Move o lead para outra etapa do funil de vendas.',
    input_schema: {
      type: 'object',
      properties: {
        etapa: { type: 'string', enum: ['qualificando', 'qualificado', 'proposta', 'perdido'] },
        motivo: { type: 'string' },
      },
      required: ['etapa'],
    },
  },
  {
    name: 'agendar_visita',
    description: 'Registra uma visita combinada com o cliente. Um corretor vai confirmar.',
    input_schema: {
      type: 'object',
      properties: {
        data_hora: { type: 'string', description: 'Data e hora local no formato AAAA-MM-DDTHH:MM' },
        imovel: { type: 'string', description: 'Empreendimento ou imóvel da visita' },
        observacao: { type: 'string' },
      },
      required: ['data_hora'],
    },
  },
  {
    name: 'transferir_para_corretor',
    description: 'Passa o atendimento para um corretor humano. Depois disso você para de responder este cliente.',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Por que precisa de um corretor' } },
      required: ['motivo'],
    },
  },
];

function montarHistorico(contatoId) {
  const msgs = db.mensagens(contatoId, config.ia.maxHistorico)
    .filter((m) => m.autor !== 'sistema' && m.texto);
  const historico = [];
  for (const m of msgs) {
    const role = m.direcao === 'entrada' ? 'user' : 'assistant';
    const texto = m.autor === 'corretor' ? `[mensagem do corretor] ${m.texto}` : m.texto;
    const ultimo = historico[historico.length - 1];
    if (ultimo && ultimo.role === role) ultimo.content += `\n${texto}`;
    else historico.push({ role, content: texto });
  }
  while (historico.length && historico[0].role !== 'user') historico.shift();
  return historico;
}

function dadosDoLead(c) {
  const etapa = ETAPAS.find((e) => e.id === c.etapa)?.nome || c.etapa;
  const linhas = [
    ['Nome', c.nome || (c.nome_perfil ? `${c.nome_perfil} (nome do perfil do WhatsApp, confirme)` : '')],
    ['Etapa do funil', etapa], ['Temperatura', c.temperatura], ['Objetivo', c.objetivo],
    ['Bairro/região', c.bairro], ['Tipo de imóvel', c.tipo_imovel], ['Orçamento', c.orcamento],
    ['Pagamento', c.pagamento], ['Prazo', c.prazo], ['Origem', c.origem], ['Notas', c.notas],
    ['Visita marcada', c.visita_em ? `${formatarDataHora(c.visita_em)} ${c.visita_imovel || ''}` : ''],
  ];
  return linhas.map(([k, v]) => `- ${k}: ${v || '(ainda não sabe)'}`).join('\n');
}

async function chamarClaude(corpo) {
  if (!config.ia.apiKey) throw new Error('ANTHROPIC_API_KEY não configurada');
  const r = await fetch(`${config.ia.baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': config.ia.apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(60000),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados?.error?.message || `Claude API HTTP ${r.status}`);
  return dados;
}

// Executa a ferramenta pedida pela IA e devolve o resultado para ela
function executarFerramenta(contato, nome, entrada, acoes) {
  if (nome === 'atualizar_lead') {
    const permitidos = ['nome', 'objetivo', 'bairro', 'tipo_imovel', 'orcamento', 'pagamento', 'prazo', 'temperatura', 'notas'];
    const dados = {};
    for (const k of permitidos) if (entrada[k]) dados[k] = String(entrada[k]).slice(0, 300);
    if (dados.notas && contato.notas && !contato.notas.includes(dados.notas)) {
      dados.notas = `${contato.notas}\n${dados.notas}`.slice(-1500);
    }
    const antes = contato.temperatura;
    if (contato.etapa === 'novo') dados.etapa = 'qualificando';
    Object.assign(contato, db.atualizarContato(contato.id, dados));
    if (dados.temperatura === 'quente' && antes !== 'quente') acoes.push({ tipo: 'quente' });
    return 'Lead atualizado.';
  }
  if (nome === 'mover_etapa') {
    if (!ETAPAS.some((e) => e.id === entrada.etapa)) return 'Etapa inválida.';
    Object.assign(contato, db.atualizarContato(contato.id, { etapa: entrada.etapa }));
    db.evento(contato.id, 'etapa', `IA moveu para ${entrada.etapa}${entrada.motivo ? ` (${entrada.motivo})` : ''}`);
    return `Lead movido para ${entrada.etapa}.`;
  }
  if (nome === 'agendar_visita') {
    const iso = localParaIso(entrada.data_hora);
    if (!iso) return 'Data inválida. Use o formato AAAA-MM-DDTHH:MM.';
    if (new Date(iso) < new Date()) return 'Essa data já passou. Confirme a data com o cliente.';
    Object.assign(contato, db.atualizarContato(contato.id, {
      visita_em: iso, visita_imovel: entrada.imovel || null, etapa: 'visita_agendada',
      lembrete_enviado: 0, temperatura: 'quente',
    }));
    db.evento(contato.id, 'visita', `Visita: ${formatarDataHora(iso)} ${entrada.imovel || ''}`);
    acoes.push({ tipo: 'visita', quando: iso, imovel: entrada.imovel, obs: entrada.observacao });
    return `Visita registrada para ${formatarDataHora(iso)}. Diga ao cliente que um corretor vai confirmar.`;
  }
  if (nome === 'transferir_para_corretor') {
    Object.assign(contato, db.atualizarContato(contato.id, {
      ia_ativa: 0, precisa_corretor: 1, motivo_transferencia: entrada.motivo || null,
    }));
    db.evento(contato.id, 'transferencia', entrada.motivo || '');
    acoes.push({ tipo: 'transferencia', motivo: entrada.motivo });
    return 'Transferido. Avise o cliente, numa frase curta, que um corretor vai continuar o atendimento em instantes.';
  }
  return 'Ferramenta desconhecida.';
}

// Gera a resposta para as mensagens novas do cliente
async function responder(contato) {
  const ajustes = db.todosAjustes();
  const historico = montarHistorico(contato.id);
  if (!historico.length || historico[historico.length - 1].role !== 'user') return { texto: '', acoes: [] };

  const fixo = `${preencher(ajustes.instrucoes, null, ajustes)}\n\n===== BASE DE IMÓVEIS E INFORMAÇÕES =====\n${ajustes.base_conhecimento}`;
  const variavel = `Agora: ${agoraLocalTexto()} (horário de ${config.fuso}).\n\nDADOS ATUAIS DO LEAD NO CRM:\n${dadosDoLead(contato)}\n\nResponda à última mensagem do cliente. Se usar ferramentas, depois escreva a mensagem para o cliente.`;

  const mensagens = [...historico];
  const acoes = [];
  let textoFinal = '';

  for (let volta = 0; volta < 5; volta++) {
    const resp = await chamarClaude({
      model: config.ia.modelo,
      max_tokens: 700,
      system: [
        { type: 'text', text: fixo, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: variavel },
      ],
      tools: FERRAMENTAS,
      messages: mensagens,
    });

    if (resp.usage) {
      db.db.prepare(`INSERT INTO uso_ia (contato_id, modelo, entrada, saida, cache_leitura, cache_escrita, custo_usd)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(contato.id, config.ia.modelo,
        resp.usage.input_tokens || 0, resp.usage.output_tokens || 0,
        resp.usage.cache_read_input_tokens || 0, resp.usage.cache_creation_input_tokens || 0,
        custo(config.ia.modelo, resp.usage));
    }

    const blocos = resp.content || [];
    const texto = blocos.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    const usos = blocos.filter((b) => b.type === 'tool_use');

    if (resp.stop_reason !== 'tool_use' || !usos.length) {
      textoFinal = texto;
      break;
    }
    if (texto) textoFinal = texto; // guarda caso a próxima volta venha vazia
    mensagens.push({ role: 'assistant', content: blocos });
    mensagens.push({
      role: 'user',
      content: usos.map((u) => ({
        type: 'tool_result',
        tool_use_id: u.id,
        content: executarFerramenta(contato, u.name, u.input || {}, acoes),
      })),
    });
  }

  return { texto: textoFinal, acoes };
}

module.exports = { responder, custo, PRECOS };
