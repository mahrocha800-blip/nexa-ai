# NEXA AI — Relatório da Fase 2 (MULTI-AI, VERIFY, MEMORY, OPTIMIZER)

- **Data:** 2026-12-06 (manhã, America/Bahia)
- **Dona:** Mailza Rocha de Jesus (mahrocha800@gmail.com)
- **Site no ar:** https://nexa-ai-rai-c8f0.vercel.app/
- **Projeto Vercel:** `nexa-ai`, time Rai — deploy de produção `dpl_AttZTsyCsL3zog6ossubhEJjxEgf` — estado READY
- **Repositório GitHub:** `mahrocha800-blip/nexa-ai`, branch `main` — commits `744cad4b` ("NEXA AI Fase 2: MULTI-AI, VERIFY, MEMORY, OPTIMIZER") e `2c7c70dc` ("NEXA AI Fase 2: Gemini pelo endpoint oficial compatível com OpenAI (o :generateContent travou nos testes)")
- **Orçamento:** R$ 0. Nada pago, nada contratado, nenhuma cobrança real ativada.

## O que foi feito em cada módulo

### 1. MULTI-AI completo
- Seleção manual de provedor (Gemini / Groq / Hugging Face) e modo automático com a cadeia de fallback Gemini → Groq → Hugging Face, já existente e mantida.
- Cada resposta informa o provedor e o modelo reais que responderam (ex.: "Respondido por Groq · modelo openai/gpt-oss-120b").
- `/api/status` mostra o estado real dos 3 provedores (verificação de verdade no servidor). O site mostra no chat quais provedores estão conectados agora e quais estão indisponíveis, e a opção do Hugging Face no seletor avisa que a conta gratuita não tem créditos.
- Hugging Face mantido como está: sem `HF_TOKEN` cadastrado, aparece como "não configurado", com o aviso honesto de 402/sem créditos. Nenhum gasto, nenhuma assinatura.
- **Correção feita durante os testes (ver "Falhas encontradas"):** a chamada à Gemini foi mudada do endpoint nativo `:generateContent` para o endpoint oficial do Google compatível com OpenAI (`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, mesma chave do AI Studio, mesmo modelo `gemini-flash-latest`, mesma cota gratuita). Motivo: o endpoint nativo travou em todas as tentativas de teste contra o site no ar.

### 2. VERIFY (comparação e avaliação)
- Novo endpoint `POST /api/verify` (`api/verify.js`): envia a mesma pergunta a 2 ou mais provedores em paralelo (chamadas reais) e devolve as respostas lado a lado.
- Avaliação honesta por critérios simples e explícitos, medidos de verdade: se o provedor respondeu (com o motivo real da falha), tempo de resposta em ms, tamanho da resposta (palavras e caracteres), aderência lexical à pergunta (quantas palavras relevantes da pergunta aparecem na resposta) e tokens estimados. O método da avaliação é explicado na resposta e no site: **não é uma nota de qualidade dada por outra IA** — quem compara e decide é o usuário.
- Login obrigatório (mesma verificação JWT de `api/_lib.js`). Quota do plano Free respeitada: cada provedor consultado consome 1 pergunta da quota diária de 10 (uma comparação com 3 provedores consome 3; se a quota não cobre todos, a verificação é recusada com 429 antes de gastar qualquer cota da IA). Provedor que falha ou não está configurado aparece no resultado com o erro real — nunca com resposta inventada.
- Seção "Comparar" no site: pergunta única, escolha de modelos, respostas lado a lado com as medidas e a tabela de avaliação.

### 3. MEMORY (memória controlada pelo usuário)
- Seção "Memória" no site: o usuário escreve fatos/preferências (até 10 itens, 200 caracteres cada), vê a lista, apaga item por item ou tudo, e liga/desliga o uso da memória no chat.
- Quando ligada, os itens são incluídos como contexto real nas chamadas de chat (o servidor recebe os itens no campo `memoria` de `POST /api/chat`, no máximo 10 itens, e responde informando `memoriaUsada` e quantos itens foram usados). O teste comprovou o uso real: com a memória "loja de e-books em Macaúbas-BA", o chat respondeu usando esse fato.
- Armazenamento em `localStorage`, só neste navegador/dispositivo, com aviso honesto no site de que não há sincronização em nuvem. Nada de memória implícita ou automática: só o que o usuário escreveu, só quando ele liga.

### 4. OPTIMIZER (custo/tokens)
- Estimativa honesta de tokens por pergunta/resposta (~4 caracteres por token, declarada como estimativa em toda parte — não é a contagem exata do provedor). As respostas de `POST /api/chat` e `POST /api/verify` trazem `tokensEstimados` (pergunta, resposta, total).
- Registro local do uso do dia (neste navegador): perguntas e tokens estimados por provedor, visível no chat ("Uso hoje: ...") e na seção "Uso" do site, com tabela por provedor.
- Sugestão do provedor gratuito disponível mais econômico, baseada no `/api/status` real: modo Automático com Gemini primeiro (gratuito), Groq como reserva; o Hugging Face nunca é sugerido como gratuito, porque a conta gratuita dele não inclui créditos.
- Sem nenhum preço inventado em R$ ou US$: o site diz que o uso é dentro das cotas gratuitas e remete às tabelas oficiais.

### Outras mudanças
- Cabeçalho e rodapé: "FASE 2". Seção "Como usar" atualizada (passos 7–9: Comparar, Memória, Uso). Planos: o Free agora inclui VERIFY, MEMORY e OPTIMIZER como ativos. Admin: pendências atualizadas (chaves Gemini/Groq cadastradas e conectadas; HF sem token por decisão da Mah; e-mail 429 em reteste).
- README atualizado com a Fase 2, a arquitetura nova e o estado da configuração.

## Testes realizados (contra o site no ar)

Conta de teste usada: `mahrocha800+nexa-fase2@gmail.com` (criada nesta fase, id `e4f6bca4-a4f8-4666-bf0b-cd6af547fff4`, confirmada por e-mail). Horários em America/Bahia.

| # | Teste | Resultado |
|---|-------|-----------|
| 1 | Sintaxe JS (`node --check` em `api/_lib.js`, `api/chat.js`, `api/status.js`, `api/verify.js` e no script do `index.html`) | OK |
| 2 | Testes locais de lógica (`estimarTokens`, `medirAderencia`, `gerarParaProvedor`/`gerarTextoIA` sem chaves) | OK — estimativa 26 caracteres → 7 tokens; aderência 2/2 palavras; sem chaves → `{ erro: "sem-chave" }` |
| 3 | `GET /` | **200**, 54.884 bytes, contém "FASE 2" e as seções `comparar`, `memoria`, `uso` e a chamada a `api/verify` |
| 4 | `GET /api/status` | **200** — gemini "conectado", groq "conectado", huggingface "não configurado" + aviso de créditos |
| 5 | `GET /api/verify` (método errado) | **405** `{"error":"Método não permitido."}` |
| 6 | `POST /api/chat` sem login | **401** `{"error":"Faça login para usar o chat da NEXA AI."}` |
| 7 | `POST /api/verify` sem login | **401** `{"error":"Faça login para usar o VERIFY da NEXA AI."}` |
| 8 | `POST /api/chat` com JWT forjado (kid real, chave própria) | **401** |
| 9 | `POST /api/verify` com JWT forjado | **401** |
| 10 | **Reteste do e-mail (pendência conhecida)** — cadastro `mahrocha800+nexa-fase2@gmail.com` | **429 RESOLVIDO.** 1ª tentativa 10:04:13: timeout de rede (30 s, sem resposta; login depois disse "Invalid login credentials" e nenhum e-mail chegou — o cadastro não se completou). 2ª tentativa 10:07:01: **200**, `confirmation_sent_at: 2026-12-06T13:07:14Z`; e-mail de confirmação recebido no Gmail às 13:07:16 UTC |
| 11 | Confirmação do e-mail pelo `token_hash` (`POST /auth/v1/verify`, `type: signup`) | **200** — sessão válida emitida. Observado: o link de confirmação **ainda redireciona para `https://rh-digital-rai-c8f0.vercel.app/`** (pendência conhecida das Redirect URLs do Supabase, não resolvida) |
| 12 | `POST /api/chat` logado, modo automático, pergunta real ("Qual é a capital da Bahia?") | **200** em 52,2 s — provedor **groq**, modelo `openai/gpt-oss-120b`, resposta real: "A capital da Bahia é Salvador." Tokens estimados: 21 |
| 13 | `POST /api/chat` logado, `modelo: gemini` (endpoint nativo) | **502** após 36,9 s — "Não foi possível consultar a inteligência artificial." (ver "Falhas") |
| 14 | `POST /api/chat` logado, `modelo: gemini` (endpoint nativo, retry) | Sem resposta em 58 s (timeout do cliente) |
| 15 | `POST /api/chat` logado, `modelo: groq` | **200** em 16,1 s — "Olá!", tokens estimados 8 |
| 16 | `POST /api/chat` logado, `modelo: gemini` (endpoint compatível com OpenAI, após a correção) | Sem resposta em 58 s (timeout do cliente) |
| 17 | `POST /api/verify` logado, `[gemini, groq]`, pergunta real | **200** em 29,4 s — groq respondeu em 236 ms ("A capital da Bahia é Salvador.", aderência 0,5); gemini **falhou: "O provedor respondeu com erro HTTP 503"** (7.791 ms). Avaliação: 1 de 2 respondeu; mais rápido/completo/maior aderência: groq. Uso: 2 perguntas consumidas, ~34 tokens |
| 18 | `POST /api/chat` logado, `modelo: groq`, com `memoria` (2 itens: loja de e-books em Macaúbas-BA; respostas curtas) | **200** em 10,5 s — `memoriaUsada: true`, `itensMemoria: 2`; resposta usou a memória de verdade: "Seu negócio é uma loja de e-books e fica em Macaúbas, no estado da Bahia." Tokens estimados: 29 |
| 19 | `POST /api/verify` logado, `[groq, huggingface]` | **200** em 54,4 s (1ª tentativa travou na rede, sem resposta; retry OK) — groq respondeu em 315 ms (resposta real sobre licitação); huggingface: "Provedor não configurado no servidor (falta a chave)." Uso: 1 pergunta consumida, ~73 tokens |
| 20 | `POST /api/chat` logado, mensagem vazia | **400** "Digite uma mensagem válida de até 4.000 caracteres." |
| 21 | `POST /api/verify` logado, só 1 provedor | **400** "Escolha pelo menos 2 provedores para comparar." |
| 22 | `POST /api/chat` logado após 10+ perguntas na conta (esperado 429) | **200** — a quota **não** bloqueou (ver "Falhas") |
| 23 | Código no GitHub = código local = código publicado | ✅ Idêntico: SHA-1 (blob) iguais no GitHub e no disco para `api/_lib.js`, `api/chat.js`, `api/verify.js`, `index.html` e `README.md` (commit `2c7c70dc`); SHA-256 do `index.html` publicado = local (`9b5bc635…`) |
| 24 | Deploys da Vercel | ✅ `dpl_9xtr3vhUuBVYzLezQPhiFKw6HXAL` (commit `744cad4b`, Fase 2) READY; `dpl_AttZTsyCsL3zog6ossubhEJjxEgf` (commit `2c7c70dc`, correção Gemini) READY, produção |

**Não testado (sem navegador nesta execução):** a interface no navegador — salvar/listar/apagar itens de memória pela tela, ligar/desligar a memória, a tabela de uso na seção "Uso" e o comparador lado a lado. A lógica foi testada pela API (testes 18, 19) e o código foi lido; falta o teste visual no celular/computador da Mah.

## Falhas encontradas e corrigidas

### 1. Gemini não gera respostas no site no ar (GRAVE, parcialmente corrigido — ver "Pendências")
- **Sintoma:** `POST /api/chat` com `modelo: gemini` nunca devolveu uma resposta da Gemini em 4 tentativas: 2 vezes o endpoint nativo `:generateContent` esgotou o tempo (2 tentativas de 20 s cada → 502 após ~37 s; 1 vez sem resposta em 58 s) e 1 vez o endpoint compatível com OpenAI não respondeu em 58 s. No VERIFY, a Gemini devolveu **HTTP 503** em 7,8 s.
- **O que NÃO é o problema:** o modelo `gemini-flash-latest` existe e é um alias válido da v1beta (confirmado na documentação e em guias); a chave é válida — a lista de modelos (`GET /v1beta/models`) com a mesma chave responde rápido e o `/api/status` mostra "conectado". O endpoint e o formato da requisição estão certos.
- **Correção aplicada:** a chamada à Gemini passou a usar o endpoint oficial do Google compatível com OpenAI (`/v1beta/openai/chat/completions`, mesma chave, mesmo modelo). Commit `2c7c70dc`, deploy READY.
- **Resultado da correção:** a Gemini **continua sem responder** — no VERIFY, o endpoint compatível devolveu 503 rápido. Ou seja, o problema não era o caminho (`:generateContent` x compatível): a geração da Gemini não está funcionando a partir da função da Vercel neste momento (503 pode ser sobrecarga temporária do modelo, ou algo na chave/projeto).
- **O que continua funcionando:** o modo automático cai para a Groq e responde (teste 12: 52 s no pior caso, porque a Gemini queima ~40 s antes do fallback). A Groq responde sempre (testes 12, 15, 18, 19). Nenhuma resposta é inventada: quando a Gemini falha, o erro real aparece.
- **Atenção:** o `/api/status` mostra a Gemini como "conectado" porque a verificação lista modelos com a chave — isso prova que a chave é válida, **não** que a geração funciona. O site e este relatório deixam isso registrado.

### 2. Quota do plano Free (10/dia) não é confiável entre instâncias (limitação conhecida, NÃO corrigida)
- **Sintoma:** depois de mais de 10 perguntas feitas pela conta de teste no dia, um novo `POST /api/chat` logado devolveu **200** em vez do 429 esperado (teste 22).
- **Causa provável:** a quota vive num `Map` em memória de cada instância serverless da Vercel (limitação já apontada na auditoria da Fase 1, item 5). Pedidos que caem em instâncias diferentes não somam no mesmo contador. Além disso, algumas requisições que travaram na rede do teste podem nem ter chegado ao servidor.
- **Impacto agora:** baixo — plano Free, sem cobrança, sem prejuízo financeiro. **Antes de vender, é obrigatório** guardar a quota num armazenamento compartilhado (ex.: tabela no Supabase).

### 3. Lentidão / instabilidade de rede nos testes
- Várias requisições a partir desta máquina travaram (POSTs para a Vercel, para o Supabase e até para um POST de controle): 30–58 s sem resposta, com retry funcionando depois. Os tempos de resposta do site no ar também variam muito (5 s a 54 s), em parte por cold start da função serverless e em parte pela Gemini queimar os timeouts antes do fallback para a Groq.
- O push do commit `744cad4b` foi interrompido por um reinício do serviço no meio do envio; verificado que nada havia sido commitado (head continuava `82cc0ce5`) e o push foi refeito com sucesso.

### 4. Recuperação de senha da conta de teste antiga não funcionou
- A conta `mahrocha800+nexa-teste@gmail.com` (Fase 1) ficou com a senha descartada. Duas tentativas de recuperação (`POST /auth/v1/recover`) travaram (40 s e 55 s) e **nenhum e-mail de recuperação chegou** no Gmail. Não insisti com novas tentativas, para não disparar e-mails repetidos. A conta antiga continua sem senha conhecida — os testes da Fase 2 usaram a conta nova `mahrocha800+nexa-fase2@gmail.com`.

## Pendências

| # | Pendência | Status |
|---|-----------|--------|
| 1 | **Gemini não gera respostas no ar** (503 no endpoint compatível; timeout no nativo) — retestar depois; se persistir, verificar a chave/projeto no Google AI Studio com a Mah (cota, restrições da chave) ou trocar o modelo por um ID fixo da lista de modelos da chave | 🔴 Aberta — a Groq cobre o chat por enquanto, mas o MULTI-AI fica com 1 provedor útil |
| 2 | Quota do plano Free por instância (não é global) — migrar para armazenamento compartilhado antes de vender | 🟡 Aberta (limitação conhecida desde a Fase 1) |
| 3 | Link de confirmação de e-mail redireciona para o site do RH DIGITAL — adicionar a URL da NEXA AI nas Redirect URLs do Supabase | 🟡 Aberta |
| 4 | Latência alta no modo automático quando a Gemini falha (~40–52 s até o fallback) — reduzir o tempo de espera da Gemini quando ela não responde | 🟡 Aberta |
| 5 | Testar a interface no navegador/celular da Mah (Memória, Uso, Comparar) — lógica testada pela API, falta o teste visual | ⚪ Não testado |
| 6 | Conta de teste antiga (`mahrocha800+nexa-teste@gmail.com`) sem senha conhecida; recuperação de senha falhou 2x — retestar ou apagar a conta no Supabase | ⚪ Aberta |
| 7 | `HF_TOKEN` não cadastrado (decisão da Mah: não assinar o PRO) — Hugging Face fica como "não configurado" até ela decidir | ⚪ Decisão da Mah |
| 8 | Rate limiting e quota em memória → armazenamento compartilhado antes de vender (idem item 2) | ⚪ Futuro |
| 9 | Testar o site visualmente no celular da Mah | ⚪ Não testado |

## Arquivos entregues / alterados

- `~/workspace/nexa-ai/api/verify.js` — novo (VERIFY)
- `~/workspace/nexa-ai/api/_lib.js` — `gerarParaProvedor()`, `estimarTokens()`, `medirAderencia()`, Gemini pelo endpoint oficial compatível com OpenAI
- `~/workspace/nexa-ai/api/chat.js` — MEMORY (`memoria` no corpo, `memoriaUsada`/`itensMemoria` na resposta) e `tokensEstimados`
- `~/workspace/nexa-ai/index.html` — seções Comparar (VERIFY), Memória (MEMORY), Uso (OPTIMIZER), status dos provedores no chat, selo de tokens nas respostas, textos da Fase 2
- `~/workspace/nexa-ai/README.md` — documentação da Fase 2
- Este relatório: `~/workspace/nexa-ai/relatorio-fase-2-2026-12-06.md`
- Contas de teste (caixa de entrada da Mah): `mahrocha800+nexa-fase2@gmail.com` (nova, confirmada, usada nos testes desta fase) e `mahrocha800+nexa-teste@gmail.com` (Fase 1, sem senha conhecida — ver pendência 6).

## Veredito da Fase 2

**Fase 2 entregue e testada no que é testável pela API.** MULTI-AI, VERIFY, MEMORY e OPTIMIZER estão implementados, no ar e funcionando com respostas reais — com uma ressalva importante: **a Gemini não está gerando respostas no ar** (503/timeout), então hoje o chat responde de verdade só pela Groq, com fallback automático funcionando. A comparação (VERIFY) mostra isso honestamente, a memória é usada de verdade no chat, e as estimativas de tokens aparecem em cada resposta. O e-mail do Supabase voltou a funcionar (429 resolvido). **Não está pronta para comercialização** — faltam a Fase 3, a auditoria final e, antes de vender, a quota global e a Gemini funcionando.
