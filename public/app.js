/* Painel Vision Agente — JavaScript puro, sem dependências */
const FUSO = 'America/Fortaleza';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const estado = { aba: 'conversas', etapas: [], filtro: '', busca: '', atual: null, ultimaMsgId: null, modelos: [], ajustes: null, dias: 30, info: {} };

async function api(metodo, url, corpo) {
  const r = await fetch(url, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 401 && !url.endsWith('/entrar')) { mostrarLogin(); throw new Error('Sessão expirada'); }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
  return dados;
}

let toastTimer;
function toast(msg, erro = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (erro ? ' erro' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

const fmt = (iso, op) => (iso ? new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, ...op }).format(new Date(iso)) : '');
const hora = (iso) => fmt(iso, { hour: '2-digit', minute: '2-digit' });
const dia = (iso) => fmt(iso, { day: '2-digit', month: '2-digit', year: 'numeric' });
function quando(iso) {
  if (!iso) return '';
  const d = new Date(iso), hoje = new Date();
  if (dia(iso) === dia(hoje.toISOString())) return hora(iso);
  if (dia(iso) === dia(new Date(hoje - 86400000).toISOString())) return 'ontem';
  return fmt(iso, { day: '2-digit', month: '2-digit' });
}
const paraInputLocal = (iso) => (iso ? new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(' ', 'T') : '');
const nomeDe = (c) => c.nome || c.nome_perfil || telefone(c.wa_id);
const iniciais = (c) => (c.nome || c.nome_perfil || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
function telefone(w) {
  const m = String(w).match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${w}`;
}
const nomeEtapa = (id) => estado.etapas.find((e) => e.id === id)?.nome || id;
const AUTORES = { cliente: 'Cliente', ia: '🤖 IA', corretor: '👤 Corretor', followup: '🔁 Automático', sistema: '⚠️ Sistema' };

// ---------- início / login ----------
async function iniciar() {
  try {
    estado.info = await api('GET', '/api/estado');
  } catch { return; }
  estado.etapas = estado.info.etapas;
  $('#tela-login').hidden = true;
  $('#app').hidden = false;
  atualizarTopo();
  estado.modelos = await api('GET', '/api/modelos');
  irPara(location.hash.slice(1) || 'conversas');
  setInterval(atualizarPeriodico, 5000);
}
function mostrarLogin() {
  $('#app').hidden = true;
  $('#tela-login').hidden = false;
  $('#senha').focus();
}
$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#erro-login').textContent = '';
  try {
    await api('POST', '/api/entrar', { senha: $('#senha').value });
    $('#senha').value = '';
    iniciar();
  } catch (err) { $('#erro-login').textContent = err.message; }
});
$('#btn-sair').addEventListener('click', async () => { await api('POST', '/api/sair'); mostrarLogin(); });

function atualizarTopo() {
  const i = estado.info;
  const s = $('#status-conexao');
  if (i.whatsapp && i.ia) { s.textContent = `● Online · ${i.modelo}`; s.className = 'pilula ok'; }
  else { s.textContent = `● ${!i.whatsapp ? 'WhatsApp' : 'IA'} não configurado`; s.className = 'pilula aviso'; }
  const c = $('#cont-nao-lidas');
  c.hidden = !i.naoLidas; c.textContent = i.naoLidas;
}

// ---------- abas ----------
$('#abas').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-aba]');
  if (b) irPara(b.dataset.aba);
});
function irPara(aba) {
  if (!['conversas', 'funil', 'modelos', 'relatorios', 'ajustes'].includes(aba)) aba = 'conversas';
  estado.aba = aba;
  history.replaceState(null, '', '#' + aba);
  $$('#abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === aba));
  $$('.aba').forEach((m) => (m.hidden = m.id !== 'aba-' + aba));
  ({ conversas: carregarLista, funil: carregarFunil, modelos: carregarModelos, relatorios: carregarRelatorios, ajustes: carregarAjustes })[aba]();
}

window.addEventListener('hashchange', () => { if (!$('#app').hidden && location.hash.slice(1) !== estado.aba) irPara(location.hash.slice(1)); });

async function atualizarPeriodico() {
  if (document.hidden) return;
  try {
    estado.info = await api('GET', '/api/estado');
    atualizarTopo();
    if (estado.aba === 'conversas') {
      await carregarLista();
      if (estado.atual) await abrirConversa(estado.atual, true);
    }
    if (estado.aba === 'funil' && !document.querySelector('.card.arrastando') && !document.activeElement?.closest('.card')) carregarFunil();
  } catch { /* ignora falhas momentâneas */ }
}

// ---------- conversas ----------
$('#filtros').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  estado.filtro = b.dataset.f;
  $$('#filtros button').forEach((x) => x.classList.toggle('ativo', x === b));
  carregarLista();
});
let buscaTimer;
$('#busca').addEventListener('input', (e) => {
  clearTimeout(buscaTimer);
  buscaTimer = setTimeout(() => { estado.busca = e.target.value.trim(); carregarLista(); }, 250);
});

async function carregarLista() {
  const q = new URLSearchParams({ filtro: estado.filtro, busca: estado.busca });
  const lista = await api('GET', '/api/conversas?' + q);
  const el = $('#lista-conversas');
  if (!lista.length) {
    el.innerHTML = `<div class="vazio"><p>${estado.busca || estado.filtro ? 'Nenhuma conversa encontrada.' : 'Ainda não chegou nenhuma conversa.<br>Quando um cliente mandar mensagem no WhatsApp, ela aparece aqui.'}</p></div>`;
    return;
  }
  el.innerHTML = lista.map((c) => `
    <div class="item ${c.id === estado.atual ? 'ativo' : ''}" data-id="${c.id}">
      <div class="avatar">${esc(iniciais(c))}</div>
      <div class="item-meio">
        <div class="item-linha"><span class="item-nome">${esc(nomeDe(c))}</span><span class="item-hora">${quando(c.ultima_msg_em || c.criado_em)}</span></div>
        <div class="item-linha">
          <span class="item-previa">${c.ultima_autor && c.ultima_autor !== 'cliente' ? (c.ultima_autor === 'ia' ? '🤖 ' : '↪ ') : ''}${esc(c.ultima_texto || '')}</span>
          ${c.nao_lidas ? `<span class="bolinha">${c.nao_lidas}</span>` : ''}
        </div>
        <div class="etiquetas">
          <span class="etq">${esc(nomeEtapa(c.etapa))}</span>
          <span class="etq ${esc(c.temperatura)}">${esc(c.temperatura || 'frio')}</span>
          ${c.precisa_corretor ? '<span class="etq corretor">precisa de corretor</span>' : c.ia_ativa ? '<span class="etq ia">IA</span>' : '<span class="etq">corretor</span>'}
        </div>
      </div>
    </div>`).join('');
}
$('#lista-conversas').addEventListener('click', (e) => {
  const it = e.target.closest('.item');
  if (it) abrirConversa(Number(it.dataset.id));
});

async function abrirConversa(id, silencioso = false) {
  let dados;
  try { dados = await api('GET', `/api/contatos/${id}`); } catch (e) {
    if (!silencioso) toast(e.message, true);
    estado.atual = null; return;
  }
  const trocou = estado.atual !== id;
  estado.atual = id;
  $('#aba-conversas').classList.add('com-chat');
  $$('#lista-conversas .item').forEach((i) => i.classList.toggle('ativo', Number(i.dataset.id) === id));
  const ultimo = dados.mensagens.at(-1)?.id + ':' + dados.mensagens.at(-1)?.status;
  if (trocou || !$('#chat .mensagens')) renderChat(dados);
  else if (ultimo !== estado.ultimaMsgId) atualizarMensagens(dados);
  else atualizarCabecalhoChat(dados);
  estado.ultimaMsgId = ultimo;
  const ficha = $('#ficha');
  if (trocou || !ficha.contains(document.activeElement)) renderFicha(dados);
}

function htmlMensagens(msgs) {
  let diaAnterior = '';
  return msgs.map((m) => {
    const d = dia(m.criado_em);
    const sep = d !== diaAnterior ? `<div class="separador-dia">${d === dia(new Date().toISOString()) ? 'Hoje' : d}</div>` : '';
    diaAnterior = d;
    const st = m.direcao === 'saida' ? ({ enviada: '✓', sent: '✓', delivered: '✓✓', read: '✓✓ lida', falhou: '⚠ falhou', simulado: 'simulado' }[m.status] || m.status || '') : '';
    return `${sep}<div class="msg ${m.direcao} ${m.autor} ${m.status === 'falhou' ? 'falhou' : ''}"><span>${esc(m.texto)}</span>`
      + `<div class="msg-rodape">${m.direcao === 'saida' ? `<span>${AUTORES[m.autor] || ''}</span>` : ''}<span>${hora(m.criado_em)}</span>${st ? `<span>${esc(st)}</span>` : ''}</div>`
      + `${m.erro ? `<div class="msg-erro">${esc(m.erro)}</div>` : ''}</div>`;
  }).join('');
}

function htmlAvisos(c) {
  let h = '';
  if (c.ia_ativa) h += `<div class="aviso-chat ia">🤖 A IA está atendendo esta conversa. Se você enviar uma mensagem, você assume e a IA pausa.</div>`;
  if (!c.janela_aberta && !c.teste) h += `<div class="aviso-chat janela">⏳ Passaram 24h desde a última mensagem do cliente. Pelas regras do WhatsApp, agora só dá para enviar um <b>modelo aprovado</b> (abaixo).</div>`;
  return h;
}

function renderChat({ contato: c, mensagens }) {
  const chat = $('#chat');
  chat.innerHTML = `
    <div class="chat-topo">
      <button class="btn fantasma pequeno voltar" id="btn-voltar">←</button>
      <div class="avatar">${esc(iniciais(c))}</div>
      <div class="info"><b id="chat-nome">${esc(nomeDe(c))}</b><span class="sutil pequeno-texto">${telefone(c.wa_id)} · ${esc(c.origem || '')}</span></div>
      <button class="btn ${c.ia_ativa ? 'fantasma' : 'primario'} pequeno" id="btn-ia">${c.ia_ativa ? 'Assumir conversa' : 'Devolver para IA'}</button>
      <button class="btn fantasma pequeno abrir-ficha" id="btn-ficha">Ficha</button>
    </div>
    <div class="mensagens" id="mensagens">${htmlMensagens(mensagens)}</div>
    <div id="avisos">${htmlAvisos(c)}</div>
    <form class="envio" id="form-envio">
      <div class="sugestoes" id="sugestoes" hidden></div>
      <button type="button" class="btn fantasma" id="btn-modelos" title="Modelos de mensagem">⚡</button>
      <textarea id="texto-envio" rows="1" placeholder="Mensagem… (digite / para modelos)"></textarea>
      <button class="btn primario">Enviar</button>
    </form>
    <form class="envio" id="form-modelo-wa" ${c.janela_aberta || c.teste ? 'hidden' : ''}>
      <input id="wa-modelo-nome" placeholder="Nome do modelo aprovado (ex.: retomar_contato)">
      <input id="wa-modelo-param" placeholder="Variável {{1}} (ex.: nome)" value="${esc((c.nome || c.nome_perfil || '').split(' ')[0])}">
      <button class="btn primario">Enviar modelo</button>
    </form>`;
  rolarFim();
  $('#btn-voltar').onclick = () => { $('#aba-conversas').classList.remove('com-chat'); estado.atual = null; carregarLista(); };
  $('#btn-ficha').onclick = () => $('#ficha').classList.add('aberta');
  $('#btn-ia').onclick = () => alternarIA(c.id, !c.ia_ativa);
  configurarEnvio(c);
}
function atualizarCabecalhoChat({ contato: c }) {
  const b = $('#btn-ia');
  if (!b) return;
  b.textContent = c.ia_ativa ? 'Assumir conversa' : 'Devolver para IA';
  b.className = `btn ${c.ia_ativa ? 'fantasma' : 'primario'} pequeno`;
  b.onclick = () => alternarIA(c.id, !c.ia_ativa);
  $('#avisos').innerHTML = htmlAvisos(c);
  $('#form-modelo-wa').hidden = Boolean(c.janela_aberta || c.teste);
}
function atualizarMensagens(dados) {
  const box = $('#mensagens');
  const noFim = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.innerHTML = htmlMensagens(dados.mensagens);
  if (noFim) rolarFim();
  atualizarCabecalhoChat(dados);
}
const rolarFim = () => { const b = $('#mensagens'); if (b) b.scrollTop = b.scrollHeight; };

async function alternarIA(id, ligar) {
  await api('PATCH', `/api/contatos/${id}`, { ia_ativa: ligar });
  toast(ligar ? 'A IA voltou a atender esta conversa.' : 'Você assumiu a conversa. A IA está pausada.');
  abrirConversa(id, true); carregarLista();
}

function configurarEnvio(c) {
  const ta = $('#texto-envio');
  const sug = $('#sugestoes');
  let sel = 0, opcoes = [];
  const preencherNome = (t) => t.replace(/\{,\s*nome\}/gi, c.nome ? `, ${c.nome.split(' ')[0]}` : '').replace(/\{nome\}/gi, (c.nome || c.nome_perfil || '').split(' ')[0]);
  function mostrar(filtro) {
    opcoes = estado.modelos.filter((m) => !filtro || (m.atalho || '').startsWith(filtro) || m.titulo.toLowerCase().includes(filtro));
    if (!opcoes.length) { sug.hidden = true; return; }
    sel = 0;
    sug.innerHTML = opcoes.map((m, i) => `<div data-i="${i}" class="${i === 0 ? 'sel' : ''}"><b>${esc(m.titulo)}</b> ${m.atalho ? `<code>/${esc(m.atalho)}</code>` : ''}<small>${esc(m.texto)}</small></div>`).join('');
    sug.hidden = false;
  }
  function escolher(i) {
    ta.value = preencherNome(opcoes[i].texto); sug.hidden = true; ta.focus();
  }
  ta.addEventListener('input', () => {
    ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
    const m = ta.value.match(/^\/(\S*)$/);
    if (m) mostrar(m[1].toLowerCase()); else sug.hidden = true;
  });
  ta.addEventListener('keydown', (e) => {
    if (!sug.hidden && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opcoes.length) % opcoes.length;
      $$('div', sug).forEach((d, i) => d.classList.toggle('sel', i === sel));
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!sug.hidden) escolher(sel); else $('#form-envio').requestSubmit();
    }
    if (e.key === 'Escape') sug.hidden = true;
  });
  sug.addEventListener('click', (e) => { const d = e.target.closest('[data-i]'); if (d) escolher(Number(d.dataset.i)); });
  $('#btn-modelos').onclick = () => (sug.hidden ? mostrar('') : (sug.hidden = true));

  $('#form-envio').addEventListener('submit', async (e) => {
    e.preventDefault();
    const texto = ta.value.trim();
    if (!texto) return;
    const botao = e.submitter || $('#form-envio button.primario');
    botao.disabled = true;
    try {
      await api('POST', `/api/contatos/${c.id}/mensagem`, { texto });
      ta.value = ''; ta.style.height = '';
      await abrirConversa(c.id, true); rolarFim(); carregarLista();
    } catch (err) { toast(err.message, true); } finally { botao.disabled = false; }
  });
  $('#form-modelo-wa').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = $('#wa-modelo-nome').value.trim();
    if (!nome) return toast('Informe o nome do modelo aprovado na Meta.', true);
    try {
      await api('POST', `/api/contatos/${c.id}/modelo`, { nome, parametros: [$('#wa-modelo-param').value.trim()] });
      toast('Modelo enviado.'); abrirConversa(c.id, true);
    } catch (err) { toast(err.message, true); }
  });
}

function renderFicha({ contato: c, eventos }) {
  const opcoesEtapa = estado.etapas.map((e) => `<option value="${e.id}" ${e.id === c.etapa ? 'selected' : ''}>${e.nome}</option>`).join('');
  const temp = ['frio', 'morno', 'quente'].map((t) => `<option ${t === c.temperatura ? 'selected' : ''}>${t}</option>`).join('');
  const campo = (k, rotulo, ph = '') => `<label>${rotulo}<input data-campo="${k}" value="${esc(c[k] || '')}" placeholder="${esc(ph)}"></label>`;
  $('#ficha').innerHTML = `
    <h3>Ficha do lead <button class="btn fantasma pequeno fechar-ficha" id="fechar-ficha">✕</button></h3>
    <div class="chave-ia ${c.ia_ativa ? 'ligada' : ''}">
      <span>${c.ia_ativa ? '🤖 IA atendendo' : '👤 Corretor atendendo'}</span>
      <button class="btn ${c.ia_ativa ? 'fantasma' : 'primario'} pequeno" id="ficha-ia">${c.ia_ativa ? 'Pausar IA' : 'Ligar IA'}</button>
    </div>
    ${c.precisa_corretor ? `<p class="aviso-chat janela" style="margin:10px 0">🙋 Precisa de corretor${c.motivo_transferencia ? `: ${esc(c.motivo_transferencia)}` : ''}</p>` : ''}
    <div class="bloco">
      ${campo('nome', 'Nome', c.nome_perfil || '')}
      <div class="form-grade">
        <label>Etapa<select data-campo="etapa">${opcoesEtapa}</select></label>
        <label>Temperatura<select data-campo="temperatura">${temp}</select></label>
      </div>
      ${campo('objetivo', 'Objetivo', 'morar / investir')}
      ${campo('bairro', 'Bairro / região')}
      ${campo('tipo_imovel', 'Tipo de imóvel')}
      ${campo('orcamento', 'Orçamento')}
      ${campo('pagamento', 'Pagamento')}
      ${campo('prazo', 'Prazo')}
      <label>Notas<textarea data-campo="notas" rows="3">${esc(c.notas || '')}</textarea></label>
    </div>
    <div class="bloco">
      <label>📅 Visita<input type="datetime-local" data-campo="visita_em" value="${paraInputLocal(c.visita_em)}"></label>
      ${campo('visita_imovel', 'Imóvel da visita')}
    </div>
    <div class="bloco">
      <p class="sutil pequeno-texto">Origem: <b>${esc(c.origem || '-')}</b><br>Telefone: ${telefone(c.wa_id)}<br>Criado em: ${dia(c.criado_em)}</p>
      <h3>Histórico</h3>
      <ul class="eventos">${eventos.map((e) => `<li><time>${dia(e.criado_em)} ${hora(e.criado_em)}</time>${esc(e.descricao || e.tipo)}</li>`).join('') || '<li>Sem eventos</li>'}</ul>
    </div>
    <div class="bloco"><button class="btn perigo pequeno" id="excluir-contato">Excluir contato</button></div>`;
  $('#fechar-ficha').onclick = () => $('#ficha').classList.remove('aberta');
  $('#ficha-ia').onclick = () => alternarIA(c.id, !c.ia_ativa);
  $$('[data-campo]', $('#ficha')).forEach((el) => el.addEventListener('change', async () => {
    try {
      await api('PATCH', `/api/contatos/${c.id}`, { [el.dataset.campo]: el.value });
      toast('Salvo ✓');
      if (['nome', 'etapa', 'temperatura'].includes(el.dataset.campo)) carregarLista();
      if (el.dataset.campo === 'nome') $('#chat-nome').textContent = el.value || nomeDe(c);
    } catch (e) { toast(e.message, true); }
  }));
  $('#excluir-contato').onclick = async () => {
    if (!window.confirm('Excluir este contato e todas as mensagens dele do painel? (Não apaga do WhatsApp do cliente.)')) return;
    await api('DELETE', `/api/contatos/${c.id}`);
    estado.atual = null;
    $('#chat').innerHTML = '<div class="vazio"><p>Contato excluído.</p></div>';
    $('#ficha').innerHTML = ''; $('#ficha').classList.remove('aberta');
    $('#aba-conversas').classList.remove('com-chat');
    carregarLista();
  };
}

// ---------- funil ----------
async function carregarFunil() {
  const lista = await api('GET', '/api/conversas');
  const quadro = $('#quadro');
  quadro.innerHTML = estado.etapas.map((e) => {
    const cards = lista.filter((c) => c.etapa === e.id);
    return `<div class="coluna" data-etapa="${e.id}">
      <div class="coluna-topo">${e.nome}<span>${cards.length}</span></div>
      ${cards.map((c) => `<div class="card" draggable="true" data-id="${c.id}">
        <b>${esc(nomeDe(c))}</b>
        <div class="sutil">${esc([c.objetivo, c.bairro, c.orcamento].filter(Boolean).join(' · ') || telefone(c.wa_id))}</div>
        ${c.visita_em ? `<div class="sutil">📅 ${fmt(c.visita_em, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>` : ''}
        <div class="card-acoes">
          <span class="etq ${esc(c.temperatura)}">${esc(c.temperatura || 'frio')}</span>
          <button class="btn fantasma pequeno" data-abrir="${c.id}">Conversa</button>
        </div>
        <select data-mover="${c.id}">${estado.etapas.map((x) => `<option value="${x.id}" ${x.id === c.etapa ? 'selected' : ''}>Mover: ${x.nome}</option>`).join('')}</select>
      </div>`).join('')}
    </div>`;
  }).join('');
}
async function moverCard(id, etapa) {
  try {
    await api('PATCH', `/api/contatos/${id}`, { etapa });
    toast(`Movido para ${nomeEtapa(etapa)}`);
  } catch (e) { toast(e.message, true); }
  carregarFunil();
}
$('#quadro').addEventListener('dragstart', (e) => {
  const card = e.target.closest('.card'); if (!card) return;
  card.classList.add('arrastando');
  e.dataTransfer.setData('text/plain', card.dataset.id);
});
$('#quadro').addEventListener('dragend', (e) => e.target.closest('.card')?.classList.remove('arrastando'));
$('#quadro').addEventListener('dragover', (e) => {
  const col = e.target.closest('.coluna'); if (!col) return;
  e.preventDefault();
  $$('.coluna').forEach((c) => c.classList.toggle('alvo', c === col));
});
$('#quadro').addEventListener('drop', (e) => {
  const col = e.target.closest('.coluna'); if (!col) return;
  e.preventDefault();
  $$('.coluna').forEach((c) => c.classList.remove('alvo'));
  moverCard(Number(e.dataTransfer.getData('text/plain')), col.dataset.etapa);
});
$('#quadro').addEventListener('change', (e) => {
  if (e.target.dataset.mover) moverCard(Number(e.target.dataset.mover), e.target.value);
});
$('#quadro').addEventListener('click', (e) => {
  const b = e.target.closest('[data-abrir]');
  if (b) { irPara('conversas'); abrirConversa(Number(b.dataset.abrir)); }
});

// ---------- modelos ----------
async function carregarModelos() {
  estado.modelos = await api('GET', '/api/modelos');
  $('#lista-modelos').innerHTML = estado.modelos.map((m) => `
    <div class="cartao modelo">
      <div style="flex:1"><b>${esc(m.titulo)}</b> ${m.atalho ? `<code>/${esc(m.atalho)}</code>` : ''}<div class="texto">${esc(m.texto)}</div></div>
      <button class="btn fantasma pequeno" data-editar="${m.id}">Editar</button>
      <button class="btn perigo pequeno" data-apagar="${m.id}">Apagar</button>
    </div>`).join('') || '<p class="sutil">Nenhum modelo ainda.</p>';
}
function limparFormModelo() {
  $('#form-modelo').reset(); $('#modelo-id').value = ''; $('#modelo-cancelar').hidden = true;
}
$('#modelo-cancelar').onclick = limparFormModelo;
$('#form-modelo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#modelo-id').value;
  const corpo = { titulo: $('#modelo-titulo').value.trim(), atalho: $('#modelo-atalho').value.trim().replace(/^\//, ''), texto: $('#modelo-texto').value.trim() };
  try {
    await api(id ? 'PUT' : 'POST', id ? `/api/modelos/${id}` : '/api/modelos', corpo);
    toast('Modelo salvo ✓'); limparFormModelo(); carregarModelos();
  } catch (err) { toast(err.message, true); }
});
$('#lista-modelos').addEventListener('click', async (e) => {
  const ed = e.target.dataset.editar, ap = e.target.dataset.apagar;
  if (ed) {
    const m = estado.modelos.find((x) => x.id === Number(ed));
    $('#modelo-id').value = m.id; $('#modelo-titulo').value = m.titulo; $('#modelo-atalho').value = m.atalho || ''; $('#modelo-texto').value = m.texto;
    $('#modelo-cancelar').hidden = false; $('#modelo-titulo').focus(); window.scrollTo(0, 0);
  }
  if (ap && window.confirm('Apagar este modelo?')) { await api('DELETE', `/api/modelos/${ap}`); carregarModelos(); }
});

// ---------- relatórios ----------
$('#periodo').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  estado.dias = Number(b.dataset.d);
  $$('#periodo button').forEach((x) => x.classList.toggle('ativo', x === b));
  carregarRelatorios();
});
function barrasH(itens) {
  const max = Math.max(1, ...itens.map((i) => i.n));
  return `<div class="barras-h">${itens.map((i) => `<div class="barra-linha" title="${esc(i.rotulo)}: ${i.n}">
    <span class="rotulo">${esc(i.rotulo)}</span><div class="barra-trilho"><div class="barra" style="width:${(i.n / max) * 100}%"></div></div><span class="valor">${i.n}</span></div>`).join('') || '<p class="sutil">Sem dados no período.</p>'}</div>`;
}
function duracao(seg) {
  if (seg == null) return '—';
  if (seg < 60) return `${seg}s`;
  if (seg < 3600) return `${Math.round(seg / 60)} min`;
  return `${(seg / 3600).toFixed(1)} h`;
}
async function carregarRelatorios() {
  const r = await api('GET', `/api/relatorios?dias=${estado.dias}`);
  // série diária completa (dias sem lead = 0)
  const porDia = new Map(r.porDia.map((d) => [d.dia, d.n]));
  const dias = [];
  for (let i = r.dias - 1; i >= 0; i--) {
    const iso = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO }).format(new Date(Date.now() - i * 86400000));
    dias.push({ dia: iso, n: porDia.get(iso) || 0 });
  }
  const maxDia = Math.max(1, ...dias.map((d) => d.n));
  const autores = Object.fromEntries(r.mensagensPorAutor.map((a) => [a.autor, a.n]));
  const totalSaida = Object.values(autores).reduce((a, b) => a + b, 0);
  const fechados = r.porEtapa.fechado || 0;
  const usd = (v) => `US$ ${v.toFixed(v < 1 ? 3 : 2)}`;
  const dd = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

  $('#relatorio').innerHTML = `
    <div class="kpis">
      <div class="kpi"><small>Novos leads</small><b>${r.novos}</b><span>últimos ${r.dias} dias</span></div>
      <div class="kpi"><small>1ª resposta (média)</small><b>${duracao(r.respostaMediaSeg)}</b><span>do 1º contato até a resposta</span></div>
      <div class="kpi"><small>Leads quentes</small><b>${r.quentes}</b><span>em aberto agora</span></div>
      <div class="kpi"><small>Visitas agendadas</small><b>${r.visitas}</b><span>no período</span></div>
      <div class="kpi"><small>Fechados</small><b>${fechados}</b><span>${r.total ? ((fechados / r.total) * 100).toFixed(1) : 0}% de todos os leads</span></div>
      <div class="kpi"><small>Respostas pela IA</small><b>${totalSaida ? Math.round(((autores.ia || 0) / totalSaida) * 100) : 0}%</b><span>${autores.ia || 0} de ${totalSaida} mensagens enviadas</span></div>
      <div class="kpi"><small>Follow-ups enviados</small><b>${r.followups}</b><span>no período</span></div>
      <div class="kpi"><small>Custo da IA no mês</small><b>${usd(r.custoMesUsd)}</b><span>${r.chamadasIaMes} chamadas · período: ${usd(r.custoPeriodoUsd)}</span></div>
    </div>
    <div class="graficos">
      <div class="cartao"><h3>Novos leads por dia</h3>
        <div class="colunas">${dias.map((d) => `<div class="col" style="height:${(d.n / maxDia) * 100}%" data-dica="${dd(d.dia)}: ${d.n} lead${d.n === 1 ? '' : 's'}"></div>`).join('')}</div>
        <div class="eixo-x"><span>${dd(dias[0].dia)}</span><span>máximo: ${Math.max(...dias.map((d) => d.n))} por dia</span><span>${dd(dias.at(-1).dia)}</span></div>
      </div>
      <div class="cartao"><h3>Leads por etapa do funil (agora)</h3>${barrasH(estado.etapas.map((e) => ({ rotulo: e.nome, n: r.porEtapa[e.id] || 0 })))}</div>
      <div class="cartao"><h3>De onde vêm os leads</h3>${barrasH(r.porOrigem.map((o) => ({ rotulo: o.origem, n: o.n })))}</div>
      <div class="cartao"><h3>Quem respondeu</h3>${barrasH([
        { rotulo: '🤖 IA', n: autores.ia || 0 }, { rotulo: '👤 Corretor', n: autores.corretor || 0 },
        { rotulo: '🔁 Automático', n: autores.followup || 0 }, { rotulo: '⚠️ Sistema', n: autores.sistema || 0 }])}
        <p class="sutil pequeno-texto">Transferências para corretor no período: <b>${r.transferencias}</b></p></div>
    </div>`;
}

// ---------- configurações ----------
async function carregarAjustes() {
  estado.ajustes = await api('GET', '/api/ajustes');
  const f = $('#form-ajustes');
  for (const el of f.elements) {
    if (!el.name || !(el.name in estado.ajustes)) continue;
    if (el.type === 'checkbox') el.checked = Boolean(estado.ajustes[el.name]);
    else el.value = estado.ajustes[el.name] ?? '';
  }
  renderPassos(estado.ajustes.followups || []);
  $('#codigo-widget').textContent = `<script src="${location.origin}/widget.js" async></script>`;
  const i = estado.info;
  $('#conexoes').innerHTML = `<h3>🔌 Conexões</h3>
    <div class="conexao">${i.whatsapp ? '✅' : '❌'} WhatsApp Cloud API ${i.whatsapp ? 'configurado' : '— preencha WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID no servidor'}</div>
    <div class="conexao">${i.ia ? '✅' : '❌'} IA (${esc(i.modelo)}) ${i.ia ? 'configurada' : '— preencha ANTHROPIC_API_KEY no servidor'}</div>
    <div class="conexao">${i.alertaWhatsapp ? '✅' : '➖'} Alertas no seu WhatsApp ${i.alertaWhatsapp ? 'ativados' : '— opcional: preencha ALERTA_WHATSAPP'}</div>
    <p class="sutil pequeno-texto">Endereço do webhook para a Meta: <code>${location.origin}/webhook</code></p>`;
  carregarSimulador();
}
function renderPassos(passos) {
  $('#passos-followup').innerHTML = passos.map((p, i) => `
    <div class="passo" data-i="${i}">
      <label>Após (h)<input type="number" min="1" data-k="horas" value="${esc(p.horas)}"></label>
      <label>Texto (dentro das 24h)<input data-k="texto" value="${esc(p.texto)}" placeholder="Deixe vazio para só usar o modelo"></label>
      <label>Modelo aprovado<input data-k="modelo" value="${esc(p.modelo)}" placeholder="ex.: retomar_contato"></label>
      <button type="button" class="btn perigo pequeno" data-remover="${i}">✕</button>
    </div>`).join('');
}
function lerPassos() {
  return $$('#passos-followup .passo').map((el) => ({
    horas: Number($('[data-k=horas]', el).value) || 1,
    texto: $('[data-k=texto]', el).value,
    modelo: $('[data-k=modelo]', el).value.trim(),
  }));
}
$('#add-passo').onclick = () => renderPassos([...lerPassos(), { horas: 24, texto: '', modelo: '' }]);
$('#passos-followup').addEventListener('click', (e) => {
  const r = e.target.dataset.remover;
  if (r !== undefined) { const p = lerPassos(); p.splice(Number(r), 1); renderPassos(p); }
});
$('#form-ajustes').addEventListener('submit', async (e) => {
  e.preventDefault();
  const corpo = {};
  for (const el of e.target.elements) {
    if (!el.name) continue;
    corpo[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  }
  corpo.followups = lerPassos();
  try {
    estado.ajustes = await api('PUT', '/api/ajustes', corpo);
    $('#ajustes-status').textContent = 'Salvo às ' + hora(new Date().toISOString());
    toast('Configurações salvas ✓');
  } catch (err) { toast(err.message, true); }
});

// Simulador
async function carregarSimulador(dados) {
  dados = dados || await api('GET', '/api/simulador');
  const box = $('#sim-msgs');
  box.innerHTML = dados.mensagens.length ? htmlMensagens(dados.mensagens) : '<p class="sutil" style="margin:auto">Nenhuma mensagem ainda.</p>';
  box.scrollTop = box.scrollHeight;
  const c = dados.contato;
  $('#sim-ficha').innerHTML = c ? `O que a IA registrou: <b>${esc(nomeEtapa(c.etapa))}</b> · ${esc(c.temperatura)} · ${esc([c.nome, c.objetivo, c.bairro, c.tipo_imovel, c.orcamento, c.pagamento, c.prazo].filter(Boolean).join(' · ') || 'nada ainda')}${c.visita_em ? ` · 📅 visita ${fmt(c.visita_em, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}${!c.ia_ativa ? ' · <b>transferido para corretor</b> (clique em Recomeçar)' : ''}` : '';
}
$('#form-sim').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('#sim-texto'); const texto = t.value.trim();
  if (!texto) return;
  t.value = ''; t.disabled = true;
  $('#sim-msgs').insertAdjacentHTML('beforeend', `<div class="msg entrada">${esc(texto)}</div><div class="sutil pequeno-texto" id="sim-digitando">digitando…</div>`);
  try { carregarSimulador(await api('POST', '/api/simulador', { texto })); } catch (err) { toast(err.message, true); $('#sim-digitando')?.remove(); }
  t.disabled = false; t.focus();
});
$('#sim-limpar').onclick = async () => { await api('DELETE', '/api/simulador'); carregarSimulador(); };

iniciar().catch(() => mostrarLogin());
