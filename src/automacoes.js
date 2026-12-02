// Tarefas automáticas que rodam a cada minuto: follow-up e lembrete de visita
const db = require('./db');
const envio = require('./envio');
const whatsapp = require('./whatsapp');
const { preencher, primeiroNome, formatarHora } = require('./util');

async function rodarFollowups() {
  if (!db.ajuste('followup_ativo')) return;
  const passos = (db.ajuste('followups') || []).filter((p) => Number(p.horas) > 0);
  if (!passos.length) return;
  const ajustes = db.todosAjustes();

  const candidatos = db.db.prepare(`SELECT * FROM contatos
    WHERE ia_ativa = 1 AND teste = 0 AND pendente_resposta = 0
      AND etapa IN ('novo', 'qualificando', 'qualificado')
      AND ultima_msg_enviada_em IS NOT NULL
      AND (ultima_msg_cliente_em IS NULL OR ultima_msg_enviada_em > ultima_msg_cliente_em)
      AND followup_passo < ?`).all(passos.length);

  for (const c of candidatos) {
    const passo = passos[c.followup_passo];
    const horasParado = (Date.now() - new Date(c.ultima_msg_enviada_em).getTime()) / 3600000;
    if (horasParado < Number(passo.horas)) continue;

    let enviado = false;
    if (passo.texto && whatsapp.dentroDaJanela(c)) {
      enviado = await envio.enviarTexto(c, preencher(passo.texto, c, ajustes), 'followup');
    } else if (passo.modelo) {
      enviado = await envio.enviarModelo(c, passo.modelo, [primeiroNome(c) || 'tudo bem'], `para ${primeiroNome(c) || c.wa_id}`, 'followup');
    }
    db.atualizarContato(c.id, { followup_passo: c.followup_passo + 1 });
    db.evento(c.id, 'followup', enviado
      ? `Follow-up ${c.followup_passo + 1} enviado`
      : `Follow-up ${c.followup_passo + 1} pulado (fora da janela de 24h e sem modelo aprovado)`);
  }
}

async function rodarLembretes() {
  if (!db.ajuste('lembrete_ativo')) return;
  const horasAntes = Number(db.ajuste('lembrete_horas_antes') || 3);
  const agora = new Date();
  const limite = new Date(agora.getTime() + horasAntes * 3600000).toISOString();
  const ajustes = db.todosAjustes();

  const visitas = db.db.prepare(`SELECT * FROM contatos WHERE visita_em IS NOT NULL AND lembrete_enviado = 0
    AND visita_em > ? AND visita_em <= ?`).all(agora.toISOString(), limite);

  for (const c of visitas) {
    let enviado = false;
    if (whatsapp.dentroDaJanela(c)) {
      enviado = await envio.enviarTexto(c, preencher(ajustes.lembrete_texto, c, ajustes), 'followup');
    } else if (ajustes.lembrete_modelo) {
      enviado = await envio.enviarModelo(c, ajustes.lembrete_modelo,
        [primeiroNome(c) || 'tudo bem', formatarHora(c.visita_em)], 'lembrete de visita', 'followup');
    }
    db.atualizarContato(c.id, { lembrete_enviado: 1 });
    db.evento(c.id, 'lembrete', enviado ? 'Lembrete de visita enviado' : 'Lembrete não enviado (fora da janela de 24h e sem modelo)');
  }
}

function iniciar() {
  let rodando = false;
  const ciclo = async () => {
    if (rodando) return;
    rodando = true;
    try {
      await rodarFollowups();
      await rodarLembretes();
    } catch (e) {
      console.error('[automações]', e);
    } finally {
      rodando = false;
    }
  };
  setInterval(ciclo, 60 * 1000);
  setTimeout(ciclo, 10 * 1000);
}

module.exports = { iniciar, rodarFollowups, rodarLembretes };
