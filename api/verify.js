// POST /api/verify — VERIFY da NEXA AI (Fase 2).
//
// Envia a MESMA pergunta a 2 ou mais provedores disponíveis
// (chamadas reais, em paralelo) e devolve as respostas lado
// a lado, com uma avaliação honesta por critérios simples e
// explícitos.
//
// AVALIAÇÃO — o que é medido de verdade (nada inventado):
// - respondeu: sim/não, com o motivo real da falha (sem
//   chave, sem créditos do Hugging Face, erro HTTP, etc.).
// - tempo de resposta em milissegundos (medido no servidor).
// - tamanho da resposta (palavras e caracteres).
// - aderência lexical: quantas das palavras relevantes da
//   pergunta aparecem na resposta (medida automática simples).
// - tokens estimados por resposta (~4 caracteres por token).
// Não há nota de qualidade dada por outra IA: a avaliação é
// automática e objetiva, e o texto deixa isso claro. O usuário
// compara e decide qual resposta prefere.
//
// PROTEÇÃO (igual ao chat):
// - Login obrigatório (JWT do Supabase verificado no servidor).
// - Freio de rajada: 10 verificações/hora por IP.
// - Quota do plano Free: cada provedor consultado consome 1
//   pergunta da quota diária de 10 — uma verificação com 3
//   provedores consome 3. Se a quota não cobre todos os
//   provedores pedidos, a verificação é recusada com 429
//   antes de gastar qualquer cota da IA.
// - Provedores que falham ou não estão configurados aparecem
//   no resultado com o erro real — nunca com resposta inventada.
// - Hugging Face sem créditos (402) aparece como falha com a
//   explicação, não como resposta.
import {
  ipDoCliente,
  verificarTokenSupabase,
  verificarLimite,
  dataHojeSP,
  responderLimite,
  gerarParaProvedor,
  estimarTokens,
  medirAderencia,
} from "./_lib.js";

export const maxDuration = 60;

const LIMITE_RAJADA_HORA = 10;
const LIMITE_DIA_FREE = 10;

const PROVEDORES_VALIDOS = ["gemini", "groq", "huggingface"];
const NOMES_PROVEDOR = {
  gemini: "Gemini",
  groq: "Groq",
  huggingface: "Hugging Face",
};
const MODELOS_PROVEDOR = {
  gemini: "gemini-flash-latest",
  groq: "openai/gpt-oss-120b (reserva: openai/gpt-oss-20b)",
  huggingface: "meta-llama/Meta-Llama-3.1-8B-Instruct",
};

function erroEmTexto(erro, status) {
  if (erro === "sem-chave-gemini" || erro === "sem-chave-groq" || erro === "sem-chave-hf") {
    return "Provedor não configurado no servidor (falta a chave).";
  }
  if (erro === "hf-sem-creditos") {
    return "O Hugging Face respondeu que esta conta não tem créditos de Inference Providers. Conta gratuita não inclui créditos: é preciso comprar créditos ou assinar o PRO (US$ 9/mês, inclui US$ 2 de créditos).";
  }
  if (erro === "gemini" || erro === "groq" || erro === "huggingface") {
    if (status === 429) return "O provedor respondeu que o limite diário dele foi atingido (429). Tente mais tarde.";
    if (status) return "O provedor respondeu com erro HTTP " + status + ".";
    return "Não foi possível falar com o provedor (falha de rede ou tempo esgotado).";
  }
  return "Falha ao consultar o provedor.";
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  // ---- Login obrigatório (JWT do Supabase verificado) ----
  const auth = req.headers?.authorization || "";
  const m = /^Bearer\s+(.+)$/.exec(auth);
  const usuario = m ? await verificarTokenSupabase(m[1]) : null;
  if (!usuario) {
    return res.status(401).json({
      error: "Faça login para usar o VERIFY da NEXA AI.",
    });
  }

  const { pergunta, provedores } = req.body || {};

  if (
    typeof pergunta !== "string" ||
    !pergunta.trim() ||
    pergunta.length > 4000
  ) {
    return res.status(400).json({
      error: "Digite uma pergunta válida de até 4.000 caracteres.",
    });
  }

  // Provedores pedidos: 2 ou mais, entre os válidos. Padrão:
  // todos os disponíveis (Gemini, Groq e Hugging Face).
  let lista = Array.isArray(provedores) && provedores.length
    ? [...new Set(provedores.filter((p) => PROVEDORES_VALIDOS.includes(p)))]
    : ["gemini", "groq", "huggingface"];
  if (lista.length < 2) {
    return res.status(400).json({
      error: "Escolha pelo menos 2 provedores para comparar.",
    });
  }

  // Provedores sem chave configurada nem são tentados: entram
  // no resultado como "não configurado", sem gastar quota.
  const semChave = {
    gemini: !process.env.GEMINI_API_KEY,
    groq: !process.env.GROQ_API_KEY,
    huggingface: !process.env.HF_TOKEN,
  };
  const paraTentar = lista.filter((p) => !semChave[p]);
  const naoConfigurados = lista.filter((p) => semChave[p]);

  // ---- Limites no servidor (antes de gastar cota da IA) ----
  const ip = ipDoCliente(req);

  const rajada = verificarLimite(
    "verify:rajada:" + ip,
    LIMITE_RAJADA_HORA,
    3600 * 1000
  );
  if (!rajada.permitido) {
    return responderLimite(
      res,
      "Você fez muitas comparações em pouco tempo. Aguarde alguns minutos e tente novamente.",
      rajada.aguardarMs
    );
  }

  // Cada provedor consultado consome 1 pergunta da quota
  // diária do plano Free (10/dia). Se não houver quota para
  // todos, recusa antes de gastar qualquer cota da IA.
  // (O consumo é feito aqui, antes das chamadas.)
  for (let i = 0; i < paraTentar.length; i++) {
    const quota = verificarLimite(
      "chat:dia:" + dataHojeSP() + ":conta:" + usuario.userId,
      LIMITE_DIA_FREE,
      24 * 3600 * 1000
    );
    if (!quota.permitido) {
      return responderLimite(
        res,
        "Você atingiu o limite do plano Free: 10 perguntas por dia. Uma comparação com " +
          paraTentar.length +
          " provedores consome " +
          paraTentar.length +
          " perguntas. O limite renova amanhã.",
        quota.aguardarMs
      );
    }
  }

  if (!paraTentar.length) {
    return res.status(503).json({
      error:
        "Nenhum provedor de IA está configurado nesta plataforma. As chaves da IA (Gemini, Groq ou Hugging Face) precisam ser cadastradas nas variáveis de ambiente do projeto na Vercel. Nenhuma resposta foi gerada.",
      chaveNaoConfigurada: true,
    });
  }

  const instrucaoSistema =
    "Você é a NEXA AI, assistente de inteligência artificial. Responda em português, de forma clara e direta. Não invente fatos, fontes, preços ou informações que você não conhece — diga quando não souber.";

  // Chamadas reais, em paralelo — uma por provedor.
  const inicio = Date.now();
  const tentativas = await Promise.all(
    paraTentar.map(async (provedor) => {
      const t0 = Date.now();
      const r = await gerarParaProvedor(
        provedor,
        instrucaoSistema,
        pergunta.trim()
      );
      return { provedor, resultado: r, tempoMs: Date.now() - t0 };
    })
  );

  const resultados = [];
  for (const { provedor, resultado, tempoMs } of tentativas) {
    if (resultado.texto) {
      const aderencia = medirAderencia(pergunta, resultado.texto);
      const palavras = resultado.texto.split(/\s+/).filter(Boolean).length;
      resultados.push({
        provedor,
        nome: NOMES_PROVEDOR[provedor],
        modelo: resultado.modelo,
        respondeu: true,
        texto: resultado.texto,
        tempoMs,
        palavras,
        caracteres: resultado.texto.length,
        aderencia,
        tokensEstimados: {
          pergunta: estimarTokens(pergunta.trim()),
          resposta: estimarTokens(resultado.texto),
          estimativa: true,
        },
      });
    } else {
      resultados.push({
        provedor,
        nome: NOMES_PROVEDOR[provedor],
        modelo: MODELOS_PROVEDOR[provedor],
        respondeu: false,
        texto: null,
        erro: erroEmTexto(resultado.erro, resultado.status),
        tempoMs,
        palavras: 0,
        caracteres: 0,
        aderencia: null,
        tokensEstimados: { pergunta: estimarTokens(pergunta.trim()), resposta: 0, estimativa: true },
      });
    }
  }
  // Provedores pedidos mas não configurados: entram no
  // resultado com o motivo real, sem resposta inventada.
  for (const provedor of naoConfigurados) {
    resultados.push({
      provedor,
      nome: NOMES_PROVEDOR[provedor],
      modelo: MODELOS_PROVEDOR[provedor],
      respondeu: false,
      texto: null,
      erro: "Provedor não configurado no servidor (falta a chave).",
      tempoMs: 0,
      palavras: 0,
      caracteres: 0,
      aderencia: null,
      tokensEstimados: { pergunta: estimarTokens(pergunta.trim()), resposta: 0, estimativa: true },
    });
  }

  const respondidos = resultados.filter((r) => r.respondeu);
  const tokensTotal = resultados.reduce(
    (s, r) => s + r.tokensEstimados.pergunta + r.tokensEstimados.resposta,
    0
  );

  return res.status(200).json({
    pergunta: pergunta.trim(),
    resultados,
    avaliacao: {
      metodo:
        "Avaliação automática e simples, com medidas objetivas: se o provedor respondeu, tempo de resposta, tamanho da resposta e aderência lexical (quantas palavras relevantes da pergunta aparecem na resposta). Não é uma nota de qualidade dada por outra IA — compare as respostas e escolha a que preferir.",
      provedoresRespondidos: respondidos.length,
      provedoresPedidos: lista.length,
      maisRapido:
        respondidos.length > 0
          ? respondidos.reduce((a, b) => (a.tempoMs <= b.tempoMs ? a : b)).provedor
          : null,
      maisCompleta:
        respondidos.length > 0
          ? respondidos.reduce((a, b) => (a.palavras >= b.palavras ? a : b)).provedor
          : null,
      maiorAderencia:
        respondidos.filter((r) => r.aderencia).length > 0
          ? respondidos
              .filter((r) => r.aderencia)
              .reduce((a, b) => (a.aderencia.aderencia >= b.aderencia.aderencia ? a : b)).provedor
          : null,
    },
    uso: {
      perguntasConsumidas: paraTentar.length,
      tokensEstimadosTotal: tokensTotal,
      estimativa: true,
    },
    tempoTotalMs: Date.now() - inicio,
  });
}
