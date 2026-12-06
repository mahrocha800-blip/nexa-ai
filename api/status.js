// GET /api/status — estado real da conexão com os provedores.
// Verifica de verdade, no servidor, se a chave de cada provedor
// está configurada e se ela responde (lista de modelos, sem
// gastar cota de geração de texto). Não expõe valores de chaves.
// Outros provedores (OpenAI, Anthropic etc.) NÃO aparecem aqui:
// no site eles são mostrados como "em breve", sem fingir
// integração.
import { verificarProvedor } from "./_lib.js";

export const maxDuration = 30;

// Cache simples em memória (5 min) para não verificar a cada clique.
let __cache = { dados: null, em: 0 };

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const agora = Date.now();
  if (__cache.dados && agora - __cache.em < 5 * 60 * 1000) {
    return res.status(200).json(__cache.dados);
  }

  const [gemini, groq] = await Promise.all([
    verificarProvedor("gemini"),
    verificarProvedor("groq"),
  ]);

  const dados = {
    verificadoEm: new Date(agora).toISOString(),
    provedores: [
      {
        id: "gemini",
        nome: "Google Gemini",
        modelo: "gemini-flash-latest",
        configurado: gemini.configurado,
        conectado: gemini.conectado,
        estado: !gemini.configurado
          ? "não configurado"
          : gemini.conectado
            ? "conectado"
            : "chave inválida ou fora do ar",
      },
      {
        id: "groq",
        nome: "Groq",
        modelo: "openai/gpt-oss-120b (reserva: openai/gpt-oss-20b)",
        configurado: groq.configurado,
        conectado: groq.conectado,
        estado: !groq.configurado
          ? "não configurado"
          : groq.conectado
            ? "conectado"
            : "chave inválida ou fora do ar",
      },
    ],
  };

  __cache = { dados, em: agora };
  return res.status(200).json(dados);
}
