# NEXA AI — Relatório da Fase 1 (fundação + chat com integração real)

- **Data:** 2026-12-05 (noite, America/Bahia)
- **Dona:** Mailza Rocha de Jesus (mahrocha800@gmail.com)
- **Site no ar:** https://nexa-ai-rai-c8f0.vercel.app/
- **Projeto Vercel:** `nexa-ai`, id `prj_oc7C2e5tCViVkPbP3ePa9g51ZMAh`, time Rai (`team_frMO350V8ETcgsPTnOKjoP2K`), deploy de produção `dpl_6F7DSSaFDBNCe2dqLeeub77j9Xuj` — estado READY
- **Repositório GitHub:** `mahrocha800-blip/nexa-ai` — **AINDA NÃO CRIADO** (ver "Pendências"). Código-fonte local em `~/workspace/nexa-ai/` (index.html, api/chat.js, api/status.js, api/_lib.js, manifest.json, icon.svg, README.md).
- **Orçamento:** R$ 0. Nada pago, nada contratado.

## O que foi construído

### Site (mobile-first, pt-BR, identidade própria)
- Design violeta escuro (`#14092b` / `#1d1038`) com ciano (`#22d3ee`) de destaque — diferente do azul-marinho do Licita Fácil IA.
- Seções: **Início** (o que é a NEXA AI, como funciona, próximas fases), **Chat**, **Provedores**, **Planos** (Free/Start/Pro/Business), **Admin** (básico) e **Minha conta**.
- PWA básico: `manifest.json` + `icon.svg` (sem service worker na Fase 1).

### Cadastro e login reais (Supabase Auth)
- Mesmo projeto Supabase do Licita Fácil IA e do RH DIGITAL (`licita-facil-ia`, https://ldgmirpnmsnezuepnibw.supabase.co), via REST — cadastro, login com senha, "Esqueci minha senha", botão "Entrar com o Google" e leitura do retorno do link de confirmação (`#access_token=...`).
- Sessão guardada em `localStorage`; refresh automático do token.

### Chat com integração REAL (nada simulado)
- Backend em Vercel Serverless Functions: `api/chat.js` + `api/status.js` + `api/_lib.js` (mesmo padrão do Licita Fácil IA).
- Provedores: **Google Gemini** (primário, `gemini-flash-latest`) e **Groq** como reserva (`openai/gpt-oss-120b`, depois `openai/gpt-oss-20b`). O `llama-3.3-70b-versatile` NÃO é usado (só Enterprise no plano gratuito da Groq).
- As chaves são lidas de `process.env.GEMINI_API_KEY` e `process.env.GROQ_API_KEY`. **Nenhum valor de chave está no código.**
- Sem nenhuma chave configurada, o chat responde **503** avisando que a IA não foi configurada — nunca inventa resposta nem simula IA.

### NEXA BRAIN v1 (simples e honesto)
- Classificação da tarefa: pergunta, texto, código ou ideia — o usuário escolhe ou deixa no automático (palavra-chave).
- Seleção manual do modelo: Automático, Gemini ou Groq.
- Cada resposta informa **qual provedor e qual modelo responderam de verdade** e a tarefa classificada; isso aparece no chat e fica salvo no histórico local (`localStorage`, por usuário, até 50 mensagens).

### Honestidade no site
- Só Gemini e Groq aparecem como conectados, com o estado verificado de verdade pelo servidor (`GET /api/status` — lista os modelos com a chave, sem gastar cota de geração).
- OpenAI, Anthropic, Mistral e Meta aparecem marcados como **"em breve"**, sem fingir integração.
- Preços: nenhum valor inventado. O site diz que o uso é dentro das cotas gratuitas dos provedores e manda consultar a tabela oficial. Planos Start/Pro/Business: "preço a definir", sem cobrança real.

### Segurança básica (Fase 1)
- Login obrigatório para o chat: o JWT do Supabase é verificado no servidor (assinatura ES256 no JWKS, emissor, audiência, validade).
- Rate limiting: 20 perguntas/hora por IP + quota do plano Free de **10 perguntas/dia por conta** (429 educado ao atingir).
- Chaves só no servidor; nada de segredo no frontend (só a chave anon pública do Supabase, como no Licita e no RH DIGITAL).

## Testes realizados (com evidências)

Todos os testes foram feitos contra o site no ar (https://nexa-ai-rai-c8f0.vercel.app/), em 2026-12-05 22:27–22:45 (America/Bahia).

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | Sintaxe JS (`node --check` em `api/_lib.js`, `api/chat.js`, `api/status.js` e no script do `index.html`) | OK |
| 2 | `GET /` | **200**, 31.040 bytes, contém "NEXA AI" |
| 3 | `GET /manifest.json` e `GET /icon.svg` | **200** / **200** |
| 4 | `GET /api/status` | **200** — `{"provedores":[{"id":"gemini","estado":"não configurado"},{"id":"groq","estado":"não configurado"}]}` (honesto: chaves ainda não cadastradas) |
| 5 | `POST /api/chat` sem login | **401** `{"error":"Faça login para usar o chat da NEXA AI."}` |
| 6 | `POST /api/chat` com token inválido | **401** |
| 7 | `GET /api/chat` (método errado) | **405** `{"error":"Método não permitido."}` |
| 8 | Cadastro real via Supabase (conta de teste `mahrocha800+nexa-teste@gmail.com`, id `c6f0c211-2d4e-4b31-bd48-ba745e6e55b6`) | OK — `confirmation_sent_at: 2026-12-06T01:32:21Z` |
| 9 | Confirmação de e-mail pelo link enviado | OK — HTTP **200** ao abrir o link de verificação |
| 10 | Login com senha (grant `password`) | OK — access token emitido para a conta de teste |
| 11 | `POST /api/chat` logado, antes da correção do JWT | **401** (bug encontrado — ver "Falhas corrigidas") |
| 12 | `POST /api/chat` logado, após a correção | **503** `{"error":"A inteligência artificial ainda não foi configurada nesta plataforma. A chave da IA (Gemini ou Groq) precisa ser cadastrada nas variáveis de ambiente do projeto na Vercel. Nenhuma resposta foi gerada.","chaveNaoConfigurada":true}` — caminho honesto de chave ausente, com usuário real logado |
| 13 | `POST /api/chat` logado, mensagem vazia | **400** `{"error":"Digite uma mensagem válida de até 4.000 caracteres."}` |
| 14 | `POST /api/chat` com JWT forjado (assinado com chave própria) | **401** — token forjado recusado |
| 15 | Quota do plano Free: 10 chamadas válidas seguidas + 11ª | 10× **503** e 11ª **429** `{"error":"Você atingiu o limite do plano Free: 10 perguntas por dia. O limite renova amanhã.","retryAfterSegundos":86289}` |

**Não testado (depende das chaves):** resposta real da IA (Gemini/Groq) — impossível sem `GEMINI_API_KEY`/`GROQ_API_KEY` cadastradas. Assim que a Mah cadastrar as chaves, o teste é: login → pergunta no chat → resposta com o selo "Respondido por Gemini/Groq · modelo ... · tarefa: ...".

**Não testado:** login com Google no site (o botão existe; o provedor Google precisa estar habilitado no Supabase — mesma pendência do RH DIGITAL) e confirmação visual do site no celular da Mah (só verificado por HTTP/código).

## Falhas encontradas e corrigidas

### 1. Bug na verificação ES256 do JWT (GRAVE, corrigido na Fase 1)
- **Sintoma:** `POST /api/chat` com um token válido do Supabase retornava 401 (teste 11).
- **Causa:** assinaturas ES256 de JWT são R||S crus (64 bytes), mas o `crypto.createVerify` do Node espera assinatura ECDSA em formato **DER**. Sem a conversão, **todos os tokens válidos eram recusados**. Reproduzido localmente: `assinatura valida: false` sem conversão, `true` com conversão.
- **Correção:** função `assinaturaParaDer()` em `api/_lib.js` (conversão R||S → DER) + redeploy (`dpl_6F7DSSaFDBNCe2dqLeeub77j9Xuj`). Testes 12–15 confirmam o funcionamento.
- **Alerta para o Licita Fácil IA:** o `api/_lib.js` do Licita tem o **mesmo código sem a conversão DER** (`Buffer.from(partes[2], "base64url")` direto no `verify`). É provável que a verificação de JWT no servidor do Licita também recuse todos os tokens válidos — o teste end-to-end do Licita nunca foi concluído (ficou bloqueado pela confirmação de e-mail) e o fluxo foi validado só localmente com JWKS mockado. **Recomendo auditar/corrigir o Licita separadamente, com autorização da Mah. Não mexi no Licita nesta fase.**

### 2. Erro de sintaxe no `_lib.js` (corrigido antes do deploy)
- `export const GROQ_MODELOS = GROQ_MODELOS;` (identificador já declarado). Corrigido removendo a linha duplicada; `node --check` passou.

### 3. Proteção SSO da Vercel bloqueava o site público
- O projeto foi criado com SSO Protection habilitada (302 no acesso). Desabilitada via `update_project` (`ssoProtection: null`) — site agora responde 200 sem login, como o RH DIGITAL.

### 4. E-mail de confirmação do Supabase com problema (aprendizado)
- A primeira conta de teste (`nexa.teste.20261205@gmail.com`) nunca recebeu o e-mail: o endereço não existe e a mensagem **voltou (bounce)**. O Supabase enviou um alerta para a Mah: *"Email Sending Privileges for ldgmirpnmsnezuepnibw at risk due to Bounce Backs"* (06/12 01:30 UTC). A segunda conta de teste usou `mahrocha800+nexa-teste@gmail.com` (endereço real, com `+`) e o e-mail chegou normalmente. **Não criar contas de teste com e-mails inexistentes** — isso põe em risco o envio de e-mails do projeto inteiro. A conta de teste 1 ficou sem confirmar (sem dados, inofensiva).
- O link de confirmação redireciona para `https://rh-digital-rai-c8f0.vercel.app/` (Site URL do projeto Supabase) — ver pendência 3 abaixo.

## Pendências (para a Mah / próxima fase)

1. **Cadastrar as chaves de IA** no projeto Vercel `nexa-ai` (Settings → Environment Variables, Production): `GEMINI_API_KEY` (Google AI Studio, gratuita) e `GROQ_API_KEY` (console Groq, gratuita). **Sem elas, o chat responde que a IA não foi configurada.** Depois de cadastrar, fazer redeploy e testar uma pergunta real.
2. **Criar o repositório GitHub `mahrocha800-blip/nexa-ai` (público)** — a criação pela API do GitHub falhou com `403 Resource not accessible by integration` (a integração do GitHub não tem permissão para criar repositórios; o mesmo aconteceu com o RH DIGITAL, que foi criado pelo navegador). Criar pelo site do GitHub e depois subir o código de `~/workspace/nexa-ai/` (7 arquivos) e ligar o projeto Vercel ao repositório para o deploy automático (a instalação do app da Vercel no GitHub também precisa incluir o novo repositório, como foi feito com o `rh-digital`).
3. **Adicionar a URL do site nas Redirect URLs do Supabase** (Authentication → URL Configuration): `https://nexa-ai-rai-c8f0.vercel.app/` e `https://nexa-ai-rai-c8f0.vercel.app/**` — hoje o link de confirmação de e-mail redireciona para o site do RH DIGITAL.
4. **Habilitar o provedor Google no Supabase** (mesma pendência do RH DIGITAL — precisa de Client ID/Secret do Google Cloud) para o botão "Entrar com o Google" funcionar.
5. **Testar a resposta real da IA** após o item 1 (Gemini primário + fallback Groq).
6. **Contas de teste criadas** (caixa de entrada da Mah): `mahrocha800+nexa-teste@gmail.com` (confirmada, usada nos testes; senha aleatória descartada após os testes) e `nexa.teste.20261205@gmail.com` (não confirmada — e-mail inexistente, sem dados). Podem ser apagadas no painel do Supabase quando quiser.

## Arquivos entregues

- `~/workspace/nexa-ai/index.html` — SPA (31 KB)
- `~/workspace/nexa-ai/api/_lib.js` — base (JWT, limites, IA com fallback, verificação de provedor)
- `~/workspace/nexa-ai/api/chat.js` — chat + NEXA BRAIN v1
- `~/workspace/nexa-ai/api/status.js` — estado real dos provedores
- `~/workspace/nexa-ai/manifest.json`, `~/workspace/nexa-ai/icon.svg`, `~/workspace/nexa-ai/README.md`
- Este relatório: `~/workspace/nexa-ai/relatorio-fase-1-2026-12-05.md`

## Veredito da Fase 1

**Fase 1 entregue e testada no que é testável sem as chaves de IA.** Fundação, login real, chat com proteção e honestidade, NEXA BRAIN v1 e verificação real de provedores funcionam. O chat só vai responder de verdade depois que a Mah cadastrar as chaves (pendência 1). **Não está pronto para comercialização** — faltam as Fases 2–4 e a auditoria final, conforme a ordem oficial.
