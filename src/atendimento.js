// Recebe as mensagens do WhatsApp, agrupa e manda para a IA responder
const db = require('./db');
const envio = require('./envio');
const agente = require('./agente');
const whatsapp = require('./whatsapp');
const config = require('./config');
const { primeiroNome, formatarDataHora } = require('./util');

const timers = new Map();
const emAndamento = new Set();
const repetir = new Set();

function telefoneBonito(waId) {
  const d = String(waId);
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${d}`;
}

function resumoLead(c) {
  const nome = c.nome || c.nome_perfil || 'Sem nome';
  const partes = [c.objetivo, c.bairro, c.orcamento].filter(Boolean).join(' | ');
  return `${nome} ${telefoneBonito(c.wa_id)}${partes ? ` — ${partes}` : ''}`;
}

// Transforma qualquer tipo de mensagem do WhatsApp em texto para a IA entender
function textoDaMensagem(msg) {
  switch (msg.type) {
    case 'text': return msg.text?.body || '';
    case 'button': return msg.button?.text || '';
    case 'interactive':
      return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '[resposta interativa]';
    case 'image': return `[O cliente enviou uma imagem]${msg.image?.caption ? ` Legenda: ${msg.image.caption}` : ''}`;
    case 'video': return `[O cliente enviou um vídeo]${msg.video?.caption ? ` Legenda: ${msg.video.caption}` : ''}`;
    case 'audio': return '[O cliente enviou um áudio, que você não consegue ouvir. Peça com gentileza para escrever, ou ofereça um corretor.]';
    case 'document': return `[O cliente enviou um documento: ${msg.document?.filename || 'arquivo'}]`;
    case 'location': return `[O cliente enviou uma localização: ${msg.location?.name || ''} ${msg.location?.address || ''} (${msg.location?.latitude}, ${msg.location?.longitude})]`;
    case 'contacts': return '[O cliente enviou um contato]';
    case 'sticker': return '[figurinha]';
    default: return null; // reações e outros tipos são ignorados
  }
}

function detectarOrigem(msg, texto) {
  const ref = msg.referral;
  if (ref) {
    const quem = ref.source_type === 'ad' ? 'Anúncio' : 'Post';
    return `${quem}: ${ref.headline || ref.source_id || ref.source_url || ''}`.slice(0, 120);
  }
  if (/vim pelo site/i.test(texto)) return 'Site';
  if (/instagram/i.test(texto)) return 'Instagram';
  return 'WhatsApp direto';
}

async function receberWebhook(corpo) {
  for (const entry of corpo?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const nomes = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));

      for (const msg of v.messages || []) {
        const texto = textoDaMensagem(msg);
        if (texto === null) continue;
        const contato = db.obterOuCriarContato(msg.from, nomes[msg.from], { origem: detectarOrigem(msg, texto) });
        const id = db.salvarMensagem({
          contatoId: contato.id, waMessageId: msg.id, direcao: 'entrada', autor: 'cliente', tipo: msg.type, texto,
        });
        if (!id) continue; // já recebida antes
        const t = db.agora();
        db.atualizarContato(contato.id, {
          ultima_msg_cliente_em: t, ultima_msg_em: t, nao_lidas: contato.nao_lidas + 1,
          followup_passo: 0, pendente_resposta: contato.ia_ativa ? 1 : 0,
        });
        whatsapp.marcarComoLida(msg.id);
        if (contato.ia_ativa) agendar(contato.id);
      }

      for (const st of v.statuses || []) {
        const erro = st.errors?.[0] ? `${st.errors[0].code}: ${st.errors[0].title || st.errors[0].message}` : null;
        db.db.prepare('UPDATE mensagens SET status = ?, erro = COALESCE(?, erro) WHERE wa_message_id = ?')
          .run(st.status === 'failed' ? 'falhou' : st.status, erro, st.id);
      }
    }
  }
}

// Espera alguns segundos para juntar mensagens picadas ("oi" / "tudo bem?" / "queria saber...")
function agendar(contatoId, espera = config.ia.esperaAgruparMs) {
  clearTimeout(timers.get(contatoId));
  timers.set(contatoId, setTimeout(() => {
    timers.delete(contatoId);
    processar(contatoId).catch((e) => console.error('[atendimento]', e));
  }, espera));
}

async function processar(contatoId) {
  if (emAndamento.has(contatoId)) { repetir.add(contatoId); return; }
  emAndamento.add(contatoId);
  try {
    let contato = db.contato(contatoId);
    if (!contato || !contato.ia_ativa) {
      if (contato) db.atualizarContato(contatoId, { pendente_resposta: 0 });
      return;
    }
    let resultado;
    try {
      resultado = await agente.responder(contato);
    } catch (e) {
      console.error(`[IA] erro com ${contato.wa_id}:`, e.message);
      db.evento(contatoId, 'erro_ia', e.message);
      await respostaDeEmergencia(contato, e.message);
      return;
    }
    contato = db.contato(contatoId);
    if (resultado.texto) await envio.enviarTexto(contato, resultado.texto, 'ia');
    db.atualizarContato(contatoId, { pendente_resposta: 0 });

    for (const a of resultado.acoes) {
      if (a.tipo === 'quente') await envio.alertar(contato, `🔥 Lead quente: ${resumoLead(contato)}`);
      if (a.tipo === 'visita') await envio.alertar(contato, `📅 Visita agendada: ${resumoLead(contato)} — ${formatarDataHora(a.quando)}${a.imovel ? ` (${a.imovel})` : ''}. Confirme com o cliente.`);
      if (a.tipo === 'transferencia') await envio.alertar(contato, `🙋 ${primeiroNome(contato) || 'Cliente'} precisa de um corretor: ${resumoLead(contato)}. Motivo: ${a.motivo || '-'}`);
    }
  } finally {
    emAndamento.delete(contatoId);
    if (repetir.delete(contatoId)) agendar(contatoId, 500);
  }
}

// Se a IA falhar, o cliente nunca fica sem resposta
async function respostaDeEmergencia(contato, erro) {
  const fallback = db.ajuste('mensagem_falha');
  const recente = db.db.prepare(`SELECT 1 FROM mensagens WHERE contato_id = ? AND direcao = 'saida' AND texto = ?
    AND criado_em > ? LIMIT 1`).get(contato.id, fallback, new Date(Date.now() - 30 * 60000).toISOString());
  if (!recente) await envio.enviarTexto(contato, fallback, 'sistema');
  db.atualizarContato(contato.id, { precisa_corretor: 1, pendente_resposta: 0 });
  await envio.alertar(contato, `⚠️ A IA não conseguiu responder ${resumoLead(contato)}. Erro: ${erro}`);
}

// Ao religar o servidor, responde quem ficou esperando
function retomarPendentes() {
  const limite = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  const pend = db.db.prepare('SELECT id FROM contatos WHERE pendente_resposta = 1 AND ia_ativa = 1 AND ultima_msg_cliente_em > ?').all(limite);
  pend.forEach((p, i) => agendar(p.id, 2000 + i * 1500));
  if (pend.length) console.log(`[atendimento] retomando ${pend.length} conversa(s) pendente(s)`);
}

// Simulador do painel: conversa com a IA sem passar pelo WhatsApp
async function simular(texto) {
  const contato = db.obterOuCriarContato('simulador', 'Cliente Teste', { origem: 'Simulador', teste: true });
  db.salvarMensagem({ contatoId: contato.id, direcao: 'entrada', autor: 'cliente', texto });
  const t = db.agora();
  db.atualizarContato(contato.id, { ultima_msg_cliente_em: t, ultima_msg_em: t, pendente_resposta: 1 });
  await processar(contato.id);
  return db.contato(contato.id);
}

function reiniciarSimulador() {
  db.db.prepare("DELETE FROM contatos WHERE wa_id = 'simulador'").run();
}

module.exports = { receberWebhook, processar, agendar, retomarPendentes, simular, reiniciarSimulador, telefoneBonito, resumoLead };
