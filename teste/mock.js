// Servidor falso que imita a Meta (WhatsApp) e a Claude API, para testar sem gastar nada
const http = require('node:http');
const registro = { whatsapp: [], claude: [] };
let n = 0;

function respostaClaude(corpo) {
  const ultima = corpo.messages[corpo.messages.length - 1];
  // se a última mensagem é resultado de ferramenta, devolve o texto final
  if (Array.isArray(ultima.content) && ultima.content[0]?.type === 'tool_result') {
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Perfeito! Já anotei aqui 😊' }] };
  }
  const t = String(ultima.content).toLowerCase();
  if (t.includes('erro')) return null;
  const uso = (nome, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_' + (++n), name: nome, input }] });
  if (t.includes('investir')) return uso('atualizar_lead', { nome: 'Carla Souza', objetivo: 'investir', tipo_imovel: 'studio', orcamento: 'até R$ 400 mil', temperatura: 'quente' });
  if (t.includes('visita')) return uso('agendar_visita', { data_hora: '2030-01-10T15:00', imovel: 'Mares Blanc' });
  if (t.includes('corretor')) return uso('transferir_para_corretor', { motivo: 'Cliente pediu para falar com uma pessoa' });
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Olá! Sou a Vic, da Vision. Como posso ajudar?' }] };
}

const servidor = http.createServer((req, res) => {
  let b = '';
  req.on('data', (p) => (b += p));
  req.on('end', () => {
    const corpo = b ? JSON.parse(b) : {};
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/v1/messages')) {
      registro.claude.push({ headers: req.headers, corpo });
      const r = respostaClaude(corpo);
      if (!r) { res.writeHead(500); return res.end(JSON.stringify({ error: { message: 'falha simulada' } })); }
      return res.end(JSON.stringify({ ...r, usage: { input_tokens: 1200, output_tokens: 60, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0 } }));
    }
    if (req.url.includes('/messages')) {
      registro.whatsapp.push({ url: req.url, auth: req.headers.authorization, corpo });
      if (corpo.to === '5500000000000') { res.writeHead(400); return res.end(JSON.stringify({ error: { message: 'número inválido', code: 131026 } })); }
      return res.end(JSON.stringify({ messages: [{ id: 'wamid.SAIDA' + (++n) }] }));
    }
    if (req.url === '/_registro') return res.end(JSON.stringify(registro));
    res.writeHead(404); res.end('{}');
  });
});
module.exports = { servidor, registro };
