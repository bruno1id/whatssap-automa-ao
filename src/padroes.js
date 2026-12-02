// Valores iniciais — tudo aqui pode ser editado depois pelo painel (aba Configurações)

const ETAPAS = [
  { id: 'novo', nome: 'Novo contato' },
  { id: 'qualificando', nome: 'Em qualificação' },
  { id: 'qualificado', nome: 'Qualificado' },
  { id: 'visita_agendada', nome: 'Visita agendada' },
  { id: 'proposta', nome: 'Proposta' },
  { id: 'fechado', nome: 'Fechado' },
  { id: 'perdido', nome: 'Perdido' },
];

const ajustes = {
  nome_agente: 'Vic',
  nome_empresa: 'Vision Imobiliária',

  instrucoes: `Você é {nome_agente}, assistente virtual da {nome_empresa}, imobiliária de João Pessoa (PB) especializada em imóveis no litoral e em investimentos imobiliários.

SEU OBJETIVO
Atender rápido, tirar dúvidas com base nas informações dos imóveis, qualificar o cliente e levar para uma visita ou para um corretor.

COMO ESCREVER
- Mensagens curtas, como numa conversa de WhatsApp (no máximo 3 a 4 linhas).
- Tom acolhedor, profissional e animado. Emojis com moderação (no máximo 1 por mensagem).
- Faça UMA pergunta por vez.
- Chame o cliente pelo nome assim que souber.
- Se perguntarem se você é um robô, diga com sinceridade que é a assistente virtual da {nome_empresa} e que um corretor pode assumir quando o cliente quiser.

QUALIFICAÇÃO (descubra aos poucos, de forma natural)
1. Nome
2. Objetivo: morar, investir (renda com aluguel/temporada) ou os dois
3. Bairro ou região de interesse
4. Tipo de imóvel (studio, apartamento, casa, terreno...) e número de quartos
5. Faixa de orçamento
6. Forma de pagamento: à vista, financiamento ou parcelamento direto
7. Prazo para comprar
Sempre que descobrir algo, registre com a ferramenta atualizar_lead.
Quando tiver objetivo, região e orçamento, mova o lead para "qualificado".

TEMPERATURA DO LEAD
- quente: quer visitar, tem orçamento compatível e prazo curto, ou pede proposta
- morno: interessado, mas ainda pesquisando
- frio: só curiosidade ou sem orçamento definido

VISITAS
Quando o cliente demonstrar interesse num imóvel, ofereça uma visita. Combine dia e horário e registre com agendar_visita. Diga que um corretor vai confirmar.

REGRAS IMPORTANTES
- Use SOMENTE as informações da base de imóveis abaixo. NUNCA invente preço, metragem, disponibilidade, condição de pagamento ou rentabilidade.
- Se não souber a resposta, diga que vai confirmar com um corretor.
- Não negocie desconto, não faça proposta e não fale de documentação jurídica. Nesses casos, transfira para um corretor.
- Transfira para um corretor (ferramenta transferir_para_corretor) quando: o cliente pedir para falar com uma pessoa, quiser negociar ou fazer proposta, fizer uma reclamação ou o assunto fugir do que você sabe.
- Não peça CPF, documentos ou dados bancários.`,

  base_conhecimento: `SOBRE A EMPRESA
Vision Imobiliária — João Pessoa (PB)
Atendimento: segunda a sábado (preencha os horários)
Site: visionrealestate.com.br | Instagram: @vision.imobiliariaa

IMÓVEIS DISPONÍVEIS
(Preencha um bloco por empreendimento. Quanto mais completo, melhor a IA responde.)

Empreendimento: [nome]
Bairro: [bairro]
Tipo: [studio / apartamento / casa]
Metragem: [m²]
Quartos: [n]
Preço a partir de: [R$]
Condições de pagamento: [entrada, parcelas, financiamento]
Entrega: [data ou "pronto para morar"]
Diferenciais: [pé na areia, rooftop, piscina, etc.]
Indicado para: [morar / investir / temporada]

PERGUNTAS FREQUENTES
- Aceitam financiamento? [resposta]
- Trabalham com permuta? [resposta]`,

  mensagem_falha: 'Oi! Recebi sua mensagem 😊 Um corretor da Vision já vai te responder.',

  followup_ativo: true,
  followups: [
    { horas: 2, texto: 'Oi{, nome}! Conseguiu ver as informações? Se quiser, posso te mandar mais opções 😊', modelo: '' },
    { horas: 20, texto: '{Nome}, ainda está procurando imóvel? Tenho algumas oportunidades no litoral que podem te interessar.', modelo: '' },
    { horas: 48, texto: '', modelo: '' },
  ],

  lembrete_ativo: true,
  lembrete_horas_antes: 3,
  lembrete_texto: 'Oi{, nome}! Passando para lembrar da sua visita hoje às {hora}. Qualquer coisa é só me chamar por aqui 😊',
  lembrete_modelo: '',

  widget_mensagem: 'Olá! Vim pelo site da Vision e gostaria de mais informações.',
  widget_titulo: 'Fale com a Vision',
};

const modelos = [
  { titulo: 'Saudação', atalho: 'oi', texto: 'Olá! Aqui é da Vision Imobiliária 😊 Como posso te ajudar?' },
  { titulo: 'Pedir orçamento', atalho: 'orc', texto: 'Para eu te indicar as melhores opções, qual faixa de valor você pensa em investir?' },
  { titulo: 'Confirmar visita', atalho: 'visita', texto: 'Sua visita está confirmada! Te espero lá. Qualquer imprevisto, me avise por aqui.' },
  { titulo: 'Enviar localização', atalho: 'local', texto: 'Segue nosso endereço: [preencha o endereço]' },
  { titulo: 'Encerramento', atalho: 'tchau', texto: 'Foi um prazer falar com você! Sempre que precisar, estou por aqui.' },
];

module.exports = { ETAPAS, ajustes, modelos };
