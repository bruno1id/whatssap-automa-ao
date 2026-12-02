// Servidor principal: webhook do WhatsApp + painel + API do painel
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');
const db = require('./db');
const { ETAPAS } = require('./padroes');
const whatsapp = require('./whatsapp');
const envio = require('./envio');
const atendimento = require('./atendimento');
const automacoes = require('./automacoes');
const { localParaIso } = require('./util');

const PUBLICO = path.join(__dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

// ---------- utilitários HTTP ----------
function json(res, status, dados) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(dados));
}
function lerCorpo(req, limite = 2 * 1024 * 1024) {
  return new Promise((ok, falha) => {
    const partes = [];
    let tamanho = 0;
    req.on('data', (p) => {
      tamanho += p.length;
      if (tamanho > limite) { falha(new Error('Corpo muito grande')); req.destroy(); return; }
      partes.push(p);
    });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', falha);
  });
}
async function lerJson(req) {
  const b = await lerCorpo(req);
  if (!b.length) return {};
  try { return JSON.parse(b.toString('utf8')); } catch { return {}; }
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
const tokenSessao = () => crypto.createHmac('sha256', config.segredoSessao).update(`painel:${config.senhaPainel}`).digest('hex');
function autenticado(req) {
  const t = cookies(req).sessao || '';
  const esperado = tokenSessao();
  return t.length === esperado.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(esperado));
}
const tentativas = new Map();

function servirArquivo(res, arquivo) {
  const caminho = path.join(PUBLICO, arquivo);
  if (!caminho.startsWith(PUBLICO) || !fs.existsSync(caminho) || fs.statSync(caminho).isDirectory()) {
    res.writeHead(404); res.end('Não encontrado'); return;
  }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(caminho)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(caminho).pipe(res);
}

// ---------- consultas do painel ----------
const CAMPOS_EDITAVEIS = ['nome', 'etapa', 'temperatura', 'objetivo', 'orcamento', 'pagamento', 'bairro', 'tipo_imovel', 'prazo', 'notas', 'ia_ativa', 'precisa_corretor', 'visita_em', 'visita_imovel'];

function listarConversas(filtro, busca) {
  let where = 'c.teste = 0';
  if (filtro === 'ia') where += ' AND c.ia_ativa = 1';
  if (filtro === 'corretor') where += ' AND (c.precisa_corretor = 1 OR c.ia_ativa = 0)';
  if (filtro === 'quentes') where += " AND c.temperatura = 'quente'";
  if (filtro === 'nao_lidas') where += ' AND c.nao_lidas > 0';
  const params = [];
  if (busca) {
    where += ' AND (c.nome LIKE ? OR c.nome_perfil LIKE ? OR c.wa_id LIKE ?)';
    params.push(`%${busca}%`, `%${busca}%`, `%${busca}%`);
  }
  return db.db.prepare(`SELECT c.*, (SELECT texto FROM mensagens m WHERE m.contato_id = c.id ORDER BY id DESC LIMIT 1) AS ultima_texto,
    (SELECT autor FROM mensagens m WHERE m.contato_id = c.id ORDER BY id DESC LIMIT 1) AS ultima_autor
    FROM contatos c WHERE ${where} ORDER BY COALESCE(c.ultima_msg_em, c.criado_em) DESC LIMIT 300`).all(...params);
}

function relatorios(dias) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const inicioMes = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const q = (sql, ...p) => db.db.prepare(sql).all(...p);
  const um = (sql, ...p) => db.db.prepare(sql).get(...p);

  const porEtapa = Object.fromEntries(ETAPAS.map((e) => [e.id, 0]));
  for (const r of q('SELECT etapa, COUNT(*) n FROM contatos WHERE teste = 0 GROUP BY etapa')) porEtapa[r.etapa] = r.n;

  const primeiraResposta = um(`SELECT AVG(seg) media, COUNT(*) n FROM (
      SELECT (julianday((SELECT MIN(s.criado_em) FROM mensagens s WHERE s.contato_id = c.id AND s.direcao = 'saida' AND s.criado_em >= e.primeira))
            - julianday(e.primeira)) * 86400 AS seg
      FROM contatos c JOIN (SELECT contato_id, MIN(criado_em) primeira FROM mensagens WHERE direcao = 'entrada' GROUP BY contato_id) e ON e.contato_id = c.id
      WHERE c.teste = 0 AND c.criado_em >= ?) WHERE seg IS NOT NULL`, desde);

  return {
    dias,
    novos: um('SELECT COUNT(*) n FROM contatos WHERE teste = 0 AND criado_em >= ?', desde).n,
    total: um('SELECT COUNT(*) n FROM contatos WHERE teste = 0').n,
    quentes: um("SELECT COUNT(*) n FROM contatos WHERE teste = 0 AND temperatura = 'quente' AND etapa NOT IN ('fechado','perdido')").n,
    visitas: um("SELECT COUNT(*) n FROM eventos e JOIN contatos c ON c.id = e.contato_id WHERE c.teste = 0 AND e.tipo = 'visita' AND e.criado_em >= ?", desde).n,
    transferencias: um("SELECT COUNT(*) n FROM eventos e JOIN contatos c ON c.id = e.contato_id WHERE c.teste = 0 AND e.tipo = 'transferencia' AND e.criado_em >= ?", desde).n,
    followups: um("SELECT COUNT(*) n FROM mensagens m JOIN contatos c ON c.id = m.contato_id WHERE c.teste = 0 AND m.autor = 'followup' AND m.criado_em >= ?", desde).n,
    respostaMediaSeg: primeiraResposta?.media ? Math.round(primeiraResposta.media) : null,
    porEtapa,
    porOrigem: q('SELECT COALESCE(origem, \'Sem origem\') origem, COUNT(*) n FROM contatos WHERE teste = 0 AND criado_em >= ? GROUP BY 1 ORDER BY n DESC LIMIT 8', desde),
    porDia: q(`SELECT substr(datetime(criado_em, '-3 hours'), 1, 10) dia, COUNT(*) n FROM contatos WHERE teste = 0 AND criado_em >= ? GROUP BY dia ORDER BY dia`, desde),
    mensagensPorAutor: q("SELECT m.autor, COUNT(*) n FROM mensagens m JOIN contatos c ON c.id = m.contato_id WHERE c.teste = 0 AND m.direcao = 'saida' AND m.criado_em >= ? GROUP BY m.autor", desde),
    custoPeriodoUsd: um('SELECT COALESCE(SUM(custo_usd), 0) v FROM uso_ia WHERE criado_em >= ?', desde).v,
    custoMesUsd: um('SELECT COALESCE(SUM(custo_usd), 0) v FROM uso_ia WHERE criado_em >= ?', inicioMes).v,
    chamadasIaMes: um('SELECT COUNT(*) n FROM uso_ia WHERE criado_em >= ?', inicioMes).n,
  };
}

// ---------- rotas ----------
async function rotas(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;

  // Webhook do WhatsApp
  if (p === '/webhook' && m === 'GET') {
    const q = url.searchParams;
    if (q.get('hub.mode') === 'subscribe' && config.whatsapp.verifyToken && q.get('hub.verify_token') === config.whatsapp.verifyToken) {
      res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(q.get('hub.challenge')); return;
    }
    res.writeHead(403); res.end('Token de verificação inválido'); return;
  }
  if (p === '/webhook' && m === 'POST') {
    const bruto = await lerCorpo(req);
    if (!whatsapp.assinaturaValida(bruto, req.headers['x-hub-signature-256'])) {
      res.writeHead(401); res.end('Assinatura inválida'); return;
    }
    res.writeHead(200); res.end('OK'); // responde rápido para a Meta não reenviar
    let corpo;
    try { corpo = JSON.parse(bruto.toString('utf8')); } catch { return; }
    atendimento.receberWebhook(corpo).catch((e) => console.error('[webhook]', e));
    return;
  }

  if (p === '/saude') {
    return json(res, 200, { ok: true, whatsapp: Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId), ia: Boolean(config.ia.apiKey), modelo: config.ia.modelo });
  }

  // Widget para o site
  if (p === '/widget.js') {
    const aj = db.todosAjustes();
    const numero = config.whatsapp.numeroExibicao;
    const codigo = fs.readFileSync(path.join(PUBLICO, 'widget-modelo.js'), 'utf8')
      .replace('__NUMERO__', JSON.stringify(numero))
      .replace('__MENSAGEM__', JSON.stringify(aj.widget_mensagem || ''))
      .replace('__TITULO__', JSON.stringify(aj.widget_titulo || ''));
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' });
    res.end(codigo); return;
  }

  // Login do painel
  if (p === '/api/entrar' && m === 'POST') {
    const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress;
    const t = tentativas.get(ip) || { n: 0, ate: 0 };
    if (t.ate > Date.now()) return json(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    const { senha } = await lerJson(req);
    if (!config.senhaPainel) return json(res, 500, { erro: 'Defina a variável PAINEL_SENHA no servidor.' });
    const ok = typeof senha === 'string' && senha.length === config.senhaPainel.length &&
      crypto.timingSafeEqual(Buffer.from(senha), Buffer.from(config.senhaPainel));
    if (!ok) {
      t.n += 1; if (t.n >= 5) { t.ate = Date.now() + 10 * 60000; t.n = 0; }
      tentativas.set(ip, t);
      return json(res, 401, { erro: 'Senha incorreta.' });
    }
    tentativas.delete(ip);
    const seguro = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `sessao=${tokenSessao()}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${seguro}`);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/sair' && m === 'POST') {
    res.setHeader('Set-Cookie', 'sessao=; HttpOnly; Path=/; Max-Age=0');
    return json(res, 200, { ok: true });
  }

  if (p.startsWith('/api/')) {
    if (!autenticado(req)) return json(res, 401, { erro: 'Faça login.' });
    return api(req, res, p, m, url);
  }

  // Arquivos do painel
  if (m === 'GET') return servirArquivo(res, p === '/' ? 'index.html' : p.slice(1));
  res.writeHead(404); res.end();
}

async function api(req, res, p, m, url) {
  if (p === '/api/estado') {
    return json(res, 200, {
      etapas: ETAPAS,
      whatsapp: Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId),
      ia: Boolean(config.ia.apiKey),
      modelo: config.ia.modelo,
      alertaWhatsapp: Boolean(config.alerta.numero),
      naoLidas: db.db.prepare('SELECT COALESCE(SUM(nao_lidas),0) n FROM contatos WHERE teste = 0').get().n,
      precisamCorretor: db.db.prepare('SELECT COUNT(*) n FROM contatos WHERE teste = 0 AND precisa_corretor = 1').get().n,
    });
  }

  if (p === '/api/conversas' && m === 'GET') {
    return json(res, 200, listarConversas(url.searchParams.get('filtro'), url.searchParams.get('busca')));
  }

  if (p === '/api/alertas') {
    return json(res, 200, db.db.prepare(`SELECT e.*, c.nome, c.nome_perfil FROM eventos e LEFT JOIN contatos c ON c.id = e.contato_id
      WHERE e.tipo IN ('alerta') AND (c.teste IS NULL OR c.teste = 0) ORDER BY e.id DESC LIMIT 30`).all());
  }

  let r = p.match(/^\/api\/contatos\/(\d+)(\/[a-z]+)?$/);
  if (r) {
    const id = Number(r[1]);
    const acao = r[2];
    const c = db.contato(id);
    if (!c) return json(res, 404, { erro: 'Contato não encontrado' });

    if (!acao && m === 'GET') {
      if (c.nao_lidas) db.atualizarContato(id, { nao_lidas: 0 });
      return json(res, 200, {
        contato: { ...db.contato(id), janela_aberta: whatsapp.dentroDaJanela(c) },
        mensagens: db.mensagens(id, 300),
        eventos: db.db.prepare('SELECT * FROM eventos WHERE contato_id = ? ORDER BY id DESC LIMIT 30').all(id),
      });
    }
    if (!acao && m === 'PATCH') {
      const corpo = await lerJson(req);
      const dados = {};
      for (const k of CAMPOS_EDITAVEIS) if (k in corpo) dados[k] = corpo[k] === '' ? null : corpo[k];
      if ('visita_em' in dados && dados.visita_em) {
        dados.visita_em = localParaIso(dados.visita_em);
        dados.lembrete_enviado = 0;
      }
      if ('ia_ativa' in dados) {
        dados.ia_ativa = dados.ia_ativa ? 1 : 0;
        if (dados.ia_ativa) { dados.precisa_corretor = 0; dados.followup_passo = 0; }
        db.evento(id, 'ia', dados.ia_ativa ? 'IA reativada no painel' : 'Corretor assumiu a conversa');
      }
      if ('precisa_corretor' in dados) dados.precisa_corretor = dados.precisa_corretor ? 1 : 0;
      if (dados.etapa && dados.etapa !== c.etapa) db.evento(id, 'etapa', `Movido para ${dados.etapa} no painel`);
      return json(res, 200, db.atualizarContato(id, dados));
    }
    if (!acao && m === 'DELETE') {
      db.db.prepare('DELETE FROM contatos WHERE id = ?').run(id);
      return json(res, 200, { ok: true });
    }
    if (acao === '/mensagem' && m === 'POST') {
      const { texto } = await lerJson(req);
      if (!texto?.trim()) return json(res, 400, { erro: 'Mensagem vazia' });
      if (!c.teste && !whatsapp.dentroDaJanela(c)) {
        return json(res, 409, { erro: 'Já se passaram 24h desde a última mensagem do cliente. Pelas regras do WhatsApp, só dá para enviar um modelo aprovado pela Meta.' });
      }
      if (c.ia_ativa) {
        db.atualizarContato(id, { ia_ativa: 0, pendente_resposta: 0 });
        db.evento(id, 'ia', 'Corretor assumiu a conversa');
      }
      const ok = await envio.enviarTexto(db.contato(id), texto.trim(), 'corretor');
      db.atualizarContato(id, { precisa_corretor: 0 });
      return json(res, ok ? 200 : 502, ok ? { ok: true } : { erro: 'O WhatsApp recusou o envio. Veja o erro na conversa.' });
    }
    if (acao === '/modelo' && m === 'POST') {
      const { nome, parametros } = await lerJson(req);
      if (!nome) return json(res, 400, { erro: 'Informe o nome do modelo aprovado.' });
      const lista = Array.isArray(parametros) ? parametros.filter((x) => x !== '') : [];
      const ok = await envio.enviarModelo(c, nome.trim(), lista, lista.join(' | '), 'corretor');
      return json(res, ok ? 200 : 502, ok ? { ok: true } : { erro: 'O WhatsApp recusou o modelo. Confira o nome e se ele está aprovado.' });
    }
  }

  if (p === '/api/modelos' && m === 'GET') return json(res, 200, db.db.prepare('SELECT * FROM modelos ORDER BY titulo').all());
  if (p === '/api/modelos' && m === 'POST') {
    const { titulo, atalho, texto } = await lerJson(req);
    if (!titulo || !texto) return json(res, 400, { erro: 'Preencha título e texto.' });
    db.db.prepare('INSERT INTO modelos (titulo, atalho, texto) VALUES (?, ?, ?)').run(titulo, atalho || null, texto);
    return json(res, 200, { ok: true });
  }
  r = p.match(/^\/api\/modelos\/(\d+)$/);
  if (r && m === 'PUT') {
    const { titulo, atalho, texto } = await lerJson(req);
    db.db.prepare('UPDATE modelos SET titulo = ?, atalho = ?, texto = ? WHERE id = ?').run(titulo, atalho || null, texto, Number(r[1]));
    return json(res, 200, { ok: true });
  }
  if (r && m === 'DELETE') {
    db.db.prepare('DELETE FROM modelos WHERE id = ?').run(Number(r[1]));
    return json(res, 200, { ok: true });
  }

  if (p === '/api/ajustes' && m === 'GET') return json(res, 200, db.todosAjustes());
  if (p === '/api/ajustes' && m === 'PUT') {
    const corpo = await lerJson(req);
    const validos = Object.keys(db.todosAjustes());
    for (const [k, v] of Object.entries(corpo)) if (validos.includes(k)) db.salvarAjuste(k, v);
    return json(res, 200, db.todosAjustes());
  }

  if (p === '/api/relatorios') {
    const dias = Math.min(365, Math.max(1, Number(url.searchParams.get('dias')) || 30));
    return json(res, 200, relatorios(dias));
  }

  if (p === '/api/simulador') {
    if (m === 'DELETE') { atendimento.reiniciarSimulador(); return json(res, 200, { ok: true }); }
    if (m === 'POST') {
      const { texto } = await lerJson(req);
      if (!texto?.trim()) return json(res, 400, { erro: 'Digite uma mensagem' });
      await atendimento.simular(texto.trim());
    }
    const c = db.contatoPorWa('simulador');
    return json(res, 200, { contato: c || null, mensagens: c ? db.mensagens(c.id) : [] });
  }

  return json(res, 404, { erro: 'Rota não encontrada' });
}

const servidor = http.createServer((req, res) => {
  rotas(req, res).catch((e) => {
    console.error('[servidor]', e);
    if (!res.headersSent) json(res, 500, { erro: 'Erro interno: ' + e.message });
  });
});

servidor.listen(config.porta, () => {
  console.log(`Vision Agente rodando na porta ${config.porta}`);
  if (!config.senhaPainel) console.warn('ATENÇÃO: defina PAINEL_SENHA para entrar no painel.');
  if (!config.whatsapp.token) console.warn('ATENÇÃO: WhatsApp ainda não configurado (WHATSAPP_TOKEN).');
  if (!config.ia.apiKey) console.warn('ATENÇÃO: IA ainda não configurada (ANTHROPIC_API_KEY).');
  if (!config.whatsapp.appSecret) console.warn('ATENÇÃO: sem WHATSAPP_APP_SECRET o servidor não confere se os avisos vêm mesmo da Meta.');
  atendimento.retomarPendentes();
  automacoes.iniciar();
});

module.exports = servidor;
