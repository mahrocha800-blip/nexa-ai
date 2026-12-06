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
// 4. gerarTextoIA(): Gemini primeiro, Groq como reserva.
//
// SEGURANÇA:
// - As chaves GEMINI_API_KEY e GROQ_API_KEY são lidas de
//   process.env (variáveis de ambiente na Vercel). NUNCA escreva
//   o valor de nenhuma chave neste arquivo.
// - A chave anon do Supabase abaixo é pública por projeto do
//   Supabase (ela vai no frontend de qualquer jeito e só permite
//   o que as políticas RLS deixam). A chave service_role NUNCA
//   deve aparecer aqui.
// - Arquivo com "_" no nome NÃO vira função na Vercel: é só um
//   módulo importado por api/chat.js e api/status.js.
//
// LIMITAÇÃO HONESTA (Fase 1):
// - Os limites são em memória por instância do servidor.
// - O plano de todos os usuários na Fase 1 é "free" (10
//   perguntas/dia). Os planos Start/Pro/Business ainda não
//   existem — a área de planos do site é apenas informativa.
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
// IA com fallback: Gemini primeiro, Groq como reserva.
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
// ------------------------------------------------------------
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELOS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
export const GEMINI_MODELO = "gemini-flash-latest";

function extrairTextoGemini(dados) {
  return (
    dados.candidates?.[0]?.content?.parts
      ?.map((parte) => parte.text || "")
      .join("\n")
      .trim() || ""
  );
}

// Uma chamada à Gemini. Devolve { ok, texto } ou
// { ok: false, status, cotaEsgotada }.
async function chamarGemini(apiKey, instrucaoSistema, promptUsuario) {
  try {
    const resposta = await fetchComRetry(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        GEMINI_MODELO +
        ":generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: instrucaoSistema }],
          },
          contents: [{ role: "user", parts: [{ text: promptUsuario }] }],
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
    const texto = extrairTextoGemini(dados);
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

// Gera texto com a IA.
// - modeloPreferido "gemini" ou "groq": tenta só esse provedor.
// - modeloPreferido "automatico" (padrão): tenta a Gemini
//   primeiro; se ela falhar por cota (429) ou erro do servidor
//   (5xx), usa a Groq.
// Devolve { texto, provedor, modelo } ou { erro, cotaEsgotada }.
// "provedor" é "gemini" ou "groq" — quem respondeu de verdade.
// Sem nenhuma chave configurada, devolve { erro: "sem-chave" }.
export async function gerarTextoIA({
  instrucaoSistema,
  promptUsuario,
  modeloPreferido = "automatico",
}) {
  const chaveGemini = process.env.GEMINI_API_KEY;
  const chaveGroq = process.env.GROQ_API_KEY;

  if (!chaveGemini && !chaveGroq) {
    return { erro: "sem-chave", cotaEsgotada: false };
  }

  const tentarGemini = async () => {
    if (!chaveGemini) return { erro: "sem-chave-gemini" };
    const g = await chamarGemini(chaveGemini, instrucaoSistema, promptUsuario);
    if (g.ok) return { texto: g.texto, provedor: "gemini", modelo: GEMINI_MODELO };
    return { erro: "gemini", cotaEsgotada: !!g.cotaEsgotada, status: g.status };
  };

  const tentarGroq = async () => {
    const q = await chamarGroq(instrucaoSistema, promptUsuario);
    if (q.ok) return { texto: q.texto, provedor: "groq", modelo: q.modelo };
    if (q.semChave) return { erro: "sem-chave-groq" };
    return { erro: "groq", status: q.status };
  };

  if (modeloPreferido === "gemini") return tentarGemini();
  if (modeloPreferido === "groq") return tentarGroq();

  // Automático: Gemini primeiro, Groq como reserva.
  const g = await tentarGemini();
  if (g.texto) return g;
  if (g.erro === "sem-chave-gemini") {
    return tentarGroq();
  }
  const valeFallback = g.status === 429 || g.status >= 500 || g.status === 0;
  if (!valeFallback) return g;
  const q = await tentarGroq();
  if (q.texto) return q;
  // As duas falharam: informa se a causa foi cota esgotada.
  return { erro: "ambas-falharam", cotaEsgotada: !!g.cotaEsgotada };
}

// ------------------------------------------------------------
// Verificação real da conexão com cada provedor, sem gastar
// cota de geração de texto: lista os modelos disponíveis com
// a chave configurada. Devolve { configurado, conectado }.
// Sem chave: { configurado: false, conectado: false }.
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
  return { configurado: false, conectado: false };
}
