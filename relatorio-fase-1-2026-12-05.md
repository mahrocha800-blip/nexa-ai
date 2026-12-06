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

---

## Adendo — Hugging Face como terceiro provedor (Fase 2, MULTI-AI — primeira parte)

- **Data:** 2026-12-06 (madrugada, America/Bahia). Pedido da Mah em 2026-12-05 23:22.
- **Implementado:** Hugging Face (Inference Providers) como terceiro provedor em `api/_lib.js` (`chamarHF`, `gerarTextoIA`, `verificarProvedor`), `api/chat.js` (modelo `huggingface` válido, tratamento do 402) e `api/status.js` (terceiro provedor com aviso sobre créditos). Frontend: opção "Hugging Face (Llama 3.1 8B)" na seleção de modelo, cartão do provedor na seção Provedores, aviso de créditos na seção Preços, pendência do `HF_TOKEN` no Admin e no rodapé. README atualizado.
- **Modelo escolhido:** `meta-llama/Meta-Llama-3.1-8B-Instruct` com a política `:cheapest` (o roteador escolhe o provedor mais barato para o modelo). Por quê: 8B (pequeno e barato em créditos), servido por vários provedores no roteador e bom para chat em português. Modelo confirmado na lista pública do roteador em 2026-12-06 (`GET https://router.huggingface.co/v1/models`, sem autenticação, 102 modelos — o `Meta-Llama-3.1-8B-Instruct` está na lista; o `Qwen/Qwen2.5-72B-Instruct` também está, mas é um modelo de 72B, mais caro em créditos).
- **Endpoint:** `https://router.huggingface.co/v1/chat/completions` (OpenAI-compatível, doc oficial `huggingface.co/docs/inference-providers`). Token: env var `HF_TOKEN` (fine-grained, permissão "Make calls to Inference Providers"). O endpoint antigo `api-inference.huggingface.co` está desativado — não usar.
- **Ordem de tentativa (automático):** Gemini → Groq → Hugging Face. O Hugging Face é a última opção porque Gemini e Groq têm plano gratuito de verdade e o Hugging Face gasta créditos (ver o achado abaixo).
- **NEXA BRAIN v1:** o Hugging Face entra nas opções de roteamento/seleção manual; a resposta informa "Respondido por Hugging Face · modelo meta-llama/Meta-Llama-3.1-8B-Instruct".

### ⚠️ Achado importante — Hugging Face NÃO é gratuito na prática (verificado na documentação oficial)
- A página oficial de preços do Hugging Face (`huggingface.co/docs/inference-providers/pricing`, consultada em 2026-12-06) diz: **contas gratuitas recebem "None" (nenhum) crédito mensal** de Inference Providers. Para usar, é preciso **comprar créditos** ou assinar o **PRO (US$ 9/mês, inclui US$ 2 de créditos/mês)**. Sem créditos, as chamadas devolvem **HTTP 402** ("Purchase pre-paid credits to continue using Inference Providers").
- **O token HF_TOKEN sozinho NÃO basta** para uma conta gratuita. Versões antigas da documentação (e guias de terceiros) citavam US$ 0,10/mês para contas gratuitas — esse crédito foi removido no outono de 2026, e a página oficial atual diz "None".
- **O que foi feito a respeito:** o código trata o 402 com mensagem clara no chat ("não há créditos... compre créditos ou assine o PRO"); o `/api/status` mostra o aviso de créditos no cartão do Hugging Face; o README, o site e este relatório registram o fato. O estado "conectado" do Hugging Face confirma só que o token é válido (a verificação lista modelos sem gastar cota) — não prova que há créditos para gerar texto.

### Testes realizados (Hugging Face)
| # | Teste | Resultado |
|---|-------|-----------|
| HF-1 | Sintaxe JS (`node --check` em `api/_lib.js`, `api/chat.js`, `api/status.js` e no script do `index.html`) | OK |
| HF-2 | `gerarTextoIA` sem nenhuma chave | `{ erro: "sem-chave" }` — caminho honesto preservado |
| HF-3 | `verificarProvedor("huggingface")` sem token | `{ configurado: false, conectado: false }` |
| HF-4 | `verificarProvedor("huggingface")` com token falso | `{ configurado: true, conectado: false }` — 401 real do roteador |
| HF-5 | `gerarTextoIA` com `modeloPreferido: "huggingface"` e token falso | `{ erro: "huggingface", status: 401 }` — 401 real (`{"error":"Invalid username or password."}` confirmado por curl direto ao roteador); nada simulado |
| HF-6 | `gerarTextoIA` automático com só o HF falso | `{ erro: "todas-falharam" }` — cadeia Gemini → Groq → HF percorrida |

**Não testado (depende do token + créditos):** resposta real do Hugging Face (Llama 3.1 8B) e o caminho do 402 com uma conta real sem créditos. Assim que a Mah cadastrar o `HF_TOKEN` na Vercel: login → chat com modelo "Hugging Face" → resposta com o selo "Respondido por Hugging Face · modelo meta-llama/Meta-Llama-3.1-8B-Instruct". Se a conta não tiver créditos, o esperado é a mensagem de "não há créditos" (402), não uma resposta inventada.

### Pendência (para a Mah)
1. **Criar o token do Hugging Face** (conta em `huggingface.co` → Settings → Access Tokens → token fine-grained com "Make calls to Inference Providers") e **cadastrá-lo como `HF_TOKEN`** nas variáveis de ambiente do projeto `nexa-ai` na Vercel (Production) + redeploy.
2. **Decidir sobre os créditos:** com conta gratuita, o Hugging Face só responde depois de comprar créditos ou assinar o PRO (US$ 9/mês). Sem isso, o provedor fica "conectado" no status, mas o chat explica a falta de créditos quando ele é acionado — e o modo automático continua usando Gemini e Groq (gratuitos) primeiro.
