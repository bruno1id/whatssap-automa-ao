// Teste completo do agente com WhatsApp e IA simulados: npm run teste
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { servidor: mock, registro } = require('./mock');

const PORTA_MOCK = 4555, PORTA = 4556;
const DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-teste-'));
const env = {
  ...process.env, PORT: String(PORTA), DATA_DIR: DADOS, PAINEL_SENHA: 'senha123',
  WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '111', WHATSAPP_VERIFY_TOKEN: 'verifica', WHATSAPP_APP_SECRET: 'segredo',
  WHATSAPP_NUMERO: '5583900000000', GRAPH_BASE_URL: `http://127.0.0.1:${PORTA_MOCK}`,
  ANTHROPIC_API_KEY: 'chave', ANTHROPIC_BASE_URL: `http://127.0.0.1:${PORTA_MOCK}`,
  ALERTA_WHATSAPP: '5583988887777', IA_ESPERA_MS: '300',
};
const URL_ = `http://127.0.0.1:${PORTA}`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, falhas = 0;
function confere(cond, nome) { if (cond) { ok++; console.log('  ✅', nome); } else { falhas++; console.log('  ❌', nome); } }

let cookie = '';
async function req(metodo, p, corpo, cab = {}) {
  const r = await fetch(URL_ + p, { method: metodo, headers: { 'Content-Type': 'application/json', cookie, ...cab }, body: corpo === undefined ? undefined : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, corpo: j };
}
let idMsg = 0;
function webhookMsg(de, texto, extra = {}) {
  return { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: {
    contacts: [{ wa_id: de, profile: { name: 'Carla' } }],
    messages: [{ from: de, id: extra.id || 'wamid.E' + (++idMsg), timestamp: '1', type: 'text', text: { body: texto }, ...extra }] } }] }] };
}
async function enviarWebhook(payload, assinar = true) {
  const corpo = JSON.stringify(payload);
  const sig = 'sha256=' + crypto.createHmac('sha256', assinar ? 'segredo' : 'errado').update(corpo).digest('hex');
  return req('POST', '/webhook', corpo, { 'x-hub-signature-256': sig });
}
const enviadosPara = (n) => registro.whatsapp.filter((w) => w.corpo.to === n);

(async () => {
  await new Promise((r) => mock.listen(PORTA_MOCK, r));
  const app = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'src', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; app.stdout.on('data', (d) => (log += d)); app.stderr.on('data', (d) => (log += d));
  await espera(800);
  try {
    console.log('\n1) Webhook e segurança');
    let r = await req('GET', '/webhook?hub.mode=subscribe&hub.verify_token=verifica&hub.challenge=12345');
    confere(r.status === 200 && r.corpo === 12345, 'verificação da Meta devolve o challenge');
    r = await req('GET', '/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1');
    confere(r.status === 403, 'token de verificação errado é recusado');
    r = await enviarWebhook(webhookMsg('5583911112222', 'oi'), false);
    confere(r.status === 401, 'assinatura falsa é recusada');
    r = await req('GET', '/api/conversas');
    confere(r.status === 401, 'painel exige login');

    console.log('\n2) Cliente chega por anúncio e a IA responde');
    await enviarWebhook(webhookMsg('5583911112222', 'Oi!', { referral: { source_type: 'ad', headline: 'Studios no Cabo Branco' } }));
    await enviarWebhook(webhookMsg('5583911112222', 'quero investir em studio'));
    await espera(1500);
    const paraCarla = enviadosPara('5583911112222').filter((w) => w.corpo.type === 'text');
    confere(paraCarla.length === 1, 'duas mensagens picadas geram UMA resposta (agrupamento)');
    confere(paraCarla[0]?.auth === 'Bearer tok', 'envia com o token do WhatsApp');
    const chamada = registro.claude[0]?.corpo;
    confere(chamada?.model === 'claude-haiku-5-5', 'usa o modelo Haiku 5.5');
    confere(chamada?.system?.[0]?.cache_control?.type === 'ephemeral', 'instruções e base de imóveis em cache');
    confere(chamada?.messages?.[0]?.content.includes('Oi!') && chamada.messages[0].content.includes('investir'), 'IA recebe as mensagens agrupadas');
    confere(registro.claude[0]?.headers['x-api-key'] === 'chave', 'envia a chave da API');
    confere(enviadosPara('5583988887777').some((w) => w.corpo.text?.body.includes('Lead quente')), 'alerta de lead quente chega no WhatsApp da dona');
    r = await req('POST', '/api/entrar', { senha: 'errada' });
    confere(r.status === 401, 'senha errada não entra');
    r = await req('POST', '/api/entrar', { senha: 'senha123' });
    confere(r.status === 200 && cookie.startsWith('sessao='), 'login com a senha certa');
    r = await req('GET', '/api/conversas');
    const carla = r.corpo[0];
    confere(carla?.nome === 'Carla Souza' && carla.objetivo === 'investir' && carla.orcamento.includes('400'), 'IA preencheu a ficha do lead');
    confere(carla?.etapa === 'qualificando' && carla.temperatura === 'quente', 'lead foi para "Em qualificação" e marcado como quente');
    confere(carla?.origem === 'Anúncio: Studios no Cabo Branco', 'origem do anúncio registrada');

    console.log('\n3) Mensagem repetida e status de leitura');
    const antes = registro.claude.length;
    await enviarWebhook(webhookMsg('5583911112222', 'quero investir em studio', { id: 'wamid.E2' }));
    await espera(800);
    confere(registro.claude.length === antes, 'mensagem repetida da Meta é ignorada');
    const idSaida = (await req('GET', `/api/contatos/${carla.id}`)).corpo.mensagens.find((m) => m.direcao === 'saida').wa_message_id;
    await enviarWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: idSaida, status: 'read' }] } }] }] });
    await espera(300);
    r = await req('GET', `/api/contatos/${carla.id}`);
    confere(r.corpo.mensagens.find((m) => m.wa_message_id === idSaida)?.status === 'read', 'status "lida" atualizado');
    confere(r.corpo.contato.janela_aberta === true, 'janela de 24h aberta');

    console.log('\n4) Visita e transferência');
    await enviarWebhook(webhookMsg('5583911112222', 'posso fazer uma visita dia 10?'));
    await espera(1200);
    r = await req('GET', `/api/contatos/${carla.id}`);
    confere(r.corpo.contato.etapa === 'visita_agendada' && r.corpo.contato.visita_em === '2030-01-10T18:00:00.000Z', 'visita agendada (15h de Fortaleza = 18h UTC)');
    confere(enviadosPara('5583988887777').some((w) => w.corpo.text?.body.includes('Visita agendada')), 'alerta de visita enviado');
    await enviarWebhook(webhookMsg('5583911112222', 'quero falar com um corretor'));
    await espera(1200);
    r = await req('GET', `/api/contatos/${carla.id}`);
    confere(r.corpo.contato.ia_ativa === 0 && r.corpo.contato.precisa_corretor === 1, 'IA transferiu para corretor e pausou');
    const qtd = registro.claude.length;
    await enviarWebhook(webhookMsg('5583911112222', 'alô?'));
    await espera(900);
    confere(registro.claude.length === qtd, 'com a IA pausada, ela não responde');

    console.log('\n5) Corretor no painel');
    r = await req('POST', `/api/contatos/${carla.id}/mensagem`, { texto: 'Oi Carla, aqui é a Angelina!' });
    confere(r.status === 200 && enviadosPara('5583911112222').some((w) => w.corpo.text?.body.includes('Angelina')), 'corretor envia mensagem pelo painel');
    r = await req('GET', `/api/contatos/${carla.id}`);
    confere(r.corpo.contato.precisa_corretor === 0, 'pendência de corretor resolvida após responder');
    r = await req('PATCH', `/api/contatos/${carla.id}`, { etapa: 'proposta' });
    confere(r.corpo.etapa === 'proposta', 'mover no funil pelo painel');
    r = await req('PATCH', `/api/contatos/${carla.id}`, { ia_ativa: true });
    confere(r.corpo.ia_ativa === 1, 'devolver conversa para a IA');

    console.log('\n6) Falha da IA');
    await enviarWebhook(webhookMsg('5583933334444', 'teste de erro'));
    await espera(1200);
    const fb = enviadosPara('5583933334444');
    confere(fb.length === 1 && fb[0].corpo.text.body.includes('corretor da Vision'), 'cliente recebe mensagem de emergência');
    confere(enviadosPara('5583988887777').some((w) => w.corpo.text?.body.includes('não conseguiu responder')), 'dona é avisada da falha');

    console.log('\n7) Simulador, modelos, ajustes e relatórios');
    r = await req('POST', '/api/simulador', { texto: 'Olá, tudo bem?' });
    confere(r.corpo.mensagens.length === 2 && r.corpo.mensagens[1].status === 'simulado', 'simulador responde sem usar o WhatsApp');
    r = await req('GET', '/api/conversas');
    confere(!r.corpo.some((c) => c.wa_id === 'simulador'), 'conversa de teste não aparece no inbox');
    r = await req('POST', '/api/modelos', { titulo: 'Teste', atalho: 'tt', texto: 'Olá {nome}' });
    confere(r.status === 200, 'criar modelo de mensagem');
    r = await req('PUT', '/api/ajustes', { nome_agente: 'Vic Vision' });
    confere(r.corpo.nome_agente === 'Vic Vision', 'salvar configurações');
    r = await req('GET', '/api/relatorios?dias=30');
    confere(r.corpo.novos === 2 && r.corpo.visitas === 1 && r.corpo.custoMesUsd > 0, 'relatórios com leads, visitas e custo da IA');
    console.log(`     custo simulado do mês: US$ ${r.corpo.custoMesUsd.toFixed(5)} · 1ª resposta média: ${r.corpo.respostaMediaSeg}s`);
    r = await req('GET', '/widget.js');
    confere(typeof r.corpo === 'string' && r.corpo.includes('"5583900000000"'), 'widget do site com o número');
    r = await req('GET', '/');
    confere(r.status === 200 && String(r.corpo).includes('Vision'), 'painel carrega');

    console.log('\n8) Follow-up automático e lembrete');
    process.env.DATA_DIR = DADOS; Object.assign(process.env, env);
    const db = require('../src/db');
    const automacoes = require('../src/automacoes');
    await enviarWebhook(webhookMsg('5583955556666', 'oi'));
    await espera(1000);
    const c = db.contatoPorWa('5583955556666');
    const h = (x) => new Date(Date.now() - x * 3600000).toISOString();
    db.atualizarContato(c.id, { ultima_msg_cliente_em: h(3.1), ultima_msg_enviada_em: h(3), nome: 'Bruno' });
    await automacoes.rodarFollowups();
    let fu = enviadosPara('5583955556666');
    confere(fu.at(-1)?.corpo.text?.body.startsWith('Oi, Bruno!'), 'follow-up 1 enviado depois de 2h sem resposta');
    db.atualizarContato(c.id, { ultima_msg_cliente_em: h(30), ultima_msg_enviada_em: h(25) });
    const n1 = enviadosPara('5583955556666').length;
    await automacoes.rodarFollowups();
    confere(enviadosPara('5583955556666').length === n1 && db.contato(c.id).followup_passo === 2, 'fora das 24h e sem modelo: pula (não quebra a regra do WhatsApp)');
    db.salvarAjuste('followups', [{ horas: 2, texto: 'x', modelo: '' }, { horas: 20, texto: 'y', modelo: '' }, { horas: 48, texto: '', modelo: 'retomar_contato' }]);
    db.atualizarContato(c.id, { ultima_msg_cliente_em: h(50), ultima_msg_enviada_em: h(49) });
    await automacoes.rodarFollowups();
    fu = enviadosPara('5583955556666').at(-1);
    confere(fu?.corpo.type === 'template' && fu.corpo.template.name === 'retomar_contato' && fu.corpo.template.components[0].parameters[0].text === 'Bruno', 'passo 3 usa o modelo aprovado com o nome');
    db.atualizarContato(c.id, { visita_em: new Date(Date.now() + 2 * 3600000).toISOString(), lembrete_enviado: 0, ultima_msg_cliente_em: h(1) });
    await automacoes.rodarLembretes();
    confere(enviadosPara('5583955556666').at(-1)?.corpo.text?.body.includes('lembrar da sua visita'), 'lembrete de visita enviado');
  } catch (e) {
    falhas++; console.error(e);
  } finally {
    app.kill();
    mock.close();
    console.log(`\nResultado: ${ok} ok, ${falhas} falha(s)`);
    if (falhas) console.log('\nLog do servidor:\n' + log);
    process.exit(falhas ? 1 : 0);
  }
})();
