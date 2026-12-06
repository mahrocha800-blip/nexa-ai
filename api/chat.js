// POST /api/chat — chat da NEXA AI (Gemini + Groq + Hugging Face,
// integração real).
//
// Proteção no servidor (Fase 1):
// - Login obrigatório: só responde para quem apresenta um JWT
//   válido do Supabase Auth (verificado no servidor, não
//   declarado pelo navegador).
// - Freio de rajada: 20 perguntas/hora por IP.
// - Quota diária do plano Free (único plano ativo na Fase 1):
//   10 perguntas/dia por conta.
// - NEXA BRAIN v1: a tarefa (pergunta, texto, código, ideia) e
//   o modelo escolhido (automático, gemini, groq ou huggingface)
//   chegam no corpo; a resposta informa qual provedor e qual
//   modelo responderam de verdade.
// - Sem nenhuma chave de IA configurada, responde 503 com
//   mensagem clara — nunca inventa resposta nem simula IA.
// - Hugging Face: se a conta não tiver créditos (HTTP 402),
//   responde com mensagem clara sobre comprar créditos ou
//   assinar o PRO — conta gratuita não inclui créditos.
//
// Fase 2:
// - MEMORY: o corpo pode trazer "memoria" — uma lista de itens
//   que o próprio usuário escreveu e escolheu usar (no máximo
//   10 itens, 200 caracteres cada, 2.000 no total). Os itens
//   são incluídos como contexto real na instrução do sistema e
//   a resposta informa quantos foram usados. A memória fica
//   salva só no navegador do usuário (localStorage); o servidor
//   não guarda nada.
// - OPTIMIZER: a resposta traz "tokensEstimados" (pergunta,
//   resposta e total), uma estimativa honesta por caracteres
//   (~4 caracteres por token), declarada como estimativa.
import {
  ipDoCliente,
  verificarTokenSupabase,
  verificarLimite,
  dataHojeSP,
  responderLimite,
  gerarTextoIA,
  estimarTokens,
} from "./_lib.js";

export const maxDuration = 60;

const LIMITE_RAJADA_HORA = 20;
const LIMITE_DIA_FREE = 10;

const TAREFAS_VALIDAS = ["automatico", "pergunta", "texto", "codigo", "ideia"];
const MODELOS_VALIDOS = ["automatico", "gemini", "groq", "huggingface"];

const INSTRUCOES_POR_TAREFA = {
  automatico:
    "Você é a NEXA AI, assistente de inteligência artificial. Responda em português, de forma clara e direta. Não invente fatos, fontes, preços ou informações que você não conhece — diga quando não souber.",
  pergunta:
    "Você é a NEXA AI, assistente de inteligência artificial. Responda à pergunta em português, de forma clara e direta. Não invente fatos, fontes ou informações que você não conhece — diga quando não souber.",
  texto:
    "Você é a NEXA AI, assistente de escrita. Ajude a escrever ou melhorar textos em português: revise, reescreva ou crie o texto pedido, mantendo o sentido e o tom que o usuário indicar. Não invente fatos sobre pessoas ou empresas reais.",
  codigo:
    "Você é a NEXA AI, assistente de programação. Ajude com código: explique, escreva ou corrija o código pedido, em português nas explicações. Não invente bibliotecas, funções ou APIs que não existem — avise quando não tiver certeza.",
  ideia:
    "Você é a NEXA AI, assistente de criatividade. Ajude com ideias em português: sugira opções criativas e práticas para o pedido do usuário, sem prometer resultados garantidos.",
};

// Classificação automática simples e honesta da tarefa, por
// palavra-chave, quando o usuário deixa em "automático".
// O usuário sempre pode escolher a tarefa manualmente.
export function classificarTarefa(mensagem) {
  const t = mensagem.toLowerCase();
  if (/(código|codigo|função|funcao|javascript|python|html|css|erro no|bug|programa|script|api|sql)/.test(t)) {
    return "codigo";
  }
  if (/(escreva|escrever|texto|redação|redacao|legenda|e-mail|email|carta|resuma|resumo|reescreva|corrija|revisão|revisao)/.test(t)) {
    return "texto";
  }
  if (/(ideia|ideias|sugestão|sugestao|nome para|título|titulo|slogan|brainstorm|criativo)/.test(t)) {
    return "ideia";
  }
  return "pergunta";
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
      error: "Faça login para usar o chat da NEXA AI.",
    });
  }

  const { mensagem, tarefa, modelo, memoria } = req.body || {};

  if (
    typeof mensagem !== "string" ||
    !mensagem.trim() ||
    mensagem.length > 4000
  ) {
    return res.status(400).json({
      error: "Digite uma mensagem válida de até 4.000 caracteres.",
    });
  }

  // MEMORY (Fase 2): itens que o próprio usuário escreveu e
  // escolheu enviar. Limite rígido para ninguém inflar o
  // prompt: no máximo 10 itens, 200 caracteres cada, 2.000
  // no total. Qualquer outra coisa é ignorada.
  const itensMemoria = Array.isArray(memoria)
    ? memoria
        .filter((item) => typeof item === "string" && item.trim())
        .slice(0, 10)
        .map((item) => item.trim().slice(0, 200))
    : [];
  const memoriaTexto = itensMemoria.join("\n- ").slice(0, 2000);
  const memoriaUsada = itensMemoria.length > 0;

  const tarefaEscolhida = TAREFAS_VALIDAS.includes(tarefa)
    ? tarefa
    : "automatico";
  const modeloEscolhido = MODELOS_VALIDOS.includes(modelo)
    ? modelo
    : "automatico";
  const tarefaFinal =
    tarefaEscolhida === "automatico"
      ? classificarTarefa(mensagem)
      : tarefaEscolhida;

  // ---- Limites no servidor (antes de gastar cota da IA) ----
  const ip = ipDoCliente(req);

  const rajada = verificarLimite(
    "chat:rajada:" + ip,
    LIMITE_RAJADA_HORA,
    3600 * 1000
  );
  if (!rajada.permitido) {
    return responderLimite(
      res,
      "Você fez muitas perguntas em pouco tempo. Aguarde alguns minutos e tente novamente.",
      rajada.aguardarMs
    );
  }

  const quota = verificarLimite(
    "chat:dia:" + dataHojeSP() + ":conta:" + usuario.userId,
    LIMITE_DIA_FREE,
    24 * 3600 * 1000
  );
  if (!quota.permitido) {
    return responderLimite(
      res,
      "Você atingiu o limite do plano Free: 10 perguntas por dia. O limite renova amanhã.",
      quota.aguardarMs
    );
  }

  // ---- Sem chave de IA configurada: avisar, nunca simular ----
  if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY && !process.env.HF_TOKEN) {
    return res.status(503).json({
      error:
        "A inteligência artificial ainda não foi configurada nesta plataforma. A chave da IA (Gemini, Groq ou Hugging Face) precisa ser cadastrada nas variáveis de ambiente do projeto na Vercel. Nenhuma resposta foi gerada.",
      chaveNaoConfigurada: true,
    });
  }

  try {
    const instrucao = memoriaUsada
      ? INSTRUCOES_POR_TAREFA[tarefaFinal] +
        "\n\nContexto salvo pelo próprio usuário (use quando for relevante, sem inventar nada além do que está escrito aqui):\n- " +
        memoriaTexto
      : INSTRUCOES_POR_TAREFA[tarefaFinal];
    const resultado = await gerarTextoIA({
      instrucaoSistema: instrucao,
      promptUsuario: mensagem.trim(),
      modeloPreferido: modeloEscolhido,
    });

    if (!resultado.texto) {
      if (resultado.cotaEsgotada) {
        return res.status(502).json({
          error:
            "O limite diário da inteligência artificial foi atingido. Tente novamente mais tarde — a cota renova todos os dias.",
        });
      }
      if (resultado.erro === "hf-sem-creditos") {
        return res.status(502).json({
          error:
            "O Hugging Face respondeu que esta conta não tem créditos de Inference Providers. Conta gratuita não inclui créditos: é preciso comprar créditos ou assinar o PRO (US$ 9/mês, inclui US$ 2 de créditos). O chat continua usando Gemini e Groq quando configurados.",
        });
      }
      if (resultado.erro === "sem-chave") {
        return res.status(503).json({
          error:
            "A inteligência artificial ainda não foi configurada nesta plataforma. A chave da IA (Gemini, Groq ou Hugging Face) precisa ser cadastrada nas variáveis de ambiente do projeto na Vercel.",
          chaveNaoConfigurada: true,
        });
      }
      return res.status(502).json({
        error: "Não foi possível consultar a inteligência artificial.",
      });
    }

    // Registro da escolha do NEXA BRAIN v1: quem respondeu.
    // tokensEstimados é uma ESTIMATIVA por caracteres
    // (~4 caracteres por token) — não é a contagem exata do
    // provedor. Serve para o usuário acompanhar o uso do dia
    // (OPTIMIZER, Fase 2).
    const tokensPergunta = estimarTokens(mensagem.trim());
    const tokensResposta = estimarTokens(resultado.texto);
    return res.status(200).json({
      resposta: resultado.texto,
      provedor: resultado.provedor,
      modelo: resultado.modelo,
      tarefa: tarefaFinal,
      modeloEscolhido,
      memoriaUsada,
      itensMemoria: itensMemoria.length,
      tokensEstimados: {
        pergunta: tokensPergunta,
        resposta: tokensResposta,
        total: tokensPergunta + tokensResposta,
        estimativa: true,
      },
    });
  } catch (erro) {
    return res.status(500).json({
      error: "Erro ao conectar com a inteligência artificial.",
    });
  }
}
