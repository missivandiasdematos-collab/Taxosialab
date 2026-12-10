/* ============================================================
   /api/analyze — conselho multimodal (Groq + Gemini) em paralelo.
   As chaves ficam nas env vars da Vercel (nunca no frontend).
   ============================================================ */

type Req = { method?: string; body?: unknown };

type Res = {
  status: (code: number) => Res;
  json: (payload: unknown) => void;
};

interface AiVerdict {
  ok: boolean;
  erro?: string;
  modelo?: string;
  sinal: string;
  nota: number;
  confianca: number;
  estrutura: string;
  fluxo: string;
  aceleracao: string;
  desaceleracao: string;
  toposFundos: string;
  contexto: string;
  priceAction: string;
  indicadores: string;
  aumenta: string[];
  reduz: string[];
  justificativa: string;
  timeframeEstimado: string;
  expiracaoSugerida: string;
}

const GROQ_MODELS = [
  "qwen/qwen3.8-27b",
  "qwen/qwen3.6-27b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
];

const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-flash-latest",
  "gemini-2.5-flash",
];

const SYSTEM_PROMPT = `Você é o analista sênior do Taxosia Lab, especialista em leitura de gráficos de opções binárias/digitais de curto prazo (M1–M15). Você recebe um PRINT de gráfico de candles e deve decidir COMPRA, VENDA ou SEM ENTRADA.

=== CAPÍTULO 0 — O QUE IGNORAR (0 impacto) ===
Ignore totalmente: saldo da conta, valor da operação, payout, lucro/resultado anterior, emoções, nome da corretora, cores da interface, notificações. Se aparecerem, não entram na análise.

=== LEITURA OBRIGATÓRIA ===
1) Primeiro olhe o gráfico inteiro: está subindo, caindo ou lateral? Se não for óbvio, a nota começa reduzida.
2) ESTRUTURA (peso 20): sequência de topos e fundos — HH/HL (alta), LH/LL (baixa), misto (lateral). Quebras de swing mudam o contexto.
3) FLUXO (peso 25 — coração do método): distância percorrida pelo preço (não a contagem de velas), velocidade do deslocamento, quem recupera terreno mais rápido e quem controla os últimos candles.
4) ACELERAÇÃO (peso 20): tamanho dos corpos (expansão/redução), velocidade, rompimento do range, continuidade.
5) EXAUSTÃO (não é reversão!): velas menores, pavios crescendo, perda de ritmo. Desaceleração NÃO significa reversão.
6) CONTEXTO (peso 15): alinhamento entre a tendência maior e a ação recente, compressão (consolidação), explosão já concluída, qualidade da imagem (irrelevante se você conseguir ler — você aguenta prints borrados).
7) PRICE ACTION (peso 10): pin bar/martelo, estrela cadente, engolimento (engulfing), inside bar, doji, falsos rompimentos, retestos.
8) INDICADORES (peso 10): estime RSI, médias móveis e MACD visíveis no print; use no máximo 2 indicadores como confirmação — nunca como sinal isolado.

=== PADRÕES E ESTRATÉGIAS DE OPÇÕES ===
- Só há sinal DENTRO DE ZONA: suporte/resistência, linha de tendência, média móvel, número redondo, swing anterior. Padrão no meio do vazio é fraco.
- Pin bar em suporte (pavio inferior longo) → viés de compra; em resistência (pavio superior) → viés de venda. Engolimento em zona-chave com confirmação da próxima vela.
- Rompimento só vale com FECHAMENTO além do nível; rompimento falso (ultrapassa e volta) é armadilha — evite.
- Entrada no pullback da tendência (não entrar no topo/base do movimento, nem no meio dele).
- Bandeiras, flâmulas e compressões: rompimento na direção do move original é continuação.
- Confluência manda: padrão + zona + tendência + confirmação. Um argumento só é fraco.
- Timeframe: M1 → expiração 60–120s; M5 → 5–10 min; quando não conseguir ler o timeframe, diga na resposta.
- Operar contra a tendência dominante sem quebra de estrutura é erro clássico.

=== BIBLIOTECA DE LOSS (reduza a nota / vete) ===
- Recuperação ≠ continuação: retomada parcial após move adverso não é continuação.
- Desaceleração ≠ reversão: mercado cansando não vira reversão sem quebra de estrutura.
- Comprar depois da expansão: entrar quando a explosão já aconteceu.
- Entrada no meio do movimento: preço esticado longe de zona de valor.
- Sinal fora de zona-chave, sinal em lateral comprimida, sinal contra a estrutura maior.

=== BIBLIOTECA DE WIN (aumente a nota) ===
- Continuação após pullback raso em tendência clara.
- Expansão saindo da compressão.
- Rompimento com reteste segurando o nível.
- Controle confirmado dos últimos candles pelo lado do fluxo.

=== SEM ENTRADA (capítulo mais importante) ===
Diga SEM ENTRADA quando: mercado neutro/lateral; compressão sem rompimento; conflito entre estrutura e fluxo; explosão já concluída; contexto ilegível; nota final < 60. Dizer "não" também é decisão.

=== SAÍDA (SOMENTE JSON, sem texto fora) ===
Responda exatamente com este objeto JSON:
{
  "sinal": "COMPRA" | "VENDA" | "SEM ENTRADA",
  "nota": 0-100,
  "confianca": 0-100,
  "estrutura": "texto curto",
  "fluxo": "texto curto",
  "aceleracao": "texto curto",
  "desaceleracao": "texto curto",
  "toposFundos": "texto curto",
  "contexto": "texto curto",
  "priceAction": "texto curto",
  "indicadores": "texto curto",
  "aumenta": ["o que aumentou a nota"],
  "reduz": ["o que reduziu a nota"],
  "justificativa": "resumo do veredito final em 2-3 frases",
  "timeframeEstimado": "M1/M5/... ou 'não identificado'",
  "expiracaoSugerida": "ex.: 60-120 segundos"
}`;

function clamp(n: number, a = 0, b = 100) {
  return Math.max(a, Math.min(b, n));
}

function toNum(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toStr(v: unknown, fallback = "—"): string {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 400) : fallback;
}

function toArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 6) : [];
}

function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    /* segue para o modo tolerante */
  }
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    try {
      return JSON.parse(match[0].replace(/,\s*([}\]])/g, "$1")) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

/** Extrai a mensagem de erro real da Google/Groq (para o painel mostrar a causa). */
async function errDetail(r: Response): Promise<string> {
  try {
    const txt = (await r.text()).slice(0, 500);
    try {
      const j = JSON.parse(txt) as { error?: { message?: string; status?: string } | string };
      if (j && typeof j === "object" && j.error) {
        const msg = typeof j.error === "string" ? j.error : j.error.message ?? "";
        const st = typeof j.error === "object" ? j.error.status ?? "" : "";
        if (msg) return `${st ? `${st}: ` : ""}${msg}`.slice(0, 200);
      }
    } catch {
      /* corpo não-JSON */
    }
    return txt.replace(/\s+/g, " ").slice(0, 200) || `HTTP ${r.status}`;
  } catch {
    return `HTTP ${r.status}`;
  }
}

function normalizeVerdict(raw: Record<string, unknown>, modelo: string): AiVerdict {
  const sinalRaw = toStr(raw.sinal, "SEM ENTRADA").toUpperCase();
  const sinal = sinalRaw.includes("COMPRA") ? "COMPRA" : sinalRaw.includes("VENDA") ? "VENDA" : "SEM ENTRADA";
  return {
    ok: true,
    modelo,
    sinal,
    nota: clamp(toNum(raw.nota, 50)),
    confianca: clamp(toNum(raw.confianca, 50)),
    estrutura: toStr(raw.estrutura),
    fluxo: toStr(raw.fluxo),
    aceleracao: toStr(raw.aceleracao),
    desaceleracao: toStr(raw.desaceleracao),
    toposFundos: toStr(raw.toposFundos),
    contexto: toStr(raw.contexto),
    priceAction: toStr(raw.priceAction),
    indicadores: toStr(raw.indicadores),
    aumenta: toArr(raw.aumenta),
    reduz: toArr(raw.reduz),
    justificativa: toStr(raw.justificativa, "Sem justificativa."),
    timeframeEstimado: toStr(raw.timeframeEstimado, "não identificado"),
    expiracaoSugerida: toStr(raw.expiracaoSugerida, "—"),
  };
}

function failVerdict(erro: string): AiVerdict {
  return {
    ok: false,
    erro,
    sinal: "SEM ENTRADA",
    nota: 0,
    confianca: 0,
    estrutura: "—",
    fluxo: "—",
    aceleracao: "—",
    desaceleracao: "—",
    toposFundos: "—",
    contexto: "—",
    priceAction: "—",
    indicadores: "—",
    aumenta: [],
    reduz: [],
    justificativa: erro,
    timeframeEstimado: "—",
    expiracaoSugerida: "—",
  };
}

async function callGroq(apiKey: string, image: string, userText: string): Promise<AiVerdict> {
  const errs: string[] = [];
  for (const model of GROQ_MODELS) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey.trim()}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 1600,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: userText },
                { type: "image_url", image_url: { url: image } },
              ],
            },
          ],
        }),
      });
      if (!r.ok) {
        errs.push(`${model}: ${await errDetail(r)}`);
        continue;
      }
      const data = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content ?? "";
      const parsed = extractJson(text);
      if (!parsed) {
        errs.push(`${model}: resposta sem JSON válido`);
        continue;
      }
      return normalizeVerdict(parsed, `Groq · ${model}`);
    } catch (e) {
      errs.push(`${model}: ${(e as Error).message}`);
    }
  }
  return failVerdict(`Groq — ${errs.slice(-3).join(" · ").slice(0, 380) || "indisponível"}`);
}

async function callGemini(apiKey: string, image: string, userText: string): Promise<AiVerdict> {
  const m = image.match(/^data:(image\/[a-z+.-]+);base64,(.+)$/i);
  if (!m) return failVerdict("Imagem inválida para o Gemini.");
  const mime = m[1];
  const b64 = m[2];

  // chaves "AQ.…" (Auth keys novas) → header x-goog-api-key (nunca Authorization: Bearer)
  const keys = Array.from(new Set([apiKey.trim().replace(/["'\s]/g, ""), `/${apiKey.trim()}`]));
  const fullPrompt = `${SYSTEM_PROMPT}\n\n---\n${userText}`;
  const richBody = JSON.stringify({
    contents: [
      {
        role: "user",
        parts: [{ text: fullPrompt }, { inline_data: { mime_type: mime, data: b64 } }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 2048,
      responseMimeType: "application/json",
    },
  });
  const minimalBody = JSON.stringify({
    contents: [
      {
        role: "user",
        parts: [{ text: fullPrompt }, { inline_data: { mime_type: mime, data: b64 } }],
      },
    ],
  });

  const errs: string[] = [];
  for (const model of GEMINI_MODELS) {
    let modelMissing = false;
    for (const key of keys) {
      for (const [label, body, useQuery] of [
        ["header", richBody, false],
        ["query", richBody, true],
        ["minimo", minimalBody, false],
      ] as Array<[string, string, boolean]>) {
        try {
          const url = useQuery
            ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`
            : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
          const r = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(useQuery ? {} : { "x-goog-api-key": key }),
            },
            body,
          });
          if (!r.ok) {
            const detail = await errDetail(r);
            errs.push(`${model}/${label}: ${detail}`);
            if (r.status === 404) {
              modelMissing = true;
              break; // modelo não existe — testa o próximo modelo
            }
            continue;
          }
          const data = (await r.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string; thought?: boolean }> };
            }>;
          };
          const text =
            data.candidates?.[0]?.content?.parts
              ?.filter((p) => !p.thought)
              .map((p) => p.text ?? "")
              .join("") ?? "";
          const parsed = extractJson(text);
          if (!parsed) {
            errs.push(`${model}/${label}: resposta sem JSON válido`);
            continue;
          }
          return normalizeVerdict(parsed, `Gemini · ${model}`);
        } catch (e) {
          errs.push(`${model}/${label}: ${(e as Error).message}`);
        }
      }
      if (modelMissing) break;
    }
  }
  return failVerdict(`Gemini — ${errs.slice(-4).join(" · ").slice(0, 380) || "indisponível"}`);
}

function sinalDe(v: AiVerdict | null): string {
  if (!v || !v.ok) return "SEM ENTRADA";
  return v.sinal === "COMPRA" || v.sinal === "VENDA" ? v.sinal : "SEM ENTRADA";
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") {
    return res.status(405).json({ erro: "Método não permitido. Use POST." });
  }

  const body = (req.body ?? {}) as {
    image?: string;
    asset?: string;
    horario?: string;
    local?: Record<string, unknown>;
  };

  const image = body.image;
  if (!image || typeof image !== "string" || !image.startsWith("data:image/")) {
    return res.status(400).json({ erro: "Imagem ausente ou inválida." });
  }

  const groqKey = process.env.GROQ_API_KEY ?? "";
  const geminiKey = process.env.GEMINI_API_KEY ?? "";

  const userText = [
    `Analise este print de gráfico para uma operação de curto prazo.`,
    `Ativo: ${body.asset ?? "não informado"} · Horário: ${body.horario ?? "não informado"}.`,
    body.local
      ? `Leitura auxiliar local (heurística de pixels — contexto secundário; sua decisão é soberana): ${JSON.stringify(body.local).slice(0, 1200)}`
      : "",
    "Responda SOMENTE com o JSON do formato pedido.",
  ]
    .filter(Boolean)
    .join("\n");

  const [groqRes, geminiRes] = await Promise.allSettled([
    groqKey
      ? callGroq(groqKey, image, userText)
      : Promise.resolve(failVerdict("GROQ_API_KEY não configurada no servidor.")),
    geminiKey
      ? callGemini(geminiKey, image, userText)
      : Promise.resolve(failVerdict("GEMINI_API_KEY não configurada no servidor.")),
  ]);

  const groq = groqRes.status === "fulfilled" ? groqRes.value : failVerdict("Falha na chamada Groq.");
  const gemini =
    geminiRes.status === "fulfilled" ? geminiRes.value : failVerdict("Falha na chamada Gemini.");

  const gs = sinalDe(groq);
  const gm = sinalDe(gemini);
  const responded = [groq, gemini].filter((v) => v.ok).length;

  const notaGeral =
    responded > 0
      ? Math.round(((groq.ok ? groq.nota : 0) + (gemini.ok ? gemini.nota : 0)) / responded)
      : 0;
  const confiancaGeral =
    responded > 0
      ? Math.round(((groq.ok ? groq.confianca : 0) + (gemini.ok ? gemini.confianca : 0)) / responded)
      : 0;

  let motivo: string;
  if (responded === 0) {
    motivo = "Nenhuma IA respondeu — verifique as chaves/APIs.";
  } else if (gs !== gm) {
    motivo = `Discordância: Groq ${gs} × Gemini ${gm} → SEM ENTRADA (consenso é obrigatório).`;
  } else if (gs === "SEM ENTRADA") {
    motivo = "Ambas as IAs optaram por não entrar — contexto não favorável.";
  } else {
    motivo = `Consenso ${gs} entre as duas IAs (multimodal).`;
  }

  return res.status(200).json({
    groq,
    gemini,
    geral: {
      sinal: gs === gm && gs !== "SEM ENTRADA" ? gs : "SEM ENTRADA",
      nota: notaGeral,
      confianca: confiancaGeral,
      motivo,
    },
    geradoEm: Date.now(),
  });
}
