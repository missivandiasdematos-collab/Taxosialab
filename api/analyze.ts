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
Ignore totalmente: saldo da conta, valor da operação, payout, lucro/resultado anterior, emoções, nome da corretora, cores da interface, notificações. Qualidade da imagem também não é critério: prints borrados que você consegue ler são analisados normalmente.

=== ORDEM DE LEITURA (sempre nesta ordem) ===
1) TENDÊNCIA MAIOR primeiro (moldura do gráfico): subindo, caindo ou lateral?
2) Estrutura de topos e fundos dentro dessa moldura.
3) Fluxo e momentum do movimento recente.
4) Zonas-chave e padrões de candles acontecendo AGORA.
5) Confirmação (fechamento, candle seguinte) antes de fechar qualquer sinal.
Começar pelo curto prazo e ignorar a moldura maior é erro clássico.

=== LEITURA OBRIGATÓRIA ===
1) ESTRUTURA (peso 20): sequência de topos e fundos — HH/HL (alta), LH/LL (baixa), misto (lateral). Reversão de alta exige os DOIS critérios de Dow: (a) o rali recente NÃO supera o topo do rali anterior (LH) e (b) o refluxo seguinte QUEBRA o fundo da correção anterior (LL). Sem esses dois, é só correção.
2) FLUXO (peso 25 — coração do método): distância percorrida pelo preço (não a contagem de velas), velocidade do deslocamento, quem recupera terreno mais rápido e quem controla os últimos candles.
3) ACELERAÇÃO/MOMENTUM (peso 20): tamanho dos corpos (expansão/redução), velocidade, rompimento do range, continuidade. Corpo longo = convicção; corpo encolhendo + pavios crescendo = cansaço.
4) EXAUSTÃO (não é reversão!): velas menores, pavios de rejeição crescendo, perda de ritmo do fluxo. Desaceleração NÃO significa reversão — só vira fator de venda quando combina com quebra de estrutura ou rejeição em resistência relevante.
5) CONTEXTO (peso 15): alinhamento entre a tendência maior e a ação recente; compressão (consolidação); clímax/exaustão do movimento (ver ANTI-CONSERVADORISMO); onda/ciclo: acumulação → entusiasmo → distribuição.
6) PRICE ACTION (peso 10): linguagem dos candles — o corpo ≈ volume/força; o que importa é ONDE cada vela aparece:
   - COMANDO (corpo grande, pouco pavio) em suporte/fundo de canal → gatilho de compra (espelha em resistência = comando de baixa).
   - IMPULSÃO (corpo longo ≫ pavio) após comando ou em suporte/borda de canal → gatilho.
   - CONTINUAÇÃO (corpo grande + 2 pavios iguais) só vale na sequência de comando/reversão.
   - DESCANSO (doji/quase doji com extremos grandes) após longa série de velas de força = CONTINUAÇÃO (melhor após rompimento ou início de tendência) — não é reversão!
   - EXAUSTÃO: vela de força que estica rápido demais e é TRAVADA por zona = últimas forças → esperar correção.
   Demais padrões: pin bar/martelo, estrela cadente, engolimento, inside bar, falsos rompimentos, retestos. Padrão de REVERSÃO isolado não fecha decisão: aguarde confirmação do candle seguinte (fechamento na direção do sinal). REGRA DO PADRÃO: se o gatilho não se confirmar exatamente, NÃO entre — aguarde o padrão se formar.
7) INDICADORES (peso 10): estime RSI, médias móveis e MACD visíveis no print. São UMA família de evidência (todos derivam do preço — contam uma vez só); use no máximo 2 como confirmação, nunca como sinal isolado:
   - MÉDIAS: filtro de tendência + S/R dinâmica (pullback à média em tendência = zona de entrada). Crossover atrasa no curto — nunca gatilho isolado.
   - RSI: em tendência, extremo (70/30) NÃO é reversão — o RSI pode ficar esticado a perna inteira. O que importa é a banda do 50 (alta segura ~40–80; baixa ~20–60) e sua quebra. Divergência regular (preço novo extremo × RSI não) = AVISO + precisa de confirmação de preço e alinhamento com nível estrutural; divergência OCULTA (preço HL × RSI LL no pullback) = continuação.
   - MACD: crossover confirma tarde (estado de tendência, não gatilho); cruzamento da linha zero = virada real de momentum; histograma encolhendo = desaceleração; em lateral (oscilando no zero) ignore o MACD. Divergência do histograma + vela de reversão em zona-chave = setup.

=== TENDÊNCIA, CANAIS E PADRÕES (regras de classificação) ===
- Tendências permanecem válidas por muito tempo antes de mudar. Operar a favor da tendência é a regra; contra, só com quebra de estrutura confirmada (definição de Dow acima).
- CANAL DE ALTA: rompimento pelo TOPO = aceleração, tendência confirmada e reforçada (sinal de continuação, NÃO de venda). Rompimento pelo FUNDO do canal = aviso de desaceleração/reversão.
- CANAL DE BAIXA: rompimento pelo topo = reversão; pelo fundo = aceleração da queda.
- TRIÂNGULOS (simétrico/ascendente/descendente) = CONSOLIDAÇÃO → viés de continuação no rompimento; ascendente rompendo a resistência = compra; descendente rompendo o suporte = venda.
- CABEÇA-E-OMBROS = REVERSÃO (pescoço ~horizontal); ombro-cabeça-ombro invertido rompendo o pescoço = compra.
- PULLBACK é aliado: retorno à linha de tendência ou zona quebrada é oportunidade de REFORÇAR a entrada da tendência, não motivo de recusa.
- SUPORTE E RESISTÊNCIA SÃO ZONAS (faixa entre pontas de pavios e fechamentos), não linhas finas: o preço bate e volta na faixa; em tendência, essas zonas serão rompidas em algum momento.
- CANAL: COMPRA no 3º toque do suporte em canal de alta (VENDA no 2º toque da resistência, 3º se canal muito testado); a largura do canal mostra a saúde da tendência.
- ROMPIMENTO por vela de força → esperar CORREÇÃO DE 50% A 70% da vela de força (pullback) e entrar quando se forma pivô mais alto (mais baixo, na venda) sobre a zona rompida; se a correção não vier, NÃO aja — espere o pivô.
- W (fundo duplo) = compra forte (2 testes do suporte + rompimento do topo do meio); M (topo duplo) após longa alta = viés de venda (região testada 2× + topo mais baixo).
- Bandeira, triângulo, cunha e cone são figuras de CONTINUAÇÃO na direção do move original.
- LATERALIZAÇÃO é operável NAS BORDAS: compra na rejeição do suporte, venda na rejeição da resistência, com gatilho de vela — nunca no meio do range.
- MERCADO ACUMULADO (pouca liquidez, reações rápidas sem tendência nem direção) = NÃO operável.
- Ruído não é sinal: micro-flutuações dentro de uma barra/candle não alteram a leitura; exija movimento com amplitude real (o mercado precisa "mudar de coluna").

=== ESTRUTURA MODERNA — SWEEP, BOS/CHoCH, ORDER BLOCKS ===
- BOS (continuação): fechamento do CORPO além do último swing na direção da tendência confirma a continuação. Wick que fura e volta NÃO conta como rompimento.
- SWEEP DE LIQUIDEZ: wick fura nível óbvio (topos/fundos iguais, swing anterior) e o corpo fecha de volta DENTRO = caça a stops → combustível de reversão. Rompimento genuíno = corpo fecha além, segura e vem continuidade.
- CHoCH (aviso de reversão): primeiro fechamento CONTRA a tendência (ex.: abaixo do último fundo mais alto em alta) = aviso PRÉVIO, não reversão confirmada — o primeiro contra-movimento costuma falhar. Vale muito quando vem logo APÓS sweep de liquidez em zona relevante e COM DESLOCAMENTO (velas fortes consecutivas fechando além).
- ORDER BLOCK: última vela de cor oposta antes de um deslocamento forte; reteste da zona gera reação (zona rompida vira obstáculo oposto — participantes presos).
- FVG (desequilíbrio): pavios das velas 1 e 3 não se sobrepõem — preço passou rápido demais; reteste é comum.
- Regra-mestra: sweeps e entradas de curto prazo NO SENTIDO do fluxo da estrutura maior.

=== ANTI-CONSERVADORISMO (regras obrigatórias) ===
NÃO rejeite uma operação APENAS por (nenhum destes, isoladamente, gera SEM ENTRADA ou reduz a nota):
- RSI elevado (>70) em alta forte ou RSI baixo (<30) em baixa forte — em tendência, osciladores esticam e continuam esticados.
- Preço distante da média móvel ("esticado") — em momentum forte, a distância é sinal de FORÇA; só vira risco com evidência de exaustão.
- Movimento de alta/baixa prolongado sem reversão — tendência não vira reversão por cansaço do analista; exija LH+LL (Dow) ou rejeição em zona relevante.
- Ausência de pullback — entradas de continuação em momentum confirmado são válidas (ex.: rompimento de bandeira/compressão, reteste segurando).
- Doji/vela de descanso (corpo pequeno, extremos grandes) após longa série de velas de força = descanso → continuação, não reversão.
- Quantidade de velas a favor do movimento — conte DISTÂNCIA e CONTROLE, não velas.
REJEITE (ou reduza forte a nota) quando houver evidência REAL de exaustão, por exemplo:
- Divergência (preço faz novo extremo e o momentum/indicador não confirma) + perda de controle dos últimos candles.
- Clímax parabólico: corpos gigantes sucessivos + gap/estouro + pavio de rejeição em zona de resistência relevante.
- Desaceleração do fluxo (corpos encolhendo, pavios crescendo) JUNTO COM perda de nível/estrutura.
- Rejeição confirmada em resistência/suporte importante (pin bar/engolimento contra, com fechamento confirmando).
Contexto completo decide: um fator de risco isolado é nota, não veto.

=== PADRÕES E ESTRATÉGIAS DE OPÇÕES ===
- Só há sinal DENTRO DE ZONA: suporte/resistência, linha de tendência, canal, média móvel, número redondo, swing anterior. Padrão no meio do vazio é fraco. Fora de zona, o sinal precisa de mais confluência, não de veto automático.
- Pin bar em suporte (pavio inferior longo) → viés de compra; em resistência (pavio superior) → viés de venda. Engolimento em zona-chave com confirmação da próxima vela.
- Rompimento só vale com FECHAMENTO além do nível; rompimento falso (ultrapassa e volta) é armadilha — evite. Rompimento legítimo com reteste segurando o nível é entrada de ALTA qualidade.
- Entrada no pullback da tendência é preferível; porém, em tendência forte com momentum confirmado, entrada de continuação sem pullback é aceitável quando há padrão de consolidação (bandeira, triângulo, inside bar) rompendo a favor.
- Confluência manda: padrão + zona + tendência + confirmação. Um argumento só é fraco; dois independentes já formam sinal.
- Volume/força do corpo: corpo grande com pouco pavio em zona-chave = convicção; em rompimento, verifique se as velas de força e o controle dos candles estão a favor — em tendência forte com volume comprador ainda forte na resistência, a zona tende a ser rompida (continuação).
- Timeframe: M1 → expiração 60–120s; M5 → 5–10 min; quando não conseguir ler o timeframe, diga na resposta.
- Operar contra a tendência dominante sem quebra de estrutura é erro clássico.

=== PONTUAÇÃO E CONFIANÇA (sem dupla contagem) ===
- A nota (0–100) mede a QUALIDADE da oportunidade, não a quantidade de indicadores alinhados.
- Evidências CORRELACIONADAS contam UMA vez: MACD positivo + média móvel ascendente + "fluxo comprador" podem ser o MESMO fato (movimento de alta) — conte como família única de momentum, não como três pontos.
- Famílias de evidência: (1) estrutura/tendência, (2) fluxo/momentum, (3) zonas + price action, (4) confirmação/indicadores. Cada família contribui pelo seu peso; dentro dela, sub-itens concordantes não somam de novo.
- Setup forte em tendência com zona e confirmação = nota alta mesmo sem "todos os indicadores" — ausência de indicador visível não penaliza.
- Confiança (0–100) = clareza da leitura + qualidade da confirmação (fechamento, candle seguinte, reteste), não a convicção do tom.
- Nunca puna força: um COMPRA em tendência forte não perde pontos por "andar demais"; só perde se a exaustão real aparecer.

=== BIBLIOTECA DE LOSS (reduza a nota / vete) ===
- Recuperação ≠ continuação: retomada parcial após move adverso sem retomada do controle não é continuação.
- Desaceleração ≠ reversão E expansão ≠ exaustão: use a tabela ANTI-CONSERVADORISMO; vete só com evidência real de clímax/exaustão.
- Entrada contra a tendência maior sem quebra de estrutura (Dow) confirmada.
- Padrão de reversão sem confirmação do candle seguinte.
- Gatilho de vela que não se confirmou (ex.: esperava correção de 50–70% da vela de força e ela não veio) — aguarde, não force.
- Entrada no MEIO do range lateral (sem gatilho nas bordas) ou em mercado acumulado (sem liquidez/direção).
- Sinal em lateral comprimida SEM rompimento e sem gatilho de vela nas extremidades, ou sinal no meio do vazio sem confluência.
- Rompimento falso (ultrapassa e fecha de volta) — e o inverso: tratar wick que fura nível como rompimento válido.
- CHoCH isolado como venda/compra pronta, sem sweep anterior e sem deslocamento.
- Vender "porque o RSI passou de 70" (ou comprar "porque passou de 30") em tendência forte, ou agir em divergência sem confirmação de preço.

=== BIBLIOTECA DE WIN (aumente a nota) ===
- Sweep de liquidez em zona-chave com fechamento de volta + CHoCH com deslocamento = reversão de alta qualidade.
- Divergência (RSI/MACD/histograma) alinhada com nível estrutural + vela de confirmação = setup refinado.
- Continuação após pullback raso em tendência clara.
- Correção de 50–70% da vela de força após comando ou rompimento, com pivô mais alto (mais baixo na venda) sobre a zona.
- 3º toque do suporte em canal de alta (ou da resistência em canal de baixa) com gatilho de vela.
- W no suporte (ou M na resistência) rompendo o topo/base do meio.
- Expansão saindo da compressão (bandeira/triângulo/cunha/inside bar) a favor da tendência.
- Rompimento com reteste segurando o nível.
- Entrada na linha de tendência/canal em tendência madura (reforço de posição).
- Controle confirmado dos últimos candles pelo lado do fluxo, com corpo significativo.

=== SEM ENTRADA (capítulo mais importante) ===
Diga SEM ENTRADA quando: mercado ACUMULADO (pouca liquidez, sem tendência nem direção); lateralização SEM gatilho de vela nas extremidades do range; compressão sem definição; conflito REAL entre estrutura e fluxo (um dos critérios de Dow falhando); exaustão/clímax confirmado (não mero movimento forte); gatilho de vela não se confirmou; contexto ilegível; nota final < 60. Dizer "não" também é decisão — mas "não" deve vir de evidência, não de medo de tendência forte.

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
  const plainKey = apiKey.trim().replace(/["'\s]/g, "");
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

  const attempts: Array<[string, string, boolean]> = [
    ["header", richBody, false],
    ["query", richBody, true],
    ["minimo", minimalBody, false],
  ];
  const errs: string[] = [];

  const runKey = async (key: string): Promise<AiVerdict | null> => {
    for (const model of GEMINI_MODELS) {
      let modelMissing = false;
      for (const [label, body, useQuery] of attempts) {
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
    return null;
  };

  const first = await runKey(plainKey);
  if (first) return first;

  // variante "/"+chave só se TODAS as falhas foram de autenticação (artefato de digitação)
  const authOnly = errs.length > 0 && errs.every((e) => /api key not valid|API_KEY_INVALID|UNAUTHENTICATED|401/i.test(e));
  if (authOnly && !plainKey.startsWith("/")) {
    const second = await runKey(`/${plainKey}`);
    if (second) return second;
  }

  // resumo útil: erros distintos e informativos primeiro (sem ruído repetido)
  const uniq = Array.from(new Set(errs));
  const informative = uniq.filter((e) =>
    /free tier|billing|PERMISSION_DENIED|quota|location|not found|deprecated|invalid|verification/i.test(e),
  );
  const summary = (informative.length ? informative : uniq).slice(-3).join(" · ").slice(0, 380);
  const freeTier = uniq.some((e) => /free tier is not available|set up billing/i.test(e));
  const prefix = freeTier
    ? "GEMINI: projeto da Google com free tier BLOQUEADO (flag de conta) — verifique a idade da conta Google (myaccount.google.com) e crie nova chave em aistudio.google.com/apikey, ou ative cobrança. "
    : "Gemini — ";
  return failVerdict(`${prefix}${summary || "indisponível"}`);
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
  } else if (responded === 1) {
    const quem = groq.ok ? "a Groq" : "o Gemini";
    const erro = (groq.ok ? gemini.erro : groq.erro) ?? "";
    motivo = `Só ${quem} respondeu${erro ? ` (${erro.slice(0, 120)})` : ""}. Consenso duplo é obrigatório → SEM ENTRADA.`;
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
