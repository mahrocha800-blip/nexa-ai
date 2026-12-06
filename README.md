# NEXA AI — Fase 1

Plataforma de integração, comparação e uso de vários modelos de inteligência artificial. Dona: Mailza Rocha de Jesus (mahrocha800@gmail.com).

## Fase 1 — fundação + chat com integração real

- Página inicial, cadastro e login reais via Supabase Auth (projeto compartilhado `licita-facil-ia`).
- Chat funcional com Gemini (primário, `gemini-flash-latest`) e Groq como reserva (`openai/gpt-oss-120b`, depois `openai/gpt-oss-20b`).
- NEXA BRAIN v1: classificação da tarefa (pergunta, texto, código, ideia — automática por palavra-chave ou manual) e seleção manual do modelo (Automático, Gemini, Groq). A resposta informa qual provedor e modelo responderam, e isso fica salvo no histórico local.
- Verificação real do estado dos provedores em `GET /api/status` (lista de modelos, sem gastar cota de geração).
- Planos Free/Start/Pro/Business apenas informativos — **sem cobrança real**. Só o Free está ativo (10 perguntas/dia).
- Área administrativa básica.
- Segurança: login obrigatório para o chat (JWT do Supabase verificado no servidor), rate limiting por IP e por conta, chaves só no servidor.

## Regras de honestidade

- Só Gemini e Groq aparecem como conectados. OpenAI, Anthropic, Mistral e Meta aparecem como **"em breve"**, sem fingir integração.
- Sem nenhuma chave de IA configurada, o chat responde 503 avisando que a IA não foi configurada — nunca inventa resposta nem simula IA.
- Nenhum dado fictício, preço inventado ou comparação sem fonte.

## Configuração pendente (a Mah precisa fazer)

1. **Cadastrar as chaves de IA** nas variáveis de ambiente do projeto `nexa-ai` na Vercel (Production):
   - `GEMINI_API_KEY` — chave gratuita do Google AI Studio.
   - `GROQ_API_KEY` — chave gratuita do Groq.
   
   Sem elas, o site carrega e o login funciona, mas o chat responde que a IA não foi configurada.
2. **Adicionar a URL do site** nas URLs de redirecionamento do Supabase (Authentication → URL Configuration), para o link de confirmação de e-mail voltar para o site da NEXA AI.
3. **Repositório GitHub e deploy automático** — ✅ feito em 2026-12-05: repositório `mahrocha800-blip/nexa-ai` (público) criado e ligado ao projeto Vercel `nexa-ai` (branch main, deploy automático a cada push).

## Arquitetura

- `index.html` — SPA (mobile-first, pt-BR, violeta escuro + ciano).
- `api/chat.js` — POST /api/chat (login obrigatório, limites, NEXA BRAIN v1).
- `api/status.js` — GET /api/status (estado real dos provedores).
- `api/_lib.js` — verificação do JWT do Supabase, rate limiting, fetch com retry, `gerarTextoIA()` (Gemini + fallback Groq), `verificarProvedor()`.
- `manifest.json`, `logo.jpg`, `icon-192.png`, `icon-512.png` — PWA básico (sem service worker na Fase 1). Logomarca enviada pela Mah.

## Desenvolvimento local

Site estático + Vercel Serverless Functions. Não há build: basta fazer deploy na Vercel. Para testar as APIs localmente, use `vercel dev` com as variáveis `GEMINI_API_KEY` e `GROQ_API_KEY` definidas.

## Próximas fases (não implementadas)

- Fase 2: MULTI-AI completo, VERIFY (comparação de respostas), MEMORY, OPTIMIZER.
- Fase 3: planos comerciais e pagamentos (só com autorização e testes).
- Fase 4: aplicativos móveis.
- Auditoria final antes de qualquer comercialização.
