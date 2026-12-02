# Vision Agente — IA no WhatsApp da Vision Imobiliária

Sistema próprio de atendimento com IA no WhatsApp, no estilo Kommo:

- **IA atendendo 24h** (Claude Haiku 5.5): responde dúvidas com base nos seus imóveis, qualifica o cliente, agenda visitas e passa o atendimento para um corretor quando precisa.
- **Inbox organizado**: todas as conversas num só lugar, com filtros (não lidas, precisa de corretor, quentes, IA atendendo).
- **Ficha do lead preenchida pela IA**: nome, objetivo (morar/investir), bairro, tipo, orçamento, pagamento, prazo e temperatura (frio/morno/quente).
- **Funil visual**: cards que você arrasta entre as etapas. A IA também move os leads sozinha.
- **Modelos de mensagem**: respostas rápidas com atalho (`/oi`, `/orc`...).
- **Follow-up automático** para quem parou de responder, e **lembrete de visita**.
- **Alertas no seu WhatsApp pessoal**: lead quente, visita agendada, cliente pedindo corretor ou falha da IA.
- **Relatórios**: leads por dia, por etapa e por origem (anúncio, site, direto), tempo da 1ª resposta e **quanto a IA custou no mês**.
- **Widget para o site**: botão flutuante que leva o visitante para o WhatsApp.
- **Simulador**: converse com a IA dentro do painel antes de ligar no WhatsApp de verdade.

Não precisa instalar nada além do **Node.js 22.13 ou superior**: o sistema não usa pacotes externos e o banco de dados (SQLite) já vem embutido.

---

## Visão geral da instalação

| Etapa | Onde | Tempo aproximado |
|---|---|---|
| 1. Conta da IA (chave de API) | platform.claude.com | 10 min |
| 2. Subir o código para o GitHub | github.com | 10 min |
| 3. Publicar o servidor | railway.com | 15 min |
| 4. Testar no simulador | seu painel | 10 min |
| 5. Conectar o WhatsApp oficial | developers.facebook.com | 1 h, mais a espera de aprovação da Meta |
| 6. Criar os modelos de mensagem | WhatsApp Manager | 15 min, mais a espera de aprovação |

---

## 1. Chave da IA (Claude API)

1. Acesse **platform.claude.com** e crie a conta. Ela é separada da sua assinatura do Claude.
2. Em **Billing**, cadastre um cartão internacional e coloque créditos (US$ 5 a 20 já dá para começar).
3. Em **Limits**, defina um limite de gasto mensal.
4. Em **API Keys**, crie uma chave chamada `agente-whatsapp-vision` e guarde. Ela aparece uma vez só.

> A chave é como uma senha: nunca mande por mensagem nem coloque no site.

## 2. Subir o código para o GitHub

1. Entre no GitHub e crie um repositório **privado** chamado `vision-agente-whatsapp`.
2. Clique em **uploading an existing file** e arraste **todo o conteúdo** desta pasta (as pastas `src`, `public`, `teste` e os arquivos `package.json`, `README.md`, `.env.example` e `.gitignore`).
3. **Não** suba nenhum arquivo `.env` com senhas.

## 3. Publicar no Railway (o servidor 24h)

1. Crie a conta em **railway.com** e entre com o GitHub.
2. Clique em **New Project → Deploy from GitHub repo** e escolha `vision-agente-whatsapp`.
3. Abra o serviço e vá em **Variables**. Cadastre as variáveis abaixo (veja o arquivo `.env.example`). Por enquanto, preencha só estas:

   | Variável | O que colocar |
   |---|---|
   | `PAINEL_SENHA` | a senha que você vai usar para entrar no painel |
   | `SESSAO_SEGREDO` | qualquer texto longo e aleatório |
   | `ANTHROPIC_API_KEY` | a chave do passo 1 |
   | `IA_MODELO` | `claude-haiku-5-5` |
   | `WHATSAPP_VERIFY_TOKEN` | invente uma palavra secreta (ex.: `vision-2026-xyz`) |
   | `WHATSAPP_NUMERO` | número da empresa só com dígitos, ex.: `5583999999999` |
   | `ALERTA_WHATSAPP` | seu WhatsApp pessoal, ex.: `5583988888888` |
   | `DATA_DIR` | `/data` |

4. **Muito importante, guarda o banco de dados:** clique com o botão direito no serviço → **Attach Volume** e use `/data` como *mount path*. Sem o volume, as conversas se perdem a cada atualização.
5. Vá em **Settings → Networking → Generate Domain**. Você vai receber um endereço como `https://vision-agente-production.up.railway.app`.
6. Abra esse endereço, entre com a sua senha e pronto: o painel já funciona.

## 4. Testar a IA no simulador

1. No painel, vá em **Configurações**.
2. Em **Base de imóveis**, preencha os empreendimentos da Vision: preço, metragem, bairro, condições e diferenciais. **A IA só fala o que estiver ali**, então quanto mais completo, melhor.
3. Revise as **Instruções** (tom de voz, o que perguntar, quando passar para o corretor) e clique em **Salvar configurações**.
4. No **Simulador**, converse como se fosse um cliente:
   - "Oi, vi o anúncio dos studios"
   - "Quero investir, tenho uns 400 mil"
   - "Posso visitar sábado às 10h?"
   - "Quero falar com um corretor"
5. Embaixo do simulador aparece o que a IA registrou na ficha. Ajuste as instruções até ficar do jeito que você quer.

## 5. Conectar o WhatsApp oficial (Cloud API da Meta)

> Use um número **só para isso**. Um número que já está no aplicativo WhatsApp precisa ser removido do app antes, ou você pode usar um chip novo.

1. Acesse **business.facebook.com** e confirme que a Vision tem um **Portfólio empresarial** (Business Manager). Se possível, faça a **verificação da empresa** (Configurações → Central de segurança). Isso libera mais conversas por dia.
2. Acesse **developers.facebook.com → Meus apps → Criar app**. Escolha o caso de uso de **WhatsApp** / conectar com clientes e vincule ao portfólio da Vision.
3. No app, abra **WhatsApp → Configuração da API**:
   - Adicione e verifique o **número da empresa** (por SMS ou ligação).
   - Copie o **Identificador do número de telefone** (Phone number ID) → variável `WHATSAPP_PHONE_NUMBER_ID`.
4. **Token permanente** (o token que aparece na tela dura só 24h):
   - business.facebook.com → **Configurações do negócio → Usuários → Usuários do sistema → Adicionar** (função Admin).
   - Em **Atribuir ativos**, dê acesso ao app e à conta do WhatsApp.
   - Clique em **Gerar token**, escolha o app, marque `whatsapp_business_messaging` e `whatsapp_business_management` e escolha validade "Nunca".
   - Copie → variável `WHATSAPP_TOKEN`.
5. **Chave secreta do app**: no app, em **Configurações do app → Básico → Chave secreta do app** → variável `WHATSAPP_APP_SECRET`. Ela garante que só a Meta consegue mandar avisos para o seu servidor.
6. **Webhook**: em **WhatsApp → Configuração**:
   - URL de callback: `https://SEU-ENDERECO.up.railway.app/webhook`
   - Token de verificação: o mesmo que você colocou em `WHATSAPP_VERIFY_TOKEN`
   - Clique em **Verificar e salvar** e depois **assine o campo `messages`**.
7. Deixe o app em modo **Publicado/Live** (no topo da página do app). Em modo de desenvolvimento, só números de teste conseguem conversar.
8. No Railway, confira se as variáveis novas foram salvas. O serviço reinicia sozinho. Depois, mande um "oi" de outro celular para o número da Vision: a mensagem tem que aparecer no painel e a IA responde em poucos segundos.

## 6. Modelos de mensagem (para falar depois de 24h)

Regra do WhatsApp: até **24h depois da última mensagem do cliente** você pode mandar qualquer texto. Depois disso, **só modelos aprovados pela Meta**. Crie estes em **WhatsApp Manager → Modelos de mensagem → Criar**, sempre em Português (BR):

| Nome | Categoria | Texto sugerido | Onde usar no painel |
|---|---|---|---|
| `alerta_lead` | Utilidade | `Alerta do agente Vision: {{1}}` | variável `ALERTA_MODELO` |
| `retomar_contato` | Marketing | `Oi {{1}}! Aqui é da Vision Imobiliária 😊 Ainda está procurando imóvel em João Pessoa? Separei algumas oportunidades que podem te interessar.` | Configurações → Follow-up, passo 3 |
| `lembrete_visita` | Utilidade | `Oi {{1}}! Lembrete da sua visita hoje às {{2}} com a Vision Imobiliária. Qualquer imprevisto é só responder aqui.` | Configurações → Lembrete de visita |

**Sobre os alertas para o seu WhatsApp pessoal:** sem o modelo `alerta_lead`, o alerta só chega se você tiver mandado uma mensagem para o número da Vision nas últimas 24h. Com o modelo aprovado, chega sempre. Os alertas também ficam registrados no histórico de cada lead no painel.

---

## Como usar no dia a dia

- **A IA atende sozinha.** Quando você ou um corretor responde pelo painel, **a IA pausa naquela conversa**. Para ela voltar, clique em **Devolver para IA**.
- **"Precisa de corretor"**: a IA marca quando o cliente pede uma pessoa, quer negociar ou faz uma reclamação. Você recebe um alerta.
- **Funil**: arraste os cards ou use o seletor dentro do card (no celular).
- **Modelos**: na conversa, digite `/` para ver as respostas rápidas.
- **Celular**: o painel funciona no navegador do celular. Dá para salvar na tela inicial (Compartilhar → Adicionar à tela de início).

### Widget do site

Em **Configurações → Widget**, copie o código e cole antes de `</body>` no site da Vision. Quem chega pelo widget aparece com origem **Site** nos relatórios. Quem chega por anúncio de clique para o WhatsApp aparece como **Anúncio: nome do anúncio**.

---

## Custos mensais (estimativa)

| Item | Custo |
|---|---|
| Railway | plano pago a partir de uns US$ 5 por mês (confira o valor atual no site) |
| IA (Haiku 5.5) | cerca de US$ 3 a 6 a cada 1.000 conversas (o painel mostra o valor real) |
| WhatsApp (Meta) | responder clientes dentro das 24h costuma ser gratuito. Modelos (marketing e utilidade) são cobrados por mensagem. Confira a tabela atual da Meta para o Brasil |

---

## O que ainda não está incluído (próximas fases)

- **Copilot** (perguntar ao painel em linguagem natural: "quais leads quentes estão parados?")
- **Disparo em massa** de campanhas, que exige modelos aprovados e contatos que aceitaram receber mensagens
- **Instagram Direct e e-mail** no mesmo inbox
- **Ouvir áudios**: hoje a IA pede com gentileza para o cliente escrever ou oferece um corretor
- **Vários usuários com logins separados** (hoje há uma senha única para a equipe)
- **Atendimento por ligação** com voz de IA

## Problemas comuns

| Sintoma | O que verificar |
|---|---|
| Mensagens não aparecem no painel | Webhook verificado e campo `messages` assinado? App em modo Live? |
| "Assinatura inválida" no log | `WHATSAPP_APP_SECRET` está igual à chave secreta do app? |
| IA não responde e aparece "⚠️ Sistema" | Créditos da Claude API e `ANTHROPIC_API_KEY` |
| Envio falha com erro 131047 ou parecido | Já se passaram 24h: use um modelo aprovado |
| Conversas sumiram depois de atualizar | Falta o **Volume** em `/data` e `DATA_DIR=/data` |
| O painel não aceita a senha | Confira `PAINEL_SENHA` no Railway. Após 5 tentativas erradas, o login bloqueia por 10 minutos |

## Para quem for mexer no código

```
src/server.js       rotas: webhook, painel, API
src/atendimento.js  recebe mensagens, agrupa e chama a IA
src/agente.js       prompt, ferramentas (ficha, funil, visita, transferência) e custo
src/automacoes.js   follow-up e lembretes (a cada minuto)
src/whatsapp.js     Cloud API: enviar texto, modelo, conferir assinatura
src/db.js           banco SQLite
src/padroes.js      instruções e configurações iniciais
public/             painel (HTML, CSS e JS puros) e widget
teste/              teste completo com WhatsApp e IA simulados: npm run teste
```

Para rodar no seu computador: instale o Node 22.13+, copie `.env.example` para `.env`, preencha e rode `npm start`. O painel abre em http://localhost:3000.
