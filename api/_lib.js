// ============================================================
// api/_lib.js — base das APIs da NEXA AI (Fase 1).
//
// O QUE ISTO FAZ:
// 1. Verifica o login com Supabase Auth de verdade (o JWT do
//    usuário é conferido no servidor: assinatura ES256 no JWKS
//    do projeto, emissor, audiência e validade). Sem login
//    válido, o chat não responde.
// 2. Limite de uso (rate limiting) por IP e por conta, em memória.
// 3. fetch com retry e backoff exponencial.
// 4. gerarTextoIA(): Gemini primeiro, Groq como reserva e
//    Hugging Face como terceira opção (Fase 2, MULTI-AI).
//
// SEGURANÇA:
// - As chaves GEMINI_API_KEY, GROQ_API_KEY e HF_TOKEN são
//   lidas de process.env (variáveis de ambiente na Vercel).
//   NUNCA escreva o valor de nenhuma chave neste arquivo.
// - A chave anon do Supabase abaixo é pública por projeto do
//   Supabase (ela vai no frontend de qualquer jeito e só permite
//   o que as políticas RLS deixam). A chave service_role NUNCA
//   deve aparecer aqui.
// - Arquivo com "_" no nome NÃO vira função na Vercel: é só um
//   módulo importado por api/chat.js e api/status.js.
//
// LIMITAÇÃO HONESTA (Fase 1 + Hugging Face):
// - Os limites são em memória por instância do servidor.
// - O plano de todos os usuários na Fase 1 é "free" (10
//   perguntas/dia). Os planos Start/Pro/Business ainda não
//   existem — a área de planos do site é apenas informativa.
// - HUGGING FACE NÃO É GRATUITO NA PRÁTICA: a página oficial
//   de preços do Hugging Face (consultada em 2026-12-06,
//   huggingface.co/docs/inference-providers/pricing) diz que
//   contas GRATUITAS recebem "None" (nenhum) crédito mensal
//   de Inference Providers — para usar, é preciso comprar
//   créditos ou assinar o PRO (US$ 9/mês, inclui US$ 2 de
//   créditos/mês). Sem créditos, as chamadas devolvem HTTP
//   402. O token HF_TOKEN sozinho NÃO basta. Por isso o
//   Hugging Face é a ÚLTIMA opção da ordem de tentativa, e o
//   código trata o 402 com mensagem clara em vez de simular
//   resposta. Versões antigas da documentação citavam
//   US$ 0,10/mês para contas gratuitas — esse crédito foi
//   removido no outono de 2026.
// ============================================================
import crypto from "node:crypto";

// ---- Supabase (projeto compartilhado "licita-facil-ia") ----
// Mesmo projeto usado pelo Licita Fácil IA e pelo RH DIGITAL.
// Variáveis de ambiente (Vercel) têm prioridade sobre os
// valores abaixo.
export const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  "https://ldgmirpnmsnezuepnibw.supabase.co";
export const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxkZ21pcnBubXNuZXp1ZXBuaWJ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0NjcyMDMsImV4cCI6MjExMjA0MzIwM30.8WJeYc0qMYQZ0qKQ6z8JINqEPiAqZa8jYWZSDkssIwM";

// Cache do JWKS do Supabase (chaves públicas ES256), 1 hora.
let __jwks = { chaves: null, buscadoEm: 0 };

async function buscarJwks() {
  const agora = Date.now();
  if (__jwks.chaves && agora - __jwks.buscadoEm < 3600 * 1000) {
    return __jwks.chaves;
  }
  const r = await fetchComRetry(
    SUPABASE_URL + "/auth/v1/.well-known/jwks.json",
    { headers: { apikey: SUPABASE_ANON_KEY } },
    { tentativas: 2, atrasoInicialMs: 500, timeoutMs: 8000 }
  );
  if (!r.ok) throw new Error("JWKS " + r.status);
  const dados = await r.json();
  __jwks = { chaves: dados.keys || [], buscadoEm: agora };
  return __jwks.chaves;
}

function decodificarJwtParte(parte) {
  return JSON.parse(Buffer.from(parte, "base64url").toString("utf8"));
}

// Assinaturas ES256 de JWT são R||S crus (64 bytes), mas o
// crypto do Node espera assinatura ECDSA em formato DER.
// Sem esta conversão, TODOS os tokens válidos são recusados
// (bug encontrado no teste da Fase 1, 2026-12-05).
function assinaturaParaDer(assinaturaCrua) {
  const r = assinaturaCrua.subarray(0, 32);
  const s = assinaturaCrua.subarray(32, 64);
  const inteiroDer = (b) => {
    let v = Buffer.from(b);
    while (v.length > 1 && v[0] === 0) v = v.subarray(1);
    if (v[0] & 0x80) v = Buffer.concat([Buffer.from([0]), v]);
    return Buffer.concat([Buffer.from([0x02, v.length]), v]);
  };
  const corpo = Buffer.concat([inteiroDer(r), inteiroDer(s)]);
  return Buffer.concat([Buffer.from([0x30, corpo.length]), corpo]);
}

// Verifica um access token do Supabase Auth de verdade:
// assinatura ES256 no JWKS do projeto, emissor, audiência e
// validade. Devolve { userId, email } ou null.
export async function verificarTokenSupabase(accessToken) {
  try {
    if (typeof accessToken !== "string") return null;
    const partes = accessToken.split(".");
    if (partes.length !== 3) return null;
    const cabecalho = decodificarJwtParte(partes[0]);
    const carga = decodificarJwtParte(partes[1]);
    if (cabecalho.alg !== "ES256" || !cabecalho.kid) return null;
    if (carga.iss !== SUPABASE_URL + "/auth/v1") return null;
    if (carga.aud !== "authenticated" || !carga.sub) return null;
    if (typeof carga.exp !== "number" || Date.now() / 1000 > carga.exp) {
      return null;
    }
    let chaves = await buscarJwks();
    let jwk = chaves.find((k) => k.kid === cabecalho.kid);
    if (!jwk) {
      // Chave nova (rotação): busca o JWKS de novo uma vez.
      __jwks = { chaves: null, buscadoEm: 0 };
      chaves = await buscarJwks();
      jwk = chaves.find((k) => k.kid === cabecalho.kid);
    }
    if (!jwk) return null;
    const chavePublica = crypto.createPublicKey({ key: jwk, format: "jwk" });
    const entradaAssinada = partes[0] + "." + partes[1];
    const assinatura = assinaturaParaDer(Buffer.from(partes[2], "base64url"));
    const ok = crypto
      .createVerify("SHA256")
      .update(entradaAssinada)
      .verify(chavePublica, assinatura);
    if (!ok) return null;
    return { userId: carga.sub, email: (carga.email || "").toLowerCase() };
  } catch {
    return null;
  }
}

// IP do visitante (primeiro da lista x-forwarded-for da Vercel).
export function ipDoCliente(req) {
  const fwd = (req.headers?.["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return (
    fwd || req.headers?.["x-real-ip"] || req.socket?.remoteAddress || "desconhecido"
  );
}

// ------------------------------------------------------------
// Limite de uso em memória (por instância do servidor).
// verificarLimite(chave, max, janelaMs) — devolve
// { permitido, aguardarMs }. A janela é fixa a partir do
// primeiro uso. Para quota diária, use a data no formato
// AAAA-MM-DD (horário de Brasília) como parte da chave.
// ------------------------------------------------------------
const BALDES = new Map();

export function verificarLimite(chave, max, janelaMs) {
  const agora = Date.now();
  let balde = BALDES.get(chave);
  if (!balde || agora >= balde.resetEm) {
    balde = { usos: 0, resetEm: agora + janelaMs };
    BALDES.set(chave, balde);
  }
  if (balde.usos >= max) {
    return { permitido: false, aguardarMs: balde.resetEm - agora };
  }
  balde.usos += 1;
  // Limpeza eventual para o mapa não crescer sem fim.
  if (BALDES.size > 10000) {
    for (const [k, v] of BALDES) {
      if (agora >= v.resetEm) BALDES.delete(k);
    }
  }
  return { permitido: true, aguardarMs: 0 };
}

// Data de hoje no horário de Brasília (UTC-3), AAAA-MM-DD.
export function dataHojeSP() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

// Resposta 429 educada, com Retry-After para o navegador.
export function responderLimite(res, mensagem, aguardarMs) {
  const segundos = Math.max(1, Math.ceil((aguardarMs || 60000) / 1000));
  res.setHeader("Retry-After", String(segundos));
  return res.status(429).json({
    error: mensagem,
    retryAfterSegundos: segundos,
  });
}

// ------------------------------------------------------------
// fetch com retry e backoff exponencial (+ jitter).
// Repete quando a rede falha ou o status está em
// statusRepetiveis (padrão: 429, 502, 503, 504).
// Devolve a última resposta (mesmo com erro) ou lança o
// último erro de rede se nunca houve resposta.
// ------------------------------------------------------------
export async function fetchComRetry(
  url,
  opcoes,
  {
    tentativas = 3,
    atrasoInicialMs = 1000,
    timeoutMs = 15000,
    statusRepetiveis = [429, 502, 503, 504],
  } = {}
) {
  let ultimoErro = null;
  let ultimaResposta = null;
  for (let i = 0; i < tentativas; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { ...opcoes, signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok || !statusRepetiveis.includes(r.status)) return r;
      ultimaResposta = r;
      ultimoErro = new Error("HTTP " + r.status);
    } catch (e) {
      clearTimeout(t);
      ultimoErro = e;
    }
    if (i < tentativas - 1) {
      const atraso =
        atrasoInicialMs * Math.pow(2, i) + Math.floor(Math.random() * 500);
      await new Promise((resolve) => setTimeout(resolve, atraso));
    }
  }
  if (ultimaResposta) return ultimaResposta;
  throw ultimoErro || new Error("Falha de rede");
}

// ------------------------------------------------------------
// IA com fallback: Gemini primeiro, Groq como reserva e
// Hugging Face como terceira opção (Fase 2, MULTI-AI).
//
// REGRAS:
// - 429 da Gemini (cota esgotada) NÃO é repetido: repetir
//   queima cota à toa. O retry só vale para 502/503/504.
// - As chaves são lidas de process.env em tempo de execução
//   (variáveis na Vercel). NUNCA escreva o valor de nenhuma
//   chave no código.
// - Modelo Gemini: gemini-flash-latest.
// - Modelos Groq no plano gratuito (Developer): openai/gpt-oss-120b
//   primeiro e openai/gpt-oss-20b como segunda opção (endpoint
//   OpenAI-compatível da Groq). O modelo "llama-3.3-70b-versatile"
//   passou a ser só Enterprise e devolve 404 no plano gratuito —
//   não usar.
// - Hugging Face (Inference Providers, endpoint OpenAI-
//   compatível https://router.huggingface.co/v1/chat/completions,
//   doc oficial: huggingface.co/docs/inference-providers):
//   modelo meta-llama/Meta-Llama-3.1-8B-Instruct com a política
//   ":cheapest" (o roteador escolhe o provedor mais barato
//   para o modelo). Modelo confirmado na lista pública do
//   roteador em 2026-12-06 (GET /v1/models, 102 modelos).
//   O token é HF_TOKEN (fine-grained, com a permissão
//   "Make calls to Inference Providers").
//   ATENÇÃO AO CUSTO: conta gratuita do Hugging Face NÃO
//   inclui créditos de Inference Providers (página oficial
//   de preços, 2026-12-06) — sem créditos comprados ou PRO,
//   as chamadas devolvem 402. Por isso o HF é a última opção
//   da ordem de tentativa, depois de Gemini e Groq, que têm
//   plano gratuito de verdade.
// ------------------------------------------------------------
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELOS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
export const GEMINI_MODELO = "gemini-flash-latest";
const HF_URL = "https://router.huggingface.co/v1/chat/completions";
// Modelo base exibido ao usuário (sem o sufixo de política).
export const HF_MODELO = "meta-llama/Meta-Llama-3.1-8B-Instruct";
// Modelo enviado ao roteador: ":cheapest" escolhe o provedor
// mais barato para o modelo (menor gasto de créditos).
const HF_MODELO_REQUISICAO = HF_MODELO + ":cheapest";

// Uma chamada à Gemini. Devolve { ok, texto } ou
// { ok: false, status, cotaEsgotada }.
//
// TRANSPORTE (Fase 2, correção 2026-12-06): o endpoint
// nativo :generateContent travou nas 3 tentativas de teste
// contra o site no ar (nenhuma resposta em 20 s por tentativa,
// 2 vezes, e 1 vez sem resposta em 58 s) — enquanto a lista
// de modelos (/v1beta/models) com a mesma chave responde
// rápido ("conectado" no /api/status) e as chamadas
// OpenAI-compatíveis da Groq e do Hugging Face funcionam.
// Por isso a Gemini usa o endpoint OFICIAL compatível com
// OpenAI do Google (documentação oficial do Google AI:
// "OpenAI compatibility"), base
// https://generativelanguage.googleapis.com/v1beta/openai/
// com chat/completions, a mesma chave do AI Studio como
// Bearer e o mesmo modelo gemini-flash-latest. Mesma chave,
// mesma cota gratuita, só outro caminho oficial.
// Se este endpoint também falhar, o erro real é devolvido
// (sem simular resposta) e o modo automático cai para a Groq.
const GEMINI_URL_OPENAI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

async function chamarGemini(apiKey, instrucaoSistema, promptUsuario) {
  try {
    const resposta = await fetchComRetry(
      GEMINI_URL_OPENAI,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify({
          model: GEMINI_MODELO,
          messages: [
            { role: "system", content: instrucaoSistema },
            { role: "user", content: promptUsuario },
          ],
          temperature: 0.3,
          max_tokens: 2048,
        }),
      },
      { tentativas: 2, atrasoInicialMs: 1000, timeoutMs: 20000, statusRepetiveis: [502, 503, 504] }
    );
    if (!resposta.ok) {
      return {
        ok: false,
        status: resposta.status,
        cotaEsgotada: resposta.status === 429,
      };
    }
    const dados = await resposta.json();
    const texto = (dados.choices?.[0]?.message?.content || "").trim();
    if (!texto) return { ok: false, status: 502, cotaEsgotada: false };
    return { ok: true, texto };
  } catch {
    return { ok: false, status: 0, cotaEsgotada: false };
  }
}

// Uma chamada à Groq (reserva). Tenta os modelos gratuitos em
// ordem e devolve { ok, texto, modelo } ou
// { ok: false, status, semChave }.
async function chamarGroq(instrucaoSistema, promptUsuario) {
  const chave = process.env.GROQ_API_KEY;
  if (!chave) return { ok: false, semChave: true };
  let ultimoStatus = 0;
  for (const modelo of GROQ_MODELOS) {
    try {
      const resposta = await fetchComRetry(
        GROQ_URL,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + chave,
          },
          body: JSON.stringify({
            model: modelo,
            messages: [
              { role: "system", content: instrucaoSistema },
              { role: "user", content: promptUsuario },
            ],
            temperature: 0.3,
            max_tokens: 2048,
          }),
        },
        { tentativas: 2, atrasoInicialMs: 1000, timeoutMs: 20000, statusRepetiveis: [502, 503, 504] }
      );
      if (!resposta.ok) {
        ultimoStatus = resposta.status;
        // Modelo indisponível (404): tenta o próximo da lista.
        if (resposta.status === 404) continue;
        return { ok: false, status: resposta.status };
      }
      const dados = await resposta.json();
      const texto = (dados.choices?.[0]?.message?.content || "").trim();
      if (!texto) return { ok: false, status: 502 };
      return { ok: true, texto, modelo };
    } catch {
      ultimoStatus = 0;
    }
  }
  return { ok: false, status: ultimoStatus };
}

// Uma chamada ao Hugging Face (Inference Providers, terceira
// opção). Endpoint OpenAI-compatível do roteador. Devolve
// { ok, texto, modelo } ou { ok: false, status, semChave,
// semCreditos } — semCreditos é o HTTP 402: a conta não tem
// créditos de Inference Providers (conta gratuita não inclui
// créditos; precisa comprar créditos ou assinar o PRO).
async function chamarHF(instrucaoSistema, promptUsuario) {
  const chave = process.env.HF_TOKEN;
  if (!chave) return { ok: false, semChave: true };
  try {
    const resposta = await fetchComRetry(
      HF_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + chave,
        },
        body: JSON.stringify({
          model: HF_MODELO_REQUISICAO,
          messages: [
            { role: "system", content: instrucaoSistema },
            { role: "user", content: promptUsuario },
          ],
          temperature: 0.3,
          max_tokens: 2048,
        }),
      },
      { tentativas: 2, atrasoInicialMs: 1000, timeoutMs: 25000, statusRepetiveis: [502, 503, 504] }
    );
    if (!resposta.ok) {
      if (resposta.status === 402) {
        return { ok: false, status: 402, semCreditos: true };
      }
      return { ok: false, status: resposta.status };
    }
    const dados = await resposta.json();
    const texto = (dados.choices?.[0]?.message?.content || "").trim();
    if (!texto) return { ok: false, status: 502 };
    return { ok: true, texto, modelo: HF_MODELO };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ------------------------------------------------------------
// Estimativa honesta de tokens (OPTIMIZER, Fase 2).
// Aproximação por caracteres: ~4 caracteres por token (regra
// comum para português/inglês em modelos atuais). É uma
// ESTIMATIVA declarada como tal — não é a contagem exata do
// provedor, que não é exposta de graça nas respostas. Serve
// para o usuário acompanhar o uso do dia, não para cobrança
// (não há cobrança nesta fase).
// ------------------------------------------------------------
export function estimarTokens(texto) {
  if (typeof texto !== "string" || !texto) return 0;
  return Math.max(1, Math.ceil(texto.length / 4));
}

// Palavras irrelevantes (português) ignoradas na medida de
// aderência — artigos, preposições e verbos comuns.
const PALAVRAS_IGNORADAS = new Set([
  "para", "como", "qual", "quais", "onde", "quando", "porque", "porquê",
  "sobre", "entre", "isso", "isto", "essa", "esse", "esta", "este",
  "mais", "menos", "muito", "pouco", "fazer", "ser", "ter", "estar",
  "pode", "podem", "deve", "devem", "quero", "preciso", "gostaria",
  "me", "minha", "meu", "suas", "seus", "sua", "seu", "com", "sem",
  "por", "pelo", "pela", "pelos", "pelas", "dos", "das", "nos", "nas",
  "uma", "uns", "umas", "que", "não", "sim", "também", "agora", "hoje",
  "você", "voce", "ela", "ele", "eles", "elas", "isso", "disso",
]);

// Medida simples e explícita de aderência lexical (VERIFY):
// quantas das palavras relevantes da pergunta aparecem na
// resposta. Devolve { palavrasChave, encontradas, aderencia }
// com aderencia de 0 a 1, ou null quando a pergunta não tem
// palavra relevante. Não é nota de qualidade — só verifica se
// a resposta fala dos termos da pergunta.
export function medirAderencia(pergunta, resposta) {
  const palavras = (pergunta || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 4 && !PALAVRAS_IGNORADAS.has(p));
  const unicas = [...new Set(palavras)];
  if (!unicas.length) return null;
  const texto = (resposta || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const encontradas = unicas.filter((p) => texto.includes(p)).length;
  return {
    palavrasChave: unicas.length,
    encontradas,
    aderencia: encontradas / unicas.length,
  };
}

// Gera texto com UM provedor específico ("gemini", "groq" ou
// "huggingface"). Devolve { texto, provedor, modelo } ou
// { erro, ... } com a causa real da falha (sem-chave, 402 sem
// créditos do Hugging Face, etc.). Usado pelo chat (modo
// manual e automático) e pelo VERIFY (um provedor por vez).
export async function gerarParaProvedor(provedor, instrucaoSistema, promptUsuario) {
  if (provedor === "gemini") {
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) return { erro: "sem-chave-gemini" };
    const g = await chamarGemini(chave, instrucaoSistema, promptUsuario);
    if (g.ok) return { texto: g.texto, provedor: "gemini", modelo: GEMINI_MODELO };
    return { erro: "gemini", cotaEsgotada: !!g.cotaEsgotada, status: g.status };
  }
  if (provedor === "groq") {
    const q = await chamarGroq(instrucaoSistema, promptUsuario);
    if (q.ok) return { texto: q.texto, provedor: "groq", modelo: q.modelo };
    if (q.semChave) return { erro: "sem-chave-groq" };
    return { erro: "groq", status: q.status };
  }
  if (provedor === "huggingface") {
    const h = await chamarHF(instrucaoSistema, promptUsuario);
    if (h.ok) return { texto: h.texto, provedor: "huggingface", modelo: h.modelo };
    if (h.semChave) return { erro: "sem-chave-hf" };
    if (h.semCreditos) return { erro: "hf-sem-creditos" };
    return { erro: "huggingface", status: h.status };
  }
  return { erro: "provedor-invalido" };
}

// Gera texto com a IA.
// - modeloPreferido "gemini", "groq" ou "huggingface": tenta só
//   esse provedor.
// - modeloPreferido "automatico" (padrão): tenta Gemini
//   primeiro; se falhar, Groq; se falhar, Hugging Face.
//   Ordem de custo: Gemini e Groq têm plano gratuito de
//   verdade; o Hugging Face gasta créditos (ou PRO) e por
//   isso é a última opção.
// Devolve { texto, provedor, modelo } ou
// { erro, cotaEsgotada }.
// "provedor" é "gemini", "groq" ou "huggingface" — quem
// respondeu de verdade.
// Sem nenhuma chave configurada, devolve { erro: "sem-chave" }.
export async function gerarTextoIA({
  instrucaoSistema,
  promptUsuario,
  modeloPreferido = "automatico",
}) {
  const chaveGemini = process.env.GEMINI_API_KEY;
  const chaveGroq = process.env.GROQ_API_KEY;
  const chaveHF = process.env.HF_TOKEN;

  if (!chaveGemini && !chaveGroq && !chaveHF) {
    return { erro: "sem-chave", cotaEsgotada: false };
  }

  const tentarGemini = () => gerarParaProvedor("gemini", instrucaoSistema, promptUsuario);
  const tentarGroq = () => gerarParaProvedor("groq", instrucaoSistema, promptUsuario);
  const tentarHF = () => gerarParaProvedor("huggingface", instrucaoSistema, promptUsuario);

  if (modeloPreferido === "gemini") return tentarGemini();
  if (modeloPreferido === "groq") return tentarGroq();
  if (modeloPreferido === "huggingface") return tentarHF();

  // Automático: Gemini → Groq → Hugging Face.
  const g = await tentarGemini();
  if (g.texto) return g;
  const q = await tentarGroq();
  if (q.texto) return q;
  const h = await tentarHF();
  if (h.texto) return h;
  // Nenhum respondeu: devolve a causa mais útil para a mensagem.
  if (h.erro === "hf-sem-creditos") {
    return { erro: "hf-sem-creditos", cotaEsgotada: !!g.cotaEsgotada };
  }
  if (
    g.erro === "sem-chave-gemini" &&
    q.erro === "sem-chave-groq" &&
    h.erro === "sem-chave-hf"
  ) {
    return { erro: "sem-chave", cotaEsgotada: false };
  }
  return { erro: "todas-falharam", cotaEsgotada: !!g.cotaEsgotada };
}

// ------------------------------------------------------------
// Verificação real da conexão com cada provedor, sem gastar
// cota de geração de texto: lista os modelos disponíveis com
// a chave configurada. Devolve { configurado, conectado }.
// Sem chave: { configurado: false, conectado: false }.
// ATENÇÃO (Hugging Face): a lista de modelos (GET /v1/models)
// só confirma que o token é válido — ela NÃO gasta créditos
// e NÃO prova que há créditos para gerar texto. Conta gratuita
// não inclui créditos: as chamadas de chat devolvem 402 sem
// créditos comprados ou PRO. O estado "conectado" do Hugging
// Face significa "token válido", não "uso gratuito liberado".
// ------------------------------------------------------------
export async function verificarProvedor(nome) {
  if (nome === "gemini") {
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) return { configurado: false, conectado: false };
    try {
      const r = await fetchComRetry(
        "https://generativelanguage.googleapis.com/v1beta/models?key=" +
          encodeURIComponent(chave),
        {},
        { tentativas: 2, atrasoInicialMs: 500, timeoutMs: 10000, statusRepetiveis: [502, 503, 504] }
      );
      return { configurado: true, conectado: r.ok };
    } catch {
      return { configurado: true, conectado: false };
    }
  }
  if (nome === "groq") {
    const chave = process.env.GROQ_API_KEY;
    if (!chave) return { configurado: false, conectado: false };
    try {
      const r = await fetchComRetry(
        "https://api.groq.com/openai/v1/models",
        { headers: { Authorization: "Bearer " + chave } },
        { tentativas: 2, atrasoInicialMs: 500, timeoutMs: 10000, statusRepetiveis: [502, 503, 504] }
      );
      return { configurado: true, conectado: r.ok };
    } catch {
      return { configurado: true, conectado: false };
    }
  }
  if (nome === "huggingface") {
    const chave = process.env.HF_TOKEN;
    if (!chave) return { configurado: false, conectado: false };
    try {
      // Lista pública de modelos do roteador: não gasta cota
      // de geração e confirma que o token é válido (200) ou
      // inválido (401). Não prova que há créditos para gerar.
      const r = await fetchComRetry(
        "https://router.huggingface.co/v1/models",
        { headers: { Authorization: "Bearer " + chave } },
        { tentativas: 2, atrasoInicialMs: 500, timeoutMs: 10000, statusRepetiveis: [502, 503, 504] }
      );
      return { configurado: true, conectado: r.ok };
    } catch {
      return { configurado: true, conectado: false };
    }
  }
  return { configurado: false, conectado: false };
}
