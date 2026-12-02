// Envio e recebimento pela WhatsApp Cloud API (oficial da Meta)
const crypto = require('node:crypto');
const config = require('./config');

const wa = config.whatsapp;

function urlMensagens() {
  return `${wa.baseUrl}/${wa.versaoGraph}/${wa.phoneNumberId}/messages`;
}

async function chamarApi(corpo) {
  if (!wa.token || !wa.phoneNumberId) {
    throw new Error('WhatsApp não configurado (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID)');
  }
  const r = await fetch(urlMensagens(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${wa.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...corpo }),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = dados?.error?.message || `HTTP ${r.status}`;
    const err = new Error(msg);
    err.codigo = dados?.error?.code;
    throw err;
  }
  return dados;
}

// Texto livre (só funciona até 24h depois da última mensagem do cliente)
async function enviarTexto(para, texto) {
  const dados = await chamarApi({
    recipient_type: 'individual',
    to: para,
    type: 'text',
    text: { body: String(texto).slice(0, 4096), preview_url: false },
  });
  return dados?.messages?.[0]?.id;
}

// Modelo aprovado pela Meta (funciona a qualquer momento)
async function enviarModelo(para, nomeModelo, parametros = []) {
  const template = { name: nomeModelo, language: { code: wa.idiomaModelos } };
  if (parametros.length) {
    template.components = [{
      type: 'body',
      parameters: parametros.map((t) => ({ type: 'text', text: String(t || '-') })),
    }];
  }
  const dados = await chamarApi({ to: para, type: 'template', template });
  return dados?.messages?.[0]?.id;
}

async function marcarComoLida(messageId) {
  try {
    await chamarApi({ status: 'read', message_id: messageId });
  } catch { /* não é crítico */ }
}

// Confere se o aviso veio mesmo da Meta (assinatura X-Hub-Signature-256)
function assinaturaValida(corpoBruto, cabecalho) {
  if (!wa.appSecret) return true; // sem segredo configurado, não há como conferir
  if (!cabecalho || !cabecalho.startsWith('sha256=')) return false;
  const esperado = crypto.createHmac('sha256', wa.appSecret).update(corpoBruto).digest('hex');
  const recebido = cabecalho.slice(7);
  return esperado.length === recebido.length &&
    crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(recebido));
}

// Janela de 24h: dentro dela pode mandar texto livre
function dentroDaJanela(contato) {
  if (!contato?.ultima_msg_cliente_em) return false;
  return Date.now() - new Date(contato.ultima_msg_cliente_em).getTime() < 24 * 3600 * 1000 - 5 * 60 * 1000;
}

module.exports = { enviarTexto, enviarModelo, marcarComoLida, assinaturaValida, dentroDaJanela };
