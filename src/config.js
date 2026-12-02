// Configurações lidas das variáveis de ambiente (veja .env.example)
const fs = require('node:fs');
const path = require('node:path');

// Carrega um arquivo .env local, se existir (útil para testar no computador)
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const linha of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const env = (k, padrao = '') => (process.env[k] || '').trim() || padrao;

module.exports = {
  porta: Number(env('PORT', '3000')),
  pastaDados: env('DATA_DIR', path.join(__dirname, '..', 'dados')),
  fuso: env('FUSO_HORARIO', 'America/Fortaleza'),

  // Painel
  senhaPainel: env('PAINEL_SENHA'),
  segredoSessao: env('SESSAO_SEGREDO') || env('PAINEL_SENHA') || 'troque-isto',

  // WhatsApp Cloud API (Meta)
  whatsapp: {
    token: env('WHATSAPP_TOKEN'),
    phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
    verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
    appSecret: env('WHATSAPP_APP_SECRET'),
    numeroExibicao: env('WHATSAPP_NUMERO').replace(/\D/g, ''),
    versaoGraph: env('GRAPH_API_VERSION', 'v24.0'),
    baseUrl: env('GRAPH_BASE_URL', 'https://graph.facebook.com'),
    idiomaModelos: env('WHATSAPP_IDIOMA_MODELOS', 'pt_BR'),
  },

  // IA (Claude API)
  ia: {
    apiKey: env('ANTHROPIC_API_KEY'),
    modelo: env('IA_MODELO', 'claude-haiku-5-5'),
    baseUrl: env('ANTHROPIC_BASE_URL', 'https://api.anthropic.com'),
    maxHistorico: Number(env('IA_MAX_HISTORICO', '30')),
    esperaAgruparMs: Number(env('IA_ESPERA_MS', '6000')),
  },

  // Alertas para a dona do negócio
  alerta: {
    numero: env('ALERTA_WHATSAPP').replace(/\D/g, ''),
    modelo: env('ALERTA_MODELO'), // nome do modelo aprovado na Meta (opcional)
  },
};
