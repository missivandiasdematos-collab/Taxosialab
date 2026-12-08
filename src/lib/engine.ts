/* ============================================================
   Motor de análise — método Jarvis ADAPTADO ao Taxosia Lab.
   Junta o melhor dos 2 mundos: validação real de imagem (lab)
   + leitura de fluxo/aceleração/exaustão/nota (Jarvis).
   ============================================================ */

import { computeIndicators, extractCandles, type Candle, type ChartReading } from "./chart";

export type Sinal = "COMPRA" | "VENDA" | "SEM ENTRADA";

export interface LearningRule {
  id: string;
  text: string;
  trigger: "compra" | "venda" | "qualquer";
  delta: number;
  createdAt: number;
}

export interface JournalEntry {
  id: string;
  timestamp: number;
  assetName: string;
  sinal: Sinal;
  nota: number;
  outcome: "WIN" | "LOSS";
  note: string;
  ruleText?: string;
}

export interface ComponentScore {
  label: string;
  score: number;
  weight: number;
  points: number;
  detail: string;
}

export interface JarvisReport {
  ativo: string;
  sinal: Sinal;
  nota: number;
  horario: string;
  estrutura: ComponentScore;
  fluxo: ComponentScore;
  aceleracao: ComponentScore;
  contexto: ComponentScore;
  priceAction: ComponentScore;
  indicadores: ComponentScore;
  desaceleracao: string;
  toposEFundos: string;
  aumenta: string[];
  reduz: string[];
  aprendizados: string[];
  motivosSemEntrada: string[];
  vereditoFinal: string;
  ignorados: string;
  confianca: number;
  extractionQuality: number;
  timestamp: number;
}

export const IGNORADOS =
  "Ignorados (0 impacto): saldo da conta, valor da operação, payout, resultado anterior, emoções, corretora e cores da interface.";

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));

function atr(candles: Candle[], period = 10): number {
  if (candles.length < 2) return 1;
  let sum = 0;
  let n = 0;
  for (let i = Math.max(1, candles.length - period); i < candles.length; i++) {
    const tr = Math.max(
      candles[i].h - candles[i].l,
      Math.abs(candles[i].h - candles[i - 1].c),
      Math.abs(candles[i].l - candles[i - 1].c),
    );
    sum += tr;
    n++;
  }
  return sum / Math.max(n, 1);
}

interface Pivot {
  i: number;
  type: "H" | "L";
  v: number;
}

function pivots(closes: number[], minMove: number): Pivot[] {
  const res: Pivot[] = [];
  if (closes.length < 3) return res;
  let dir = closes[1] - closes[0] >= 0 ? 1 : -1;
  let extI = 0;
  let extV = closes[0];
  for (let i = 1; i < closes.length; i++) {
    const v = closes[i];
    if (dir === 1) {
      if (v > extV) {
        extV = v;
        extI = i;
      } else if (extV - v > minMove) {
        res.push({ i: extI, type: "H", v: extV });
        dir = -1;
        extV = v;
        extI = i;
      }
    } else {
      if (v < extV) {
        extV = v;
        extI = i;
      } else if (v - extV > minMove) {
        res.push({ i: extI, type: "L", v: extV });
        dir = 1;
        extV = v;
        extI = i;
      }
    }
  }
  res.push({ i: extI, type: dir === 1 ? "H" : "L", v: extV });
  return res;
}

export interface AnalyzeInput {
  image: HTMLImageElement;
  assetName: string;
  horario: string;
  imageQuality: number;
  rules: LearningRule[];
  timestamp?: number;
}

export interface AnalyzeOutput {
  report: JarvisReport;
  reading: ChartReading;
}

export function analyzePrint(input: AnalyzeInput): AnalyzeOutput {
  const timestamp = input.timestamp ?? Date.now();
  const reading = extractCandles(input.image);
  const ignorados = IGNORADOS;

  if (!reading.ok || reading.candles.length < 10) {
    const report = emptyReport(input, timestamp, reading.quality, ignorados);
    report.motivosSemEntrada.push(reading.reason || "Não foi possível ler os candles do gráfico.");
    report.vereditoFinal = `SEM ENTRADA — ${report.motivosSemEntrada[0]}`;
    return { report, reading };
  }

  const candles = reading.candles;
  const n = candles.length;
  const win = candles.slice(Math.max(0, n - 40));
  const closes = win.map((c) => c.c);
  const m = win.length;
  const ind = computeIndicators(closes);
  const atrVal = atr(win);
  const rangeVal = Math.max(...closes) - Math.min(...closes) || 1;

  /* ---------------- ESTRUTURA (peso 20) ---------------- */
  const pv = pivots(closes, Math.max(0.8, atrVal * 1.1));
  const highs = pv.filter((p) => p.type === "H");
  const lows = pv.filter((p) => p.type === "L");
  const hh = highs.length >= 2 && highs[highs.length - 1].v > highs[highs.length - 2].v;
  const hl = lows.length >= 2 && lows[lows.length - 1].v > lows[lows.length - 2].v;
  const lh = highs.length >= 2 && highs[highs.length - 1].v < highs[highs.length - 2].v;
  const ll = lows.length >= 2 && lows[lows.length - 1].v < lows[lows.length - 2].v;

  const disp = closes[m - 1] - closes[0];
  const dispNorm = disp / rangeVal;
  const trendUp = hh && hl && disp > 0;
  const trendDown = lh && ll && disp < 0;
  const lateral = !trendUp && !trendDown;

  let estruturaScore: number;
  let estruturaDir = 0;
  let estruturaDetail: string;
  if (trendUp) {
    estruturaDir = 1;
    estruturaScore = 52 + (hh ? 14 : 0) + (hl ? 14 : 0) + clamp(Math.abs(dispNorm) * 40, 0, 18);
    estruturaDetail = `Tendência de alta — topos e fundos ascendentes (HH/HL). Deslocamento ${Math.round(Math.abs(dispNorm) * 100)}% do range.`;
  } else if (trendDown) {
    estruturaDir = -1;
    estruturaScore = 52 + (lh ? 14 : 0) + (ll ? 14 : 0) + clamp(Math.abs(dispNorm) * 40, 0, 18);
    estruturaDetail = `Tendência de baixa — topos e fundos descendentes (LH/LL). Deslocamento ${Math.round(Math.abs(dispNorm) * 100)}% do range.`;
  } else {
    estruturaScore = 22 + clamp(28 - Math.abs(dispNorm) * 60, 0, 28);
    estruturaDetail = "Estrutura mista/lateral — sem HH/HL ou LH/LL claros. Nota de estrutura reduzida.";
  }

  const estrutura: ComponentScore = {
    label: "ESTRUTURA",
    score: Math.round(estruturaScore),
    weight: 20,
    points: Math.round((estruturaScore * 20) / 100),
    detail: estruturaDetail,
  };

  /* ---------------- FLUXO (peso 25) — coração do método ---------------- */
  let gross = 0;
  for (let i = 1; i < m; i++) gross += Math.abs(closes[i] - closes[i - 1]);
  const efficiency = gross > 0 ? Math.abs(disp) / gross : 0;

  const last8 = win.slice(-8);
  let controlSum = 0;
  for (const cd of last8) {
    const dir = cd.c >= cd.o ? 1 : -1;
    controlSum += dir * (0.4 + 0.6 * clamp(cd.body / (atrVal || 1), 0, 1.4));
  }
  const control = clamp(Math.abs(controlSum) / last8.length, 0, 1);
  const flowDir = Math.abs(dispNorm) > 0.06 ? Math.sign(disp) : 0;

  // recuperação: quem recupera terreno mais rápido?
  let maxAdverse = 0;
  let run = 0;
  for (let i = 1; i < m; i++) {
    const d = (closes[i] - closes[i - 1]) * (flowDir || 1);
    run = d > 0 ? Math.max(0, run) + d : run + d;
    maxAdverse = Math.max(maxAdverse, -run);
  }
  const recoveryRatio = gross > 0 ? 1 - clamp(maxAdverse / gross, 0, 1) : 0;

  const fluxoScore = clamp(
    22 + efficiency * 42 + control * 22 + recoveryRatio * 16,
    0,
    100,
  );
  const fluxo: ComponentScore = {
    label: "FLUXO",
    score: Math.round(fluxoScore),
    weight: 25,
    points: Math.round((fluxoScore * 25) / 100),
    detail: `Eficiência ${Math.round(efficiency * 100)}% (distância útil/percurso), controle dos últimos candles ${Math.round(control * 100)}% ${flowDir > 0 ? "dos compradores" : flowDir < 0 ? "dos vendedores" : "neutro"}, recuperação ${Math.round(recoveryRatio * 100)}%.`,
  };

  /* ---------------- ACELERAÇÃO (peso 20) ---------------- */
  const bodyOf = (c: Candle) => c.body;
  const recent5 = win.slice(-5);
  const prev5 = win.slice(-10, -5);
  const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const bodyRatio =
    mean(prev5.map(bodyOf)) > 0.01 ? mean(recent5.map(bodyOf)) / mean(prev5.map(bodyOf)) : 1;

  let consec = 0;
  for (let i = win.length - 1; i > 0; i--) {
    const dir = win[i].c >= win[i].o ? 1 : -1;
    if (dir === (flowDir || 1)) consec++;
    else break;
  }
  const lastClose = closes[m - 1];
  const prior = win.slice(-13, -1);
  const breakout =
    (flowDir >= 0 && lastClose > Math.max(...prior.map((c) => c.h))) ||
    (flowDir < 0 && lastClose < Math.min(...prior.map((c) => c.l)));

  const acelScore = clamp(
    26 +
      clamp((bodyRatio - 0.6) * 34, -14, 30) +
      clamp(consec * 5, 0, 20) +
      (breakout ? 18 : 0),
    0,
    100,
  );
  const aceleracao: ComponentScore = {
    label: "ACELERAÇÃO",
    score: Math.round(acelScore),
    weight: 20,
    points: Math.round((acelScore * 20) / 100),
    detail: `Corpos ${bodyRatio >= 1 ? "expandindo" : "reduzindo"} (${bodyRatio.toFixed(2)}×), ${consec} candle(s) consecutivo(s) no sentido do fluxo${breakout ? ", rompimento do range recente" : ""}.`,
  };

  /* ---------------- DESACELERAÇÃO / EXAUSTÃO (texto) ---------------- */
  const wickAvg = mean(recent5.map((c) => c.wickUp + c.wickDown));
  const bodyAvg = mean(recent5.map(bodyOf));
  const wickRatio = bodyAvg > 0.01 ? wickAvg / bodyAvg : 2;
  const progressRecent = Math.abs(closes[m - 1] - closes[m - Math.min(6, m)]) / 5;
  const progressWindow = Math.abs(disp) / m;
  const stalling = progressRecent < progressWindow * 0.55;

  const desaceleracao =
    wickRatio > 1.3 || bodyRatio < 0.75 || stalling
      ? `Sinais de exaustão: ${stalling ? "perda de ritmo no deslocamento, " : ""}pavios em relação ao corpo de ${wickRatio.toFixed(1)}×, corpos ${bodyRatio < 1 ? "menores" : "estáveis"}. Exaustão NÃO significa reversão — só cansaço.`
      : "Sem sinais claros de exaustão — ritmo do movimento preservado.";

  /* ---------------- TOPOS E FUNDOS ---------------- */
  const lastHigh = highs[highs.length - 1];
  const lastLow = lows[lows.length - 1];
  const posOf = (v: number) => Math.round(clamp(((v - Math.min(...closes)) / rangeVal) * 100, 0, 100));
  const toposEFundos = `Último topo em ${lastHigh ? posOf(lastHigh.v) + "%" : "—"} e último fundo em ${lastLow ? posOf(lastLow.v) + "%" : "—"} do range · padrão ${trendUp ? "HH/HL (alta)" : trendDown ? "LH/LL (baixa)" : "misto/lateral"}.`;

  /* ---------------- CONTEXTO (peso 15) ---------------- */
  const half = Math.floor(m / 2);
  const firstDisp = closes[half] - closes[0];
  const secondDisp = closes[m - 1] - closes[half];
  const aligned = Math.sign(firstDisp) === Math.sign(secondDisp) && Math.sign(firstDisp) !== 0;

  const last10 = win.slice(-10);
  const last10Range = Math.max(...last10.map((c) => c.h)) - Math.min(...last10.map((c) => c.l));
  const compressed = last10Range < rangeVal * 0.32;

  // explosão já concluída: expansão forte seguida de estagnação
  const explosionDone =
    bodyRatio < 0.85 &&
    clamp(Math.abs(dispNorm), 0, 1) > 0.45 &&
    stalling &&
    consec === 0;

  const imgQ = clamp(input.imageQuality, 0, 100);
  const contextoScore = clamp(
    imgQ * 0.3 + (aligned ? 32 : 12) + (compressed ? 6 : 30) + (explosionDone ? -12 : 0),
    0,
    100,
  );
  const contexto: ComponentScore = {
    label: "CONTEXTO",
    score: Math.round(contextoScore),
    weight: 15,
    points: Math.round((contextoScore * 15) / 100),
    detail: `Qualidade da captura ${Math.round(imgQ)}%, tendência do início ${aligned ? "coerente" : "divergente"} com a ação recente${compressed ? ", mercado em compressão" : ""}${explosionDone ? ", explosão recente já concluída" : ""}.`,
  };

  /* ---------------- PRICE ACTION (peso 10) ---------------- */
  const last3 = win.slice(-3);
  const rejection = last3.some((c) => c.wickUp + c.wickDown > 1.8 * Math.max(c.body, 0.2));
  const prev = win[m - 2];
  const last = win[m - 1];
  const engulfing = !!prev && last.body > 1.5 * prev.body && last.c >= last.o !== prev.c >= prev.o;

  const paScore = clamp(
    40 + (rejection ? 22 : 0) + (engulfing ? 18 : 0) + (breakout ? 14 : 0) + (aligned ? 10 : 0),
    0,
    100,
  );
  const priceAction: ComponentScore = {
    label: "PRICE ACTION",
    score: Math.round(paScore),
    weight: 10,
    points: Math.round((paScore * 10) / 100),
    detail: `${rejection ? "Rejeições (pavios longos) nas extremidades; " : ""}${engulfing ? "candle envolvente; " : ""}${breakout ? "rompimento com candle de força; " : ""}${!rejection && !engulfing && !breakout ? "sem padrão de candle dominante" : ""}.`,
  };

  /* ---------------- INDICADORES (peso 10) — proxy RSI/EMA dos closes ---------------- */
  const rsiV = Math.round(ind.rsi);
  const rsiPenalty = (dir: number) =>
    (dir > 0 && ind.rsi > 76) || (dir < 0 && ind.rsi < 24) ? -16 : 0;
  const indScore = clamp(
    50 + (ind.emaFastAbove === (flowDir >= 0) ? 22 : -12) + rsiPenalty(flowDir || 1) + clamp(Math.abs(ind.momentum) * 140, 0, 14),
    0,
    100,
  );
  const indicadores: ComponentScore = {
    label: "INDICADORES",
    score: Math.round(indScore),
    weight: 10,
    points: Math.round((indScore * 10) / 100),
    detail: `RSI(14) estimado em ${rsiV}${rsiV > 72 ? " (sobrecompra)" : rsiV < 28 ? " (sobrevenda)" : ""}, EMA9 ${ind.emaFastAbove ? "acima" : "abaixo"} da EMA21.`,
  };

  /* ---------------- NOTA ponderada ---------------- */
  const components = [estrutura, fluxo, aceleracao, contexto, priceAction, indicadores];
  let nota = components.reduce((acc, c) => acc + c.points, 0);
  const aumenta: string[] = [];
  const reduz: string[] = [];

  /* -------- Biblioteca de WIN (aumenta a nota) -------- */
  const pullbackShallow = maxAdverse / (gross || 1) < 0.38 && Math.abs(dispNorm) > 0.18 && consec >= 1;
  if (pullbackShallow && flowDir !== 0) {
    nota += 8;
    aumenta.push("WIN · Continuação após pullback raso — fluxo dominante retomando (+" + 8 + ").");
  }
  if (compressed && breakout && bodyRatio > 1.1) {
    nota += 8;
    aumenta.push("WIN · Expansão saindo da compressão — energia acumulada liberada (+8).");
  }
  if (breakout && rejection && (flowDir || 0) !== 0) {
    nota += 6;
    aumenta.push("WIN · Rompimento com rejeição no sentido contrário segurando o movimento (+6).");
  }
  if (control > 0.62) {
    nota += 5;
    aumenta.push(`WIN · Controle confirmado — ${Math.round(control * 100)}% dos últimos candles do lado do fluxo (+5).`);
  }

  /* -------- Biblioteca de LOSS (reduz/veta) -------- */
  const vetoes: string[] = [];

  // Desaceleração ≠ reversão: sinal contra-tendência só com exaustão
  const counterTrend = flowDir !== 0 && estruturaDir !== 0 && flowDir !== estruturaDir;

  // Recuperação ≠ continuação: sinal no sentido de uma recuperação após movimento adverso
  const recoveryOnly = maxAdverse / (gross || 1) > 0.5 && consec <= 2 && Math.abs(dispNorm) < 0.12;
  if (recoveryOnly) {
    nota -= 12;
    reduz.push("LOSS · Recuperação ≠ continuação — parte do move é só recuperação de terreno (−12).");
  }

  // Comprar depois da expansão: entrar quando a explosão já estourou
  if (explosionDone) {
    vetoes.push("LOSS · Explosão já concluída — comprar/depois da expansão é o erro clássico do histórico.");
  }

  // Desaceleração não vira reversão sem quebra de estrutura
  if ((wickRatio > 1.6 || bodyRatio < 0.7) && lateral && Math.abs(dispNorm) < 0.1) {
    nota -= 10;
    reduz.push("LOSS · Desaceleração ≠ reversão — exaustão em mercado lateral não gera entrada (−10).");
  }

  // Entrada no meio do movimento (longe de zona de valor)
  if (consec >= 4 && !breakout && bodyRatio < 1.1 && Math.abs(dispNorm) > 0.3) {
    nota -= 8;
    reduz.push("LOSS · Entrada no meio do movimento — preço já esticado sem novo rompimento (−8).");
  }

  if (rejection && engulfing && last3.length && (flowDir || 0) === 0) {
    nota -= 6;
    reduz.push("LOSS · Pavio longo não é reversão sozinho — sem confirmação de fluxo (−6).");
  }

  /* -------- APRENDIZADOS APLICADOS (Cap. 8 — regras do usuário) -------- */
  const aprendizados: string[] = [];
  for (const rule of input.rules) {
    const matches =
      rule.trigger === "qualquer" ||
      (rule.trigger === "compra" && flowDir > 0) ||
      (rule.trigger === "venda" && flowDir < 0);
    if (!matches) continue;
    nota += rule.delta;
    aprendizados.push(
      `${rule.text} (${rule.delta > 0 ? "+" : ""}${rule.delta}) — regra evolutiva aplicada.`,
    );
  }

  nota = clamp(Math.round(nota), 0, 100);

  /* ---------------- DECISÃO / SEM ENTRADA (Cap. 9) ---------------- */
  const motivosSemEntrada: string[] = [];
  if (reading.quality < 40) motivosSemEntrada.push("Imagem/extração fraca — leitura dos candles pouco confiável.");
  if (imgQ < 45) motivosSemEntrada.push("Imagem ruim — qualidade da captura abaixo do mínimo do laboratório.");
  if (lateral && Math.abs(dispNorm) < 0.1) motivosSemEntrada.push("Mercado neutro — sem direção definida.");
  if (compressed && !breakout) motivosSemEntrada.push("Compressão — aguardar rompimento antes de entrar.");
  if (counterTrend && recoveryOnly) motivosSemEntrada.push("Conflito entre estrutura e fluxo — sinais opostos.");
  for (const v of vetoes) motivosSemEntrada.push(v);
  if (motivosSemEntrada.length === 0 && nota < 60) {
    motivosSemEntrada.push(`Nota final ${nota}/100 abaixo do limiar operacional (60).`);
  }

  const dir = flowDir !== 0 && flowDir === estruturaDir ? flowDir : 0;
  if (dir === 0 && motivosSemEntrada.length === 0) {
    motivosSemEntrada.push("Estrutura e fluxo não confirmam a mesma direção.");
  }

  const sinal: Sinal =
    motivosSemEntrada.length === 0 && dir !== 0 ? (dir > 0 ? "COMPRA" : "VENDA") : "SEM ENTRADA";

  const confianca = Math.round(
    clamp(nota * 0.62 + reading.quality * 0.22 + (dir !== 0 ? 14 : 0) + (aligned ? 6 : 0), 0, 99),
  );

  const vereditoFinal =
    sinal === "SEM ENTRADA"
      ? `SEM ENTRADA no ${input.assetName} — ${motivosSemEntrada[0]} Não forçar operação: dizer "não" também é decisão.`
      : `${sinal} no ${input.assetName} — nota ${nota}/100 e confiança ${confianca}%. ${estruturaDetail} Fluxo e estrutura confirmam a mesma direção; respeitar gestão de risco.`;

  const report: JarvisReport = {
    ativo: input.assetName,
    sinal,
    nota,
    horario: input.horario,
    estrutura,
    fluxo,
    aceleracao,
    contexto,
    priceAction,
    indicadores,
    desaceleracao,
    toposEFundos,
    aumenta,
    reduz,
    aprendizados,
    motivosSemEntrada,
    vereditoFinal,
    ignorados,
    confianca,
    extractionQuality: reading.quality,
    timestamp,
  };

  return { report, reading };
}

function emptyReport(
  input: AnalyzeInput,
  timestamp: number,
  extractionQuality: number,
  ignorados: string,
): JarvisReport {
  const zero = (label: string, weight: number): ComponentScore => ({
    label,
    score: 0,
    weight,
    points: 0,
    detail: "Sem leitura confiável do gráfico.",
  });
  return {
    ativo: input.assetName,
    sinal: "SEM ENTRADA",
    nota: 0,
    horario: input.horario,
    estrutura: zero("ESTRUTURA", 20),
    fluxo: zero("FLUXO", 25),
    aceleracao: zero("ACELERAÇÃO", 20),
    contexto: zero("CONTEXTO", 15),
    priceAction: zero("PRICE ACTION", 10),
    indicadores: zero("INDICADORES", 10),
    desaceleracao: "—",
    toposEFundos: "—",
    aumenta: [],
    reduz: [],
    aprendizados: [],
    motivosSemEntrada: [],
    vereditoFinal: "SEM ENTRADA",
    ignorados,
    confianca: 0,
    extractionQuality,
    timestamp,
  };
}
