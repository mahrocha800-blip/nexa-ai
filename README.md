# NEXA AI — Fase 1 + Hugging Face (Fase 2, MULTI-AI)

Plataforma de integração, comparação e uso de vários modelos de inteligência artificial. Dona: Mailza Rocha de Jesus (mahrocha800@gmail.com).

## Fase 1 — fundação + chat com integração real

- Página inicial, cadastro e login reais via Supabase Auth (projeto compartilhado `licita-facil-ia`).
- Chat funcional com Gemini (primário, `gemini-flash-latest`), Groq como reserva (`openai/gpt-oss-120b`, depois `openai/gpt-oss-20b`) e **Hugging Face como terceira opção** (`meta-llama/Meta-Llama-3.1-8B-Instruct`, rota mais barata) — ver "Hugging Face" abaixo.
- NEXA BRAIN v1: classificação da tarefa (pergunta, texto, código, ideia — automática por palavra-chave ou manual) e seleção manual do modelo (Automático, Gemini, Groq ou Hugging Face). A resposta informa qual provedor e modelo responderam, e isso fica salvo no histórico local.
- Verificação real do estado dos provedores em `GET /api/status` (lista os modelos com a chave, sem gastar cota de geração).
- Planos Free/Start/Pro/Business apenas informativos — **sem cobrança real**. Só o Free está ativo (10 perguntas/dia).
- Área administrativa básica.
- Segurança: login obrigatório para o chat (JWT do Supabase verificado no servidor), rate limiting por IP e por conta, chaves só no servidor.

## Hugging Face (Fase 2, MULTI-AI — primeira parte)

- **Integração:** Inference Providers, endpoint OpenAI-compatível `https://router.huggingface.co/v1/chat/completions` (doc oficial: `huggingface.co/docs/inference-providers`). Modelo `meta-llama/Meta-Llama-3.1-8B-Instruct` com a política `:cheapest` (o roteador escolhe o provedor mais barato para o modelo). Modelo confirmado na lista pública do roteador (`GET /v1/models`, 102 modelos) em 2026-12-06.
- **Ordem de tentativa no modo automático:** Gemini → Groq → Hugging Face. O Hugging Face é a última opção porque Gemini e Groq têm plano gratuito de verdade e o Hugging Face gasta créditos.
- **Token:** variável de ambiente `HF_TOKEN` (não há valor de token no código). Como criar: conta em `huggingface.co` → Settings → Access Tokens → criar token **fine-grained** com a permissão **"Make calls to Inference Providers"** → cadastrar como `HF_TOKEN` (Production) no projeto `nexa-ai` na Vercel e fazer redeploy.
- **⚠️ ATENÇÃO — Hugging Face não é gratuito na prática:** a página oficial de preços (`huggingface.co/docs/inference-providers/pricing`, consultada em 2026-12-06) diz que contas **gratuitas recebem "None" (nenhum) crédito mensal** de Inference Providers. Para gerar texto é preciso **comprar créditos** ou assinar o **PRO (US$ 9/mês, inclui US$ 2 de créditos/mês)**. Sem créditos, as chamadas devolvem HTTP 402 — e o código trata o 402 com mensagem clara ("não há créditos"), nunca simula resposta. **O token sozinho NÃO basta.** Versões antigas da documentação citavam US$ 0,10/mês para contas gratuitas; esse crédito foi removido no outono de 2026.
- **Status:** `GET /api/status` mostra o Hugging Face como "não configurado" sem o token, ou "conectado" com token válido — "conectado" confirma só que o token é válido, não que há créditos para gerar texto (a verificação lista modelos e não gasta cota de geração).

## Regras de honestidade

- Gemini, Groq e Hugging Face são os provedores integrados, com estado verificado de verdade. OpenAI, Anthropic, Mistral e Meta aparecem como **"em breve"**, sem fingir integração.
- Sem nenhuma chave de IA configurada, o chat responde 503 avisando que a IA não foi configurada — nunca inventa resposta nem simula IA.
- Nenhum dado fictício, preço inventado ou comparação sem fonte.

## Configuração pendente (a Mah precisa fazer)

1. **Cadastrar as chaves de IA** nas variáveis de ambiente do projeto `nexa-ai` na Vercel (Production):
   - `GEMINI_API_KEY` — chave gratuita do Google AI Studio.
   - `GROQ_API_KEY` — chave gratuita do Groq.
   - `HF_TOKEN` — token do Hugging Face (fine-grained, permissão "Make calls to Inference Providers"). **Atenção:** o token sozinho não basta — a conta gratuita do Hugging Face não inclui créditos de Inference Providers; sem créditos comprados ou PRO, o Hugging Face devolve 402 (ver seção "Hugging Face" acima).
   
   Sem nenhuma das três, o site carrega e o login funciona, mas o chat responde que a IA não foi configurada.
2. **Adicionar a URL do site** nas URLs de redirecionamento do Supabase (Authentication → URL Configuration), para o link de confirmação de e-mail voltar para o site da NEXA AI.
3. **Repositório GitHub e deploy automático** — ✅ feito em 2026-12-05: repositório `mahrocha800-blip/nexa-ai` (público) criado e ligado ao projeto Vercel `nexa-ai` (branch main, deploy automático a cada push).

## Arquitetura

- `index.html` — SPA (mobile-first, pt-BR, violeta escuro + ciano).
- `api/chat.js` — POST /api/chat (login obrigatório, limites, NEXA BRAIN v1).
- `api/status.js` — GET /api/status (estado real dos provedores).
- `api/_lib.js` — verificação do JWT do Supabase, rate limiting, fetch com retry, `gerarTextoIA()` (Gemini → Groq → Hugging Face), `verificarProvedor()`.
- `manifest.json`, `logo.jpg`, `icon-192.png`, `icon-512.png` — PWA básico (sem service worker na Fase 1). Logomarca enviada pela Mah.

## Desenvolvimento local

Site estático + Vercel Serverless Functions. Não há build: basta fazer deploy na Vercel. Para testar as APIs localmente, use `vercel dev` com as variáveis `GEMINI_API_KEY`, `GROQ_API_KEY` e `HF_TOKEN` definidas.

## Próximas fases (não implementadas)

- Fase 2 (em andamento): MULTI-AI completo — ✅ Hugging Face integrado como terceiro provedor; faltam VERIFY (comparação de respostas), MEMORY, OPTIMIZER.
- Fase 3: planos comerciais e pagamentos (só com autorização e testes).
- Fase 4: aplicativos móveis.
- Auditoria final antes de qualquer comercialização.
