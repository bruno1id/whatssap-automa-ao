// Banco de dados SQLite (embutido no Node 22, sem instalar nada)
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const padroes = require('./padroes');

fs.mkdirSync(config.pastaDados, { recursive: true });
const db = new DatabaseSync(path.join(config.pastaDados, 'vision.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS contatos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id TEXT UNIQUE NOT NULL,
  nome TEXT,
  nome_perfil TEXT,
  etapa TEXT NOT NULL DEFAULT 'novo',
  temperatura TEXT DEFAULT 'frio',
  objetivo TEXT,
  orcamento TEXT,
  pagamento TEXT,
  bairro TEXT,
  tipo_imovel TEXT,
  prazo TEXT,
  origem TEXT,
  notas TEXT,
  ia_ativa INTEGER NOT NULL DEFAULT 1,
  precisa_corretor INTEGER NOT NULL DEFAULT 0,
  motivo_transferencia TEXT,
  visita_em TEXT,
  visita_imovel TEXT,
  lembrete_enviado INTEGER NOT NULL DEFAULT 0,
  followup_passo INTEGER NOT NULL DEFAULT 0,
  pendente_resposta INTEGER NOT NULL DEFAULT 0,
  nao_lidas INTEGER NOT NULL DEFAULT 0,
  teste INTEGER NOT NULL DEFAULT 0,
  ultima_msg_cliente_em TEXT,
  ultima_msg_enviada_em TEXT,
  ultima_msg_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS mensagens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contato_id INTEGER NOT NULL REFERENCES contatos(id) ON DELETE CASCADE,
  wa_message_id TEXT UNIQUE,
  direcao TEXT NOT NULL,          -- entrada | saida
  autor TEXT NOT NULL,            -- cliente | ia | corretor | followup | sistema
  tipo TEXT NOT NULL DEFAULT 'text',
  texto TEXT,
  status TEXT,
  erro TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_msg_contato ON mensagens(contato_id, id);
CREATE TABLE IF NOT EXISTS modelos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  atalho TEXT,
  texto TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ajustes (
  chave TEXT PRIMARY KEY,
  valor TEXT
);
CREATE TABLE IF NOT EXISTS uso_ia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contato_id INTEGER,
  modelo TEXT,
  entrada INTEGER, saida INTEGER, cache_leitura INTEGER, cache_escrita INTEGER,
  custo_usd REAL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contato_id INTEGER,
  tipo TEXT NOT NULL,
  descricao TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`);

// Ajustes iniciais e modelos de mensagem de exemplo
const insAjuste = db.prepare('INSERT OR IGNORE INTO ajustes (chave, valor) VALUES (?, ?)');
for (const [k, v] of Object.entries(padroes.ajustes)) {
  insAjuste.run(k, typeof v === 'string' ? v : JSON.stringify(v));
}
if (db.prepare('SELECT COUNT(*) n FROM modelos').get().n === 0) {
  const ins = db.prepare('INSERT INTO modelos (titulo, atalho, texto) VALUES (?, ?, ?)');
  for (const m of padroes.modelos) ins.run(m.titulo, m.atalho, m.texto);
}

const agora = () => new Date().toISOString();

const CAMPOS_CONTATO = [
  'nome', 'etapa', 'temperatura', 'objetivo', 'orcamento', 'pagamento', 'bairro',
  'tipo_imovel', 'prazo', 'origem', 'notas', 'ia_ativa', 'precisa_corretor',
  'motivo_transferencia', 'visita_em', 'visita_imovel', 'lembrete_enviado',
  'followup_passo', 'pendente_resposta', 'nao_lidas', 'ultima_msg_cliente_em',
  'ultima_msg_enviada_em', 'ultima_msg_em', 'nome_perfil',
];

function ajuste(chave) {
  const r = db.prepare('SELECT valor FROM ajustes WHERE chave = ?').get(chave);
  if (!r) return padroes.ajustes[chave];
  try { return JSON.parse(r.valor); } catch { return r.valor; }
}
function salvarAjuste(chave, valor) {
  db.prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .run(chave, typeof valor === 'string' ? valor : JSON.stringify(valor));
}
function todosAjustes() {
  const out = {};
  for (const k of Object.keys(padroes.ajustes)) out[k] = ajuste(k);
  return out;
}

function contatoPorWa(waId) {
  return db.prepare('SELECT * FROM contatos WHERE wa_id = ?').get(waId);
}
function contato(id) {
  return db.prepare('SELECT * FROM contatos WHERE id = ?').get(id);
}
function obterOuCriarContato(waId, nomePerfil, extras = {}) {
  let c = contatoPorWa(waId);
  if (!c) {
    db.prepare('INSERT INTO contatos (wa_id, nome_perfil, origem, teste) VALUES (?, ?, ?, ?)')
      .run(waId, nomePerfil || null, extras.origem || 'WhatsApp direto', extras.teste ? 1 : 0);
    c = contatoPorWa(waId);
    evento(c.id, 'novo_lead', `Novo lead (${c.origem})`);
  } else if (nomePerfil && !c.nome_perfil) {
    atualizarContato(c.id, { nome_perfil: nomePerfil });
    c = contato(c.id);
  }
  return c;
}
function atualizarContato(id, dados) {
  const campos = Object.keys(dados).filter((k) => CAMPOS_CONTATO.includes(k));
  if (!campos.length) return contato(id);
  const sets = campos.map((k) => `${k} = ?`).join(', ');
  const vals = campos.map((k) => (dados[k] === undefined ? null : dados[k]));
  db.prepare(`UPDATE contatos SET ${sets}, atualizado_em = ? WHERE id = ?`).run(...vals, agora(), id);
  return contato(id);
}

function salvarMensagem({ contatoId, waMessageId = null, direcao, autor, tipo = 'text', texto, status = null, erro = null }) {
  try {
    const r = db.prepare(`INSERT INTO mensagens (contato_id, wa_message_id, direcao, autor, tipo, texto, status, erro)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(contatoId, waMessageId, direcao, autor, tipo, texto, status, erro);
    return Number(r.lastInsertRowid);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return null; // mensagem repetida da Meta
    throw e;
  }
}
function mensagens(contatoId, limite = 200) {
  return db.prepare(`SELECT * FROM (SELECT * FROM mensagens WHERE contato_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id`)
    .all(contatoId, limite);
}
function evento(contatoId, tipo, descricao) {
  db.prepare('INSERT INTO eventos (contato_id, tipo, descricao) VALUES (?, ?, ?)').run(contatoId, tipo, descricao);
}

module.exports = {
  db, agora, ajuste, salvarAjuste, todosAjustes,
  contato, contatoPorWa, obterOuCriarContato, atualizarContato,
  salvarMensagem, mensagens, evento, CAMPOS_CONTATO,
};
