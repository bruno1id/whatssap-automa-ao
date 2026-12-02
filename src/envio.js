// Envia mensagens para um contato e registra tudo no banco
const db = require('./db');
const whatsapp = require('./whatsapp');
const config = require('./config');

function registrarEnvio(contato) {
  const t = db.agora();
  db.atualizarContato(contato.id, { ultima_msg_enviada_em: t, ultima_msg_em: t });
}

async function enviarTexto(contato, texto, autor) {
  if (contato.teste) {
    db.salvarMensagem({ contatoId: contato.id, direcao: 'saida', autor, texto, status: 'simulado' });
    registrarEnvio(contato);
    return true;
  }
  try {
    const id = await whatsapp.enviarTexto(contato.wa_id, texto);
    db.salvarMensagem({ contatoId: contato.id, waMessageId: id, direcao: 'saida', autor, texto, status: 'enviada' });
    registrarEnvio(contato);
    return true;
  } catch (e) {
    db.salvarMensagem({ contatoId: contato.id, direcao: 'saida', autor, texto, status: 'falhou', erro: e.message });
    console.error(`[envio] falha para ${contato.wa_id}:`, e.message);
    return false;
  }
}

async function enviarModelo(contato, nomeModelo, parametros, textoExibicao, autor) {
  const texto = `[Modelo: ${nomeModelo}] ${textoExibicao || ''}`.trim();
  if (contato.teste) {
    db.salvarMensagem({ contatoId: contato.id, direcao: 'saida', autor, tipo: 'template', texto, status: 'simulado' });
    registrarEnvio(contato);
    return true;
  }
  try {
    const id = await whatsapp.enviarModelo(contato.wa_id, nomeModelo, parametros);
    db.salvarMensagem({ contatoId: contato.id, waMessageId: id, direcao: 'saida', autor, tipo: 'template', texto, status: 'enviada' });
    registrarEnvio(contato);
    return true;
  } catch (e) {
    db.salvarMensagem({ contatoId: contato.id, direcao: 'saida', autor, tipo: 'template', texto, status: 'falhou', erro: e.message });
    console.error(`[envio] falha no modelo ${nomeModelo} para ${contato.wa_id}:`, e.message);
    return false;
  }
}

// Aviso para a dona do negócio (aparece no painel e, se configurado, no WhatsApp dela)
async function alertar(contato, texto) {
  db.evento(contato?.id ?? null, 'alerta', texto);
  if (contato?.teste || !config.alerta.numero) return;
  try {
    if (config.alerta.modelo) {
      await whatsapp.enviarModelo(config.alerta.numero, config.alerta.modelo, [texto.slice(0, 900)]);
    } else {
      await whatsapp.enviarTexto(config.alerta.numero, `🔔 ${texto}`);
    }
  } catch (e) {
    console.error('[alerta] não foi possível avisar no WhatsApp:', e.message);
  }
}

module.exports = { enviarTexto, enviarModelo, alertar };
