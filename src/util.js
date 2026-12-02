const config = require('./config');

function primeiroNome(c) {
  const n = (c?.nome || c?.nome_perfil || '').trim().split(/\s+/)[0] || '';
  return n ? n[0].toUpperCase() + n.slice(1) : '';
}

function formatar(iso, opcoes) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: config.fuso, ...opcoes }).format(d);
}
const formatarHora = (iso) => formatar(iso, { hour: '2-digit', minute: '2-digit' });
const formatarData = (iso) => formatar(iso, { day: '2-digit', month: '2-digit' });
const formatarDataHora = (iso) => formatar(iso, { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Substitui {nome}, {Nome}, {, nome}, {hora}, {data}, {nome_agente}, {nome_empresa}
function preencher(texto, contato, ajustes = {}) {
  const nome = primeiroNome(contato);
  return String(texto || '')
    .replace(/\{,\s*nome\}/gi, nome ? `, ${nome}` : '')
    .replace(/\{Nome\}/g, nome || 'Oi')
    .replace(/\{nome\}/g, nome)
    .replace(/\{hora\}/gi, formatarHora(contato?.visita_em))
    .replace(/\{data\}/gi, formatarData(contato?.visita_em))
    .replace(/\{nome_agente\}/gi, ajustes.nome_agente || '')
    .replace(/\{nome_empresa\}/gi, ajustes.nome_empresa || '');
}

// Converte "2026-12-05T15:00" (hora local) para ISO em UTC
function localParaIso(texto) {
  if (!texto) return null;
  const s = String(texto).trim();
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) {
    const d = new Date(s);
    return isNaN(d) ? null : d.toISOString();
  }
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const [, a, me, di, h, mi] = m.map(Number);
  // descobre o deslocamento do fuso naquele momento
  const chute = Date.UTC(a, me - 1, di, h, mi);
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: config.fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(chute)).reduce((o, p) => ((o[p.type] = p.value), o), {});
  const comoLocal = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute);
  return new Date(chute - (comoLocal - chute)).toISOString();
}

function agoraLocalTexto() {
  return formatar(new Date().toISOString(), {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

module.exports = { primeiroNome, preencher, formatarHora, formatarData, formatarDataHora, localParaIso, agoraLocalTexto };
