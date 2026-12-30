/* ============================================================
   Motor de análise LOCAL — Taxosia Lab "modo puro".
   Extração real de candles (chart.ts) + regras do conhecimento
   acumulado: Dow (LH+quebra), zonas de rejeição, canais (3º toque,
   correção 50–70%), linguagem de candles (comando/impulso/descanso/
   exaustão), sweeps/BOS, W/M, anti-conservadorismo e pontuação
   sem dupla contagem. Sem APIs, sem chaves, sem cotas.
   ============================================================ */

import { computeIndicators, extractCandles, type Candle, type ChartReading } from "./chart";
import { planoDeOperacao, type PlanoMedido, type PlanoOperacao } from "./plano";
import { calibProbability, type CalibModel } from "./calib";
import { CALIB_MODEL } from "./calibModel";

export type Sinal = "COMPRA" | "VENDA" | "SEM ENTRADA";

export interface LearningRule {
  id: string;
  text: string;
  trigger: "compra" | "venda" | "qualquer";
  delta: number;
  createdAt: number;
  /** duração da operação em que a regra foi aprendida ("todas"/ausente = qualquer) */
  duracao?: string;
}

/* ===== DURAÇÃO DA OPERAÇÃO (rodada 14) =====
   ATENÇÃO: a duração NÃO é o tempo gráfico! É quanto tempo a OPERAÇÃO vai
   durar — o sinal prevê onde o preço estará ao fim dela (daqui a 30
   segundos, 1 minuto ou 5 minutos), independente do tempo do gráfico. */
export type DuracaoOp = "30s" | "1m" | "5m";
export const DURACOES: DuracaoOp[] = ["30s", "1m", "5m"];
export const DURACAO_LABEL: Record<DuracaoOp, string> = {
  "30s": "30 SEGUNDOS",
  "1m": "1 MINUTO",
  "5m": "5 MINUTOS",
};
export const DURACAO_PREVISAO: Record<DuracaoOp, string> = {
  "30s": "onde o preço estará daqui a 30 segundos",
  "1m": "onde o preço estará daqui a 1 minuto",
  "5m": "onde o preço estará daqui a 5 minutos",
};
/** Acerto medido por horizonte no backtest (H3/H5/H10, margem 0,15 ATR,
 *  1000+ cenários): 30s = H3, 1m = H5, 5m = H10. Fonte: scripts/backtest.mjs */
export const ACERTO_POR_DURACAO: Record<DuracaoOp, number> = {
  "30s": 68,
  "1m": 75,
  "5m": 81,
};

export interface JournalEntry {
  id: string;
  timestamp: number;
  assetName: string;
  sinal: Sinal;
  nota: number;
  outcome: "WIN" | "LOSS";
  note: string;
  ruleText?: string;
  /** gatilhos que apareceram na análise — base para o refinamento automático */
  gatilhos?: string[];
  /** duração da operação (30s/1m/5m) — o aprendizado é separado por duração */
  duracao?: DuracaoOp;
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
  /** nomes dos gatilhos de price action que dispararam (para o diário/evolução) */
  gatilhos: string[];
  /** qual família de estratégia foi usada (clareza da decisão) */
  estrategia: string;
  /** narrativa vela a vela: papéis dos candles na sequência */
  leituraVela: string;
  /** duração da operação selecionada (30s/1m/5m) — NÃO é o tempo gráfico */
  duracao: DuracaoOp;
  duracaoLabel: string;
  /** o que o sinal prevê: onde o preço estará ao fim da operação */
  previsao: string;
  /** clareza calibrada por duração (%) — acerto medido no horizonte */
  clarezaPorDuracao: Record<DuracaoOp, number>;
  /** estratégia selecionada para cada duração de operação */
  estrategiaPorDuracao: Record<DuracaoOp, string>;
  /** plano de execução medido: stop, alvo, R:R e expectativa (null = não operar) */
  plano: PlanoOperacao | null;
  /** features usadas na probabilidade calibrada (rodada 23) — auditoria/treino */
  calibFeatures?: number[];
  /** índice medido (0–100) quando existe modelo validado para a duração */
  indiceMedido?: number;
  /** de onde vem o índice: amostra, acerto fora da amostra e base */
  indiceFonte?: string;
  /** painel de volume lido no print (participação real) */
  volumeLido?: { painel: boolean; barras: number };
}

export const IGNORADOS =
  "Ignorados (0 impacto): saldo da conta, valor da operação, payout, resultado anterior, emoções, corretora e cores da interface.";

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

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

/* ---------------- ZONAS de rejeição (S/R como faixa) ---------------- */
interface Zone {
  price: number;
  type: "R" | "S";
  touches: number;
}

function buildZones(pv: Pivot[], tol: number): Zone[] {
  const zones: Zone[] = [];
  for (const p of pv) {
    const zt: "R" | "S" = p.type === "H" ? "R" : "S";
    const z = zones.find((z) => z.type === zt && Math.abs(z.price - p.v) <= tol);
    if (z) {
      z.price = (z.price * z.touches + p.v) / (z.touches + 1);
      z.touches++;
    } else {
      zones.push({ price: p.v, type: zt, touches: 1 });
    }
  }
  return zones;
}

function nearestZone(zones: Zone[], type: "R" | "S", ref: number): Zone | null {
  let best: Zone | null = null;
  let bestD = Infinity;
  for (const z of zones) {
    if (z.type !== type) continue;
    const d = type === "R" ? z.price - ref : ref - z.price;
    if (d >= -0.2 && d < bestD) {
      bestD = d;
      best = z;
    }
  }
  return best;
}

/* ---------------- Gatilhos de candle (linguagem) ---------------- */
interface Hit {
  name: string;
  dir: 1 | -1;
  weight: number;
  note: string;
}

export interface AnalyzeInput {
  image?: HTMLImageElement;
  assetName: string;
  horario: string;
  imageQuality: number;
  rules: LearningRule[];
  timestamp?: number;
  /** Injeção de leitura (testes/extração já feita) — se ausente, extrai da imagem. */
  reading?: ChartReading;
  /** Duração da operação (30s/1m/5m) — padrão 1m. NÃO é o tempo gráfico. */
  duracao?: DuracaoOp;
  /** Perfil REAL do usuário (derivado do diário): famílias que ele mais
   *  acerta por duração — o motor prioriza o que funciona para ELE. */
  perfis?: Array<{ family: string; duracao: string; n: number; weightedWinRate: number }>;
  /** Acerto MEDIDO em dados reais do usuário (backtest de CSV), por duração.
   *  Quando presente, substitui a calibração sintética na clareza. */
  acertoBase?: Partial<Record<DuracaoOp, number>>;
  /** plano medido em dados reais do usuário (rodada 22) — substitui o de fábrica */
  planoReal?: Partial<Record<DuracaoOp, PlanoMedido>>;
}

export interface AnalyzeOutput {
  report: JarvisReport;
  reading: ChartReading;
}

export function analyzePrint(input: AnalyzeInput): AnalyzeOutput {
  const timestamp = input.timestamp ?? Date.now();
  const reading =
    input.reading ??
    (input.image
      ? extractCandles(input.image)
      : ({ ok: false, reason: "Sem imagem para analisar.", candles: [], quality: 0 } as ChartReading));
  const ignorados = IGNORADOS;

  /* SEGUNDA OPINIÃO (rodada 23): se a imagem não tem estrutura de gráfico
     de candles, o motor NÃO opina. Foto de macaco, paisagem, livro de
     ofertas e editor de código já foram barrados aqui — antes viravam sinal. */
  if (reading.verify && !reading.verify.isChart) {
    const report = emptyReport(input, timestamp, 0, IGNORADOS);
    const porque = reading.verify.motivos[0] ?? "A imagem não tem estrutura de gráfico de candles.";
    report.motivosSemEntrada.push(porque);
    report.vereditoFinal = `SEM ENTRADA — não reconheci um gráfico de candles nesta imagem. ${porque} Envie um print do painel de preços (velas) da sua corretora.`;
    report.ignorados = IGNORADOS;
    return { report, reading };
  }

  if (!reading.ok || reading.candles.length < 5) {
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
  const contextoReduzido = m < 12;
  /* duração da operação: seleciona estratégias, calibra a clareza e filtra
     as regras aprendidas (aprendizado separado por duração) */
  const duracao: DuracaoOp = input.duracao ?? "1m";

  /* Impulso de Elder (Come Into My Trading Room): tendência (EMA13) +
     momentum (histograma MACD 12-26-9). Verde = proibido vender;
     vermelho = proibido comprar; azul = sem preferência. */
  const impulseUp = ind.ema13Slope > 0 && ind.histNow > ind.histPrev;
  const impulseDown = ind.ema13Slope < 0 && ind.histNow < ind.histPrev;
  const impulseLabel = impulseUp ? "VERDE" : impulseDown ? "VERMELHO" : "AZUL";
  const atrVal = atr(win);
  const rangeVal = Math.max(...closes) - Math.min(...closes) || 1;
  const tol = Math.max(0.6, atrVal * 0.55);

  /* ================= ESTRUTURA (peso 20) — Dow ================= */
  const pv = pivots(closes, Math.max(0.6, atrVal * 0.75));
  const highs = pv.filter((p) => p.type === "H");
  const lows = pv.filter((p) => p.type === "L");
  const hh = highs.length >= 2 && highs[highs.length - 1].v > highs[highs.length - 2].v;
  const hl = lows.length >= 2 && lows[lows.length - 1].v > lows[lows.length - 2].v;
  const lh = highs.length >= 2 && highs[highs.length - 1].v < highs[highs.length - 2].v;
  const ll = lows.length >= 2 && lows[lows.length - 1].v < lows[lows.length - 2].v;

  const disp = closes[m - 1] - closes[0];
  const dispNorm = disp / rangeVal;

  // inclinação (regressão linear) — tendência firme mesmo sem pivôs nítidos
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < m; i++) {
    sx += i;
    sy += closes[i];
    sxx += i * i;
    sxy += i * closes[i];
  }
  const slope = (m * sxy - sx * sy) / Math.max(1, m * sxx - sx * sx);
  const slopeMove = (slope * (m - 1)) / rangeVal;
  const ybar = sy / m;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < m; i++) {
    const yhat = ybar + slope * (i - sx / m);
    ssTot += (closes[i] - ybar) ** 2;
    ssRes += (closes[i] - yhat) ** 2;
  }
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  const slopeUp = slopeMove > 0.2 && r2 > 0.4;
  const slopeDown = slopeMove < -0.2 && r2 > 0.4;

  // reversão de Dow: LH + quebra do fundo da correção anterior (espelhado para baixa)
  const lastLow = lows[lows.length - 1];
  const prevLow = lows[lows.length - 2];
  const lastHigh = highs[highs.length - 1];
  const prevHigh = highs[highs.length - 2];
  const dowReversalDown = lh && !!prevLow && closes[m - 1] < prevLow.v;
  const dowReversalUp = hl && !!prevHigh && closes[m - 1] > prevHigh.v;

  /* Tendência com pullback RASO (backtest: 60% dos pullbacks eram reprovados
     como "sem estrutura" e perdíamos 91–96% de acerto quando entrávamos):
     a correção final devolve menos de 55% do movimento recente, existe
     correção real (≥ 0,35 ATR) e o deslocamento dominante continua de pé. */
  const ext12 = Math.max(...win.slice(-12).map((c) => c.h));
  const low12 = Math.min(...win.slice(-12).map((c) => c.l));
  const base12 = win[Math.max(0, m - 12)].c;
  const legUp = ext12 - base12;
  const legDown = base12 - low12;
  // limiares calibrados pelo backtest (medido, não adivinhado): pullbacks
  // reais retraem 45–85% do movimento recente (mediana 58%), e o que separa
  // pullback de lateral é o DESLOCAMENTO (dispNorm ≥ 0.42 vs ≤ 0.38 em range)
  const pullbackShallowUp =
    legUp > 2.2 * atrVal &&
    ext12 - closes[m - 1] < 0.85 * legUp &&
    ext12 - closes[m - 1] > 0.35 * atrVal &&
    closes[m - 1] > closes[m - 2];
  const pullbackShallowDown =
    legDown > 2.2 * atrVal &&
    closes[m - 1] - low12 < 0.85 * legDown &&
    closes[m - 1] - low12 > 0.35 * atrVal &&
    closes[m - 1] < closes[m - 2];

  /* RANGE com topos e fundos equivalentes (fontes de range trading: "equal
     highs and roughly equal lows" = range, não tendência). Medido por quartos
     da janela: se as máximas dos 4 quartos ficam juntas e os mínimos idem, é
     OSCILAÇÃO — nela o operável é o fade nas bordas (terços externos), nunca
     a entrada por momentum (backtest: entradas de momentum em oscilação
     acertavam 11%; a compra no fundo real do range ganha 84%) */
  const qMax: number[] = [];
  const qMin: number[] = [];
  for (let q = 0; q < 4; q++) {
    const seg = win.slice(Math.floor((q * m) / 4), Math.max(Math.floor(((q + 1) * m) / 4), Math.floor((q * m) / 4) + 1));
    qMax.push(Math.max(...seg.map((c) => c.h)));
    qMin.push(Math.min(...seg.map((c) => c.l)));
  }
  const spreadMax = Math.max(...qMax) - Math.min(...qMax);
  const spreadMin = Math.max(...qMin) - Math.min(...qMin);
  const rangeLike = m >= 16 && spreadMax < 0.5 * rangeVal && spreadMin < 0.5 * rangeVal;

  const trendUp =
    !rangeLike &&
    ((hh && hl && disp > 0) ||
    dowReversalUp ||
    (slopeUp && disp > 0) ||
    (pullbackShallowUp && slopeMove > 0.12 && dispNorm > 0.42));
  const trendDown =
    !rangeLike &&
    ((lh && ll && disp < 0) ||
    dowReversalDown ||
    (slopeDown && disp < 0) ||
    (pullbackShallowDown && slopeMove < -0.12 && dispNorm < -0.42));

  // mercado ACUMULADO (pouca liquidez, sem direção) — não operável
  let flips = 0;
  for (let i = 2; i < m; i++) {
    if (Math.sign(closes[i] - closes[i - 1]) !== Math.sign(closes[i - 1] - closes[i - 2])) flips++;
  }
  const flipRatio = flips / Math.max(m - 2, 1);
  const accumulated = Math.abs(dispNorm) < 0.07 && flipRatio > 0.55;

  const lateral = !trendUp && !trendDown && !accumulated;

  let estruturaScore: number;
  let estruturaDir = 0;
  let estruturaDetail: string;
  if (trendUp) {
    estruturaDir = 1;
    estruturaScore = 54 + (hh ? 12 : 0) + (hl ? 12 : 0) + (slopeUp && !(hh && hl) ? 12 : 0) + clamp(Math.abs(dispNorm) * 40, 0, 18);
    estruturaDetail = `Tendência de alta — ${hh && hl ? "HH/HL" : "inclinação firme (regressão)"}${dowReversalUp ? " (reversão de Dow confirmada: rompeu o topo anterior)" : ""}. Deslocamento ${Math.round(Math.abs(dispNorm) * 100)}% do range.`;
  } else if (trendDown) {
    estruturaDir = -1;
    estruturaScore = 54 + (lh ? 12 : 0) + (ll ? 12 : 0) + (slopeDown && !(lh && ll) ? 12 : 0) + clamp(Math.abs(dispNorm) * 40, 0, 18);
    estruturaDetail = `Tendência de baixa — ${lh && ll ? "LH/LL" : "inclinação firme (regressão)"}${dowReversalDown ? " (reversão de Dow confirmada: rompeu o fundo anterior)" : ""}. Deslocamento ${Math.round(Math.abs(dispNorm) * 100)}% do range.`;
  } else if (accumulated) {
    estruturaScore = 18;
    estruturaDetail = "Mercado acumulado — pouca liquidez, direção indefinida, reações rápidas sem tendência.";
  } else {
    estruturaScore = 30 + clamp(24 - Math.abs(dispNorm) * 50, 0, 24);
    estruturaDetail = "Estrutura lateral — sem HH/HL ou LH/LL claros. Operável apenas nas bordas do range com gatilho de vela.";
  }

  const estrutura: ComponentScore = {
    label: "ESTRUTURA",
    score: Math.round(estruturaScore),
    weight: 20,
    points: Math.round((estruturaScore * 20) / 100),
    detail: estruturaDetail,
  };

  /* ================= ZONAS (S/R como faixa de rejeição) ================= */
  const zones = buildZones(pv, Math.max(tol, atrVal * 0.8));
  const resZone = nearestZone(zones, "R", closes[m - 1]);
  const supZone = nearestZone(zones, "S", closes[m - 1]);
  const atRes = !!resZone && Math.abs(win[m - 1].h - resZone.price) <= tol * 1.4;
  const atSup = !!supZone && Math.abs(win[m - 1].l - supZone.price) <= tol * 1.4;
  const nearZone = atRes || atSup;

  /* ================= FLUXO (peso 25) ================= */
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
  const flowDir = Math.abs(dispNorm) > 0.05 ? Math.sign(disp) : 0;

  let maxAdverse = 0;
  let run = 0;
  for (let i = 1; i < m; i++) {
    const d = (closes[i] - closes[i - 1]) * (flowDir || 1);
    run = d > 0 ? Math.max(0, run) + d : run + d;
    maxAdverse = Math.max(maxAdverse, -run);
  }
  const recoveryRatio = gross > 0 ? 1 - clamp(maxAdverse / gross, 0, 1) : 0;

  const fluxoScore = clamp(24 + efficiency * 42 + control * 22 + recoveryRatio * 16, 0, 100);
  const fluxo: ComponentScore = {
    label: "FLUXO",
    score: Math.round(fluxoScore),
    weight: 25,
    points: Math.round((fluxoScore * 25) / 100),
    detail: `Eficiência ${Math.round(efficiency * 100)}% (distância útil/percurso), controle dos últimos candles ${Math.round(control * 100)}% ${flowDir > 0 ? "dos compradores" : flowDir < 0 ? "dos vendedores" : "neutro"}, recuperação ${Math.round(recoveryRatio * 100)}%.`,
  };

  /* ================= ACELERAÇÃO (peso 20) ================= */
  /* VELOCIDADE à moda VAcc (Scott Cong, Stocks & Commodities 2023):
     média ponderada das taxas de variação — v_i = (C−C_{t−i})/i — e a
     ACELERAÇÃO é a mesma média sobre a série de velocidade. Medida em
     ATR/vela para ser comparável entre ativos. */
  const nVel = Math.min(10, m - 2);
  let vel = 0;
  for (let i = 1; i <= nVel; i++) vel += (closes[m - 1] - closes[m - 1 - i]) / i;
  vel /= Math.max(1, nVel);
  let velPrev = 0;
  if (m - 2 - nVel >= 0) {
    for (let i = 1; i <= nVel; i++) velPrev += (closes[m - 2] - closes[m - 2 - i]) / i;
    velPrev /= Math.max(1, nVel);
  }
  const accel = vel - velPrev;
  const velAtr = vel / Math.max(atrVal, 1e-6);

  const recent5 = win.slice(-5);
  const prev5 = win.slice(-10, -5);
  const bodyRatio =
    mean(prev5.map((c) => c.body)) > 0.01 ? mean(recent5.map((c) => c.body)) / mean(prev5.map((c) => c.body)) : 1;

  let consec = 0;
  for (let i = win.length - 1; i > 0; i--) {
    const dir = win[i].c >= win[i].o ? 1 : -1;
    if (dir === (flowDir || 1)) consec++;
    else break;
  }
  const lastClose = closes[m - 1];
  const prior = win.slice(-13, -1);
  const priorHigh = Math.max(...prior.map((c) => c.h));
  const priorLow = Math.min(...prior.map((c) => c.l));
  const breakout =
    (flowDir >= 0 && lastClose > priorHigh) || (flowDir < 0 && lastClose < priorLow);

  // BOS moderno: fechamento do CORPO além do swing na direção do fluxo
  const lastC = win[m - 1];
  const bosUp = flowDir >= 0 && lastC.c > priorHigh && lastC.c - lastC.o > 0.5 * atrVal;
  const bosDown = flowDir < 0 && lastC.c < priorLow && lastC.o - lastC.c > 0.5 * atrVal;
  const bos = bosUp || bosDown;

  // SWEEP: pavio fura o swing e o corpo fecha de volta (caça a stops)
  const sweepHigh = lastC.h > priorHigh && lastC.c < priorHigh;
  const sweepLow = lastC.l < priorLow && lastC.c > priorLow;
  const sweep = sweepHigh || sweepLow;

  const accelAligned =
    flowDir !== 0 && Math.sign(accel) === flowDir && Math.abs(accel) > 0.03 * atrVal ? 6 : 0;
  const acelScore = clamp(
    26 +
      clamp((bodyRatio - 0.6) * 34, -14, 30) +
      clamp(consec * 5, 0, 20) +
      (breakout ? 16 : 0) +
      (bos ? 10 : 0) +
      accelAligned,
    0,
    100,
  );
  const velLabel =
    Math.abs(velAtr) < 0.05
      ? "próxima de zero"
      : `${Math.abs(velAtr).toFixed(2)} ATR/vela ${velAtr > 0 ? "para cima" : "para baixo"}`;
  const accelLabel =
    Math.abs(accel) < 0.03 * atrVal
      ? "estável"
      : accel > 0
        ? "acelerando"
        : "desacelerando";
  const aceleracao: ComponentScore = {
    label: "ACELERAÇÃO",
    score: Math.round(acelScore),
    weight: 20,
    points: Math.round((acelScore * 20) / 100),
    detail: `Corpos ${bodyRatio >= 1 ? "expandindo" : "reduzindo"} (${bodyRatio.toFixed(2)}×), ${consec} candle(s) no sentido do fluxo${breakout ? ", rompimento do range" : ""}${bos ? " com BOS (corpo fechou além do swing)" : ""}${sweep ? " — sweep de liquidez detectado (pavio furou e fechou de volta)" : ""} Velocidade ${velLabel} (${accelLabel} — VAcc).`,
  };

  /* ================= DESACELERAÇÃO / EXAUSTÃO ================= */
  const wickAvg = mean(recent5.map((c) => c.wickUp + c.wickDown));
  const bodyAvg = mean(recent5.map((c) => c.body));
  const wickRatio = bodyAvg > 0.01 ? wickAvg / bodyAvg : 2;
  const progressRecent = Math.abs(closes[m - 1] - closes[m - Math.min(6, m)]) / 5;
  const progressWindow = Math.abs(disp) / m;
  const stalling = progressRecent < progressWindow * 0.55;

  // CLÍMAX real: vela de força esticada TRAVADA em zona + perda de ritmo (o único veto de exaustão)
  const climax =
    lastC.body > 2 * atrVal &&
    ((flowDir > 0 && atRes && lastC.wickUp > 0.5 * lastC.body) ||
      (flowDir < 0 && atSup && lastC.wickDown > 0.5 * lastC.body)) &&
    stalling;

  const desaceleracao =
    wickRatio > 1.3 || bodyRatio < 0.75 || stalling
      ? `Sinais de cansaço: ${stalling ? "perda de ritmo, " : ""}pavios/corpo de ${wickRatio.toFixed(1)}×, corpos ${bodyRatio < 1 ? "menores" : "estáveis"}${climax ? ". CLÍMAX: vela de força esticada travada na zona — últimas forças, esperar correção" : ". Cansaço NÃO é reversão"}.`
      : "Sem sinais de exaustão — ritmo preservado.";

  /* ================= TOPOS E FUNDOS ================= */
  const posOf = (v: number) => Math.round(clamp(((v - Math.min(...closes)) / rangeVal) * 100, 0, 100));
  const toposEFundos = `Último topo em ${lastHigh ? posOf(lastHigh.v) + "%" : "—"} e último fundo em ${lastLow ? posOf(lastLow.v) + "%" : "—"} do range · padrão ${trendUp ? "HH/HL (alta)" : trendDown ? "LH/LL (baixa)" : accumulated ? "acumulado" : "lateral"}${resZone ? ` · resistência ~${posOf(resZone.price)}% (${resZone.touches} toque(s))` : ""}${supZone ? ` · suporte ~${posOf(supZone.price)}% (${supZone.touches} toque(s))` : ""}.`;

  /* ================= PRICE ACTION — linguagem dos candles ================= */
  const prev = win[m - 2];
  const hits: Hit[] = [];

  /* Padrões com pesos calibrados pelas estatísticas de Bulkowski
     (Encyclopedia of Candlestick Charts, ~4,7M candles diários):
     servem como peso RELATIVO entre padrões — ver docs/conhecimento-trading.md */

  // REGRA DOS TERÇOS do range (range trading): terço de baixo é onde se procura
  // compra, terço de cima venda, o meio do range não opera ("entering midway
  // produces poor reward to risk"). A localização vale por si — inclusive como
  // alternativa à zona marcada, que é imperfeita (evidência do backtest: a
  // compra no fundo real do range ganha 75% no cenário puro)
  const wHi = Math.max(...win.map((c) => c.h));
  const wLo = Math.min(...win.map((c) => c.l));
  const posInWin = (closes[m - 1] - wLo) / (wHi - wLo || 1);
  const inBottomThird = posInWin <= 0.34;
  const inTopThird = posInWin >= 0.66;

  // martelo/pin bar na zona (60% de reversão; exige queda anterior e
  // pouco pavio superior — táticas do próprio Bulkowski, cap. do martelo)
  const wickBuy = lastC.wickDown >= 2 * Math.max(lastC.body, 0.05 * atrVal);
  const wickSell = lastC.wickUp >= 2 * Math.max(lastC.body, 0.05 * atrVal);
  const priorDecline = win.slice(-4, -1).filter((c) => c.c < c.o).length >= 2 || flowDir < 0;
  const priorRise = win.slice(-4, -1).filter((c) => c.c > c.o).length >= 2 || flowDir > 0;
  const cleanTop = lastC.wickUp <= 0.35 * Math.max(lastC.body, 0.4);
  const cleanBottom = lastC.wickDown <= 0.35 * Math.max(lastC.body, 0.4);
  if ((atSup || priorDecline) && wickBuy) {
    // qualidade do pin bar: pavio >= 2/3 do corpo total da vela (fonte: Daily
    // Price Action) — configuração mais limpa, peso maior
    const strongPin = lastC.wickDown >= (2 / 3) * (lastC.body + lastC.wickUp + lastC.wickDown);
    const w = Math.min(20, (priorDecline && cleanTop ? 18 : 11) + (strongPin ? 2 : 0));
    hits.push({
      name: atSup ? "martelo/pin bar no suporte" : "martelo/pin bar (rejeição de fundo)",
      dir: 1,
      weight: w,
      note:
        w > 15
          ? "queda anterior + pavio inferior 2× o corpo + sem pavio superior (configuração clássica)"
          : "rejeição de compra, sem a configuração completa do martelo",
    });
  }
  if ((atRes || priorRise) && wickSell) {
    // estrela cadente: só 59% nas medições — peso reduzido ("superestimada")
    const strongPinS = lastC.wickUp >= (2 / 3) * (lastC.body + lastC.wickUp + lastC.wickDown);
    const w = Math.min(18, (priorRise && cleanBottom ? 15 : 9) + (strongPinS ? 2 : 0));
    hits.push({ name: atRes ? "estrela cadente na resistência" : "estrela cadente (rejeição de topo)", dir: -1, weight: w, note: "rejeição de venda (padrão mediano nas estatísticas)" });
  }

  // engolimento em zona (de baixa reverte 79% > de alta 63%; contra a
  // tendência primária o desempenho cai — desconto aplicado)
  if (prev) {
    const bullEngulf = lastC.c > lastC.o && prev.c < prev.o && lastC.body > 1.5 * prev.body && lastC.c >= prev.o && lastC.o <= prev.c;
    const bearEngulf = lastC.c < lastC.o && prev.c > prev.o && lastC.body > 1.5 * prev.body && lastC.c <= prev.o && lastC.o >= prev.c;
    const tall = lastC.body > 1.25 * atrVal;
    const primaryOk = (dir: number) => estruturaDir === 0 || estruturaDir === dir;
    if ((bullEngulf && (atSup || flowDir > 0)) || (bullEngulf && sweepLow)) {
      const w = Math.round((18 + (tall ? 4 : 0)) * (primaryOk(1) ? 1 : 0.65));
      hits.push({ name: "engolimento de alta", dir: 1, weight: w, note: `compradores absorveram a vela anterior${tall ? " (corpo alto — performa melhor)" : ""}${primaryOk(1) ? "" : " — contra a tendência primária (desconto)"}` });
    }
    if ((bearEngulf && (atRes || flowDir < 0)) || (bearEngulf && sweepHigh)) {
      const w = Math.round((20 + (tall ? 4 : 0)) * (primaryOk(-1) ? 1 : 0.65));
      hits.push({ name: "engolimento de baixa", dir: -1, weight: w, note: `vendedores absorveram a vela anterior (padrão forte nas estatísticas: 79%)${primaryOk(-1) ? "" : " — contra a tendência primária (desconto)"}` });
    }
  }

  // Three Outside Up/Down: engolimento + vela de confirmação fechando além
  // (63% → 75% de reversão nas medições — confirmar importa)
  if (m >= 3) {
    const p2 = win[m - 3];
    const e2 = win[m - 2];
    const conf = win[m - 1];
    const bull2 = e2.c > e2.o && p2.c < p2.o && e2.body > 1.5 * p2.body && e2.c >= p2.o && e2.o <= p2.c;
    const bear2 = e2.c < e2.o && p2.c > p2.o && e2.body > 1.5 * p2.body && e2.c <= p2.o && e2.o >= p2.c;
    if (bull2 && conf.c > e2.h && conf.c > conf.o) {
      hits.push({ name: "engolimento de alta confirmado (three outside up)", dir: 1, weight: 26, note: "confirmação fechou acima do padrão — 75% nas medições" });
    }
    if (bear2 && conf.c < e2.l && conf.c < conf.o) {
      hits.push({ name: "engolimento de baixa confirmado (three outside down)", dir: -1, weight: 26, note: "confirmação fechou abaixo do padrão — os engolimentos confirmados são os mais fortes" });
    }
  }

  // COMANDO: corpo grande com pouco pavio em zona/fundo de canal
  const comando = lastC.body > 1.25 * atrVal && lastC.wickUp + lastC.wickDown < 0.8 * lastC.body;
  if (comando && atSup && lastC.c > lastC.o) hits.push({ name: "vela de comando de alta", dir: 1, weight: 20, note: "corpo de força confirmando o suporte" });
  if (comando && atRes && lastC.c < lastC.o) hits.push({ name: "vela de comando de baixa", dir: -1, weight: 20, note: "corpo de força confirmando a resistência" });

  /* ===== Base ampliada de estratégias (Rodada 6) — "tem estratégia para
     cada coisa": mais gatilhos = mais situações operáveis = mais sinais ===== */

  // 1. Rejeição de zona com corpo a favor ("strong close well off the lows"):
  //    a confirmação de bounce do range trading NÃO exige padrão clássico
  const bounceBuy = lastC.c > lastC.o && lastC.body >= 0.35 * atrVal && lastC.wickDown >= 0.2 * lastC.body;
  const bounceSell = lastC.c < lastC.o && lastC.body >= 0.35 * atrVal && lastC.wickUp >= 0.2 * lastC.body;
  if (bounceBuy && (atSup || inBottomThird)) hits.push({ name: "rejeição de suporte com corpo a favor", dir: 1, weight: 15, note: "fechamento forte longe da mínima no suporte — confirmação de bounce, não exige padrão clássico" });
  if (bounceSell && (atRes || inTopThird)) hits.push({ name: "rejeição de resistência com corpo a favor", dir: -1, weight: 15, note: "fechamento forte longe da máxima na resistência — confirmação de rejeição" });

  // 2. Turtle Soup (Connors & Raschke, "Street Smarts" 1995): a varredura
  //    FALHA — o pavio rompe o nível, o corpo volta a fechar por dentro —
  //    é a entrada provada do rompimento falso. REGRA DAS FONTES: nunca na
  //    contra-mão do fluxo maior ("Turtle Soup contra a tendência é pegar
  //    moedas na frente do trem"; numa alta, varredura do topo é entrega)
  if (sweepLow && lastC.c > lastC.o && flowDir >= 0) hits.push({ name: "varredura de liquidez com retorno (turtle soup)", dir: 1, weight: 18, note: "stops abaixo absorvidos e corpo volta por dentro — a falha do rompimento é compra" });
  if (sweepHigh && lastC.c < lastC.o && flowDir <= 0) hits.push({ name: "varredura de liquidez com retorno (turtle soup)", dir: -1, weight: 18, note: "stops acima absorvidos e corpo volta por dentro — a falha do rompimento é venda" });

  // 3. Reversão de duas velas (2BR — price action): vela forte contra seguida
  //    de vela forte a favor = rejeição clara do movimento anterior
  const strongPrevSell = prev.c < prev.o && prev.body >= 0.8 * atrVal;
  const strongPrevBuy = prev.c > prev.o && prev.body >= 0.8 * atrVal;
  const strongNowBuy = lastC.c > lastC.o && lastC.body >= 0.8 * atrVal;
  const strongNowSell = lastC.c < lastC.o && lastC.body >= 0.8 * atrVal;
  if (strongPrevSell && strongNowBuy) {
    const ctx = atSup || priorDecline;
    hits.push({ name: "reversão de duas velas (2BR) de alta", dir: 1, weight: ctx ? 17 : 12, note: ctx ? "duas velas fortes em sentidos opostos — rejeição clara da queda" : "rejeição de queda — sem contexto de zona/tendência (desconto)" });
  }
  if (strongPrevBuy && strongNowSell) {
    const ctx = atRes || priorRise;
    hits.push({ name: "reversão de duas velas (2BR) de baixa", dir: -1, weight: ctx ? 17 : 12, note: ctx ? "duas velas fortes em sentidos opostos — rejeição clara da alta" : "rejeição de alta — sem contexto de zona/tendência (desconto)" });
  }

  // 4. RSI extremo NA BORDA (range trading: "RSI é o indicador mais eficaz em
  //    condições de range; o filtro é a localização — o extremo só conta na
  //    borda"). Com virada da vela vale mais (14); sem virada, o próprio
  //    extremo + localização já é a estratégia de reversão à média (12)
  const rsiEdge = Math.round(ind.rsi);
  const lastStrongRed = lastC.c < lastC.o && lastC.body > 0.6 * atrVal;
  const lastStrongGreen = lastC.c > lastC.o && lastC.body > 0.6 * atrVal;
  if (rsiEdge <= 32 && (atSup || inBottomThird) && !lastStrongRed) {
    hits.push({ name: `RSI ${rsiEdge} sobrevendido na borda`, dir: 1, weight: lastC.c >= lastC.o ? 14 : 12, note: "extremo do oscilador + suporte/terço inferior — reversão à média do range (o empurrão para o fundo perde força)" });
  }
  if (rsiEdge >= 68 && (atRes || inTopThird) && !lastStrongGreen) {
    hits.push({ name: `RSI ${rsiEdge} sobrecomprado na borda`, dir: -1, weight: lastC.c <= lastC.o ? 14 : 12, note: "extremo do oscilador + resistência/terço superior — reversão à média do range (o empurrão para o topo perde força)" });
  }

  // 6. Empurrão que ESTACOU na borda (range trading: o oscilador/ritmo mostra
  //    quando o empurrão para o fundo/topo parou — corpos menores em sequência
  //    na borda = o lado forte perdeu o controle, entrada de reversão à média)
  const b2 = win[m - 3];
  const stallAtLow =
    inBottomThird &&
    b2.c < b2.o && prev.c < prev.o &&
    lastC.body < prev.body && prev.body < b2.body &&
    !(lastC.c < lastC.o && lastC.body > 0.8 * atrVal);
  const stallAtHigh =
    inTopThird &&
    b2.c > b2.o && prev.c > prev.o &&
    lastC.body < prev.body && prev.body < b2.body &&
    !(lastC.c > lastC.o && lastC.body > 0.8 * atrVal);
  if (stallAtLow) hits.push({ name: "empurrão de baixa estacado na borda", dir: 1, weight: 12, note: "três velas de baixa com corpos decrescentes no terço inferior — o empurrão perdeu o controle" });
  if (stallAtHigh) hits.push({ name: "empurrão de alta estacado na borda", dir: -1, weight: 12, note: "três velas de alta com corpos decrescentes no terço superior — o empurrão perdeu o controle" });

  // 7. Fechamento NA BORDA (range trading: "espere o candle na borda fechar —
  //    o fechamento já é a confirmação", com stop além da extremidade).
  //    MEDIDO no backtest: fechamento no terço externo sem vela de força
  //    contrária ganha 78% no cenário de range realista
  // o fechamento na borda vale em LATERAL e em tendência FRACA (onde a
  // leitura de rumo não é firme) — nunca contra uma tendência consolidada;
  // a zona-média do range NÃO opera (medido: piora o acerto)
  const weakContext = lateral || !(Math.abs(dispNorm) > 0.5 || ((slopeUp || slopeDown) && r2 > 0.6));
  if (weakContext && inBottomThird && !lastStrongRed) hits.push({ name: "fechamento na borda inferior do range", dir: 1, weight: 12, note: "o fechamento na borda é a confirmação do range trading (stop além da mínima) — 78% medido" });
  if (weakContext && inTopThird && !lastStrongGreen) hits.push({ name: "fechamento na borda superior do range", dir: -1, weight: 12, note: "o fechamento na borda é a confirmação do range trading (stop além da máxima) — 78% medido" });

  // 5. Rompimento de inside bar (compressão resolvida a favor do fluxo)
  const m3 = win[m - 3];
  const insidePrev = !!m3 && prev.h < m3.h && prev.l > m3.l;
  if (insidePrev && strongNowBuy && flowDir >= 0) hits.push({ name: "rompimento de inside bar de alta", dir: 1, weight: 15, note: "compressão resolvida a favor — continuação" });
  if (insidePrev && strongNowSell && flowDir <= 0) hits.push({ name: "rompimento de inside bar de baixa", dir: -1, weight: 15, note: "compressão resolvida contra — continuação" });

  // TRÊS SOLDADOS BRANCOS / TRÊS CORVOS NEGROS (82% / 78% — padrões de
  // 3 velas estão no topo das medições)
  const last3b = win.slice(-3);
  const bodyMin3 = 0.8 * atrVal;
  const nearExtreme = (c: Candle, up: boolean) =>
    up ? c.c >= c.h - 0.3 * Math.max(c.h - c.l, 0.01) : c.c <= c.l + 0.3 * Math.max(c.h - c.l, 0.01);
  const soldiers = last3b.length === 3 && last3b.every((c) => c.c > c.o && c.body >= bodyMin3 && nearExtreme(c, true));
  const crows = last3b.length === 3 && last3b.every((c) => c.c < c.o && c.body >= bodyMin3 && nearExtreme(c, false));
  if (soldiers) hits.push({ name: "três soldados brancos", dir: 1, weight: 24, note: "3 velas fortes seguidas — padrão de topo nas estatísticas (82%)" });
  if (crows) hits.push({ name: "três corvos negros", dir: -1, weight: 24, note: "3 velas fortes seguidas — padrão de topo nas estatísticas (78%)" });

  // DESCANSO: doji/quase-doji com extremos após série de forças = CONTINUAÇÃO
  // (doji isolado ≈ moeda — só vale como pausa dentro de uma série forte)
  const bothWicks =
    lastC.wickUp + lastC.wickDown > 0 &&
    lastC.wickUp >= 0.3 * (lastC.wickUp + lastC.wickDown) &&
    lastC.wickDown >= 0.3 * (lastC.wickUp + lastC.wickDown);
  const descanso =
    lastC.body < 0.35 * atrVal && lastC.wickUp + lastC.wickDown > 1.1 * atrVal && bothWicks && consec >= 3;
  if (descanso && flowDir !== 0) hits.push({ name: "vela de descanso", dir: flowDir > 0 ? 1 : -1, weight: 12, note: "pausa após série de forças → continuação" });

  // W (fundo duplo) / M (topo duplo)
  const l1 = lows[lows.length - 2];
  const l2 = lows[lows.length - 1];
  const h1 = highs[highs.length - 2];
  const h2 = highs[highs.length - 1];
  if (l1 && l2 && Math.abs(l1.v - l2.v) <= 0.6 * atrVal) {
    const midHigh = Math.max(...win.slice(l1.i, l2.i + 1).map((c) => c.h));
    if (closes[m - 1] > midHigh) hits.push({ name: "W (fundo duplo)", dir: 1, weight: 24, note: "suporte testado 2× e rompimento do topo do meio" });
  }
  if (h1 && h2 && Math.abs(h1.v - h2.v) <= 0.6 * atrVal) {
    const midLow = Math.min(...win.slice(h1.i, h2.i + 1).map((c) => c.l));
    if (closes[m - 1] < midLow) hits.push({ name: "M (topo duplo)", dir: -1, weight: 24, note: "resistência testada 2× e quebra do fundo do meio" });
  }

  // CORREÇÃO 50–70% da vela de força (regra do material 2)
  let corrected5070 = false;
  for (let k = Math.max(1, m - 8); k < m - 1; k++) {
    const f = win[k];
    if (f.body < 1.5 * atrVal) continue;
    const buyForce = f.c > f.o;
    const top = buyForce ? f.c : f.o;
    const bot = buyForce ? f.o : f.c;
    const seg = win.slice(k + 1);
    if (buyForce && flowDir >= 0) {
      const minLow = Math.min(...seg.map((c) => c.l));
      const retr = (top - minLow) / Math.max(f.body, 1e-6);
      if (retr >= 0.45 && retr <= 0.75 && closes[m - 1] > minLow) corrected5070 = true;
    } else if (!buyForce && flowDir <= 0) {
      const maxHigh = Math.max(...seg.map((c) => c.h));
      const retr = (maxHigh - bot) / Math.max(f.body, 1e-6);
      if (retr >= 0.45 && retr <= 0.75 && closes[m - 1] < maxHigh) corrected5070 = true;
    }
  }
  if (corrected5070 && flowDir !== 0) {
    hits.push({ name: "correção 50–70% da vela de força", dir: flowDir > 0 ? 1 : -1, weight: 20, note: "pullback clássico sobre a zona rompida — gatilho de continuação" });
  }

  // 3º toque de canal/suporte com gatilho
  const thirdTouchBuy = supZone !== null && supZone.touches >= 3 && (wickBuy || comando && lastC.c > lastC.o || hits.some((h) => h.dir === 1));
  const thirdTouchSell = resZone !== null && resZone.touches >= 3 && (wickSell || comando && lastC.c < lastC.o || hits.some((h) => h.dir === -1));
  if (thirdTouchBuy) hits.push({ name: "3º toque do suporte com gatilho", dir: 1, weight: 16, note: "reteste maduro da zona — gatilho de canal" });
  if (thirdTouchSell) hits.push({ name: "3º toque da resistência com gatilho", dir: -1, weight: 16, note: "reteste maduro da zona — gatilho de canal" });

  /* ===== MATERIAL 3 — OPERACIONAL VELA A VELA (gatilhos do e-book) ===== */

  // HARAMI de continuação: vela de força + harami dentro dela, na tendência =
  // compressão para continuar. "Não pegar travado em S/R" (regra do material).
  const haramiInside =
    lastC.h <= prev.h && lastC.l >= prev.l && lastC.body < 0.5 * prev.body && prev.body >= 1.2 * bodyAvg;
  // pin bar de rejeição dentro do harami não é compressão — é rejeição
  const haramiPin = wickBuy || wickSell;
  // "não pegar travado em S/R": parede de MÚLTIPLOS toques recusa o harami;
  // um swing de 1 toque recém-criado pela vela de força não é parede
  const wallBuy = atRes && (resZone?.touches ?? 0) >= 2;
  const wallSell = atSup && (supZone?.touches ?? 0) >= 2;
  if (haramiInside && !haramiPin && prev.c > prev.o && flowDir >= 0 && !wallBuy)
    hits.push({ name: "harami de continuação de alta", dir: 1, weight: 13, note: "vela de força + harami dentro dela na tendência — compressão para continuar (material vela a vela)" });
  if (haramiInside && !haramiPin && prev.c < prev.o && flowDir <= 0 && !wallSell)
    hits.push({ name: "harami de continuação de baixa", dir: -1, weight: 13, note: "vela de força + harami dentro dela na tendência — compressão para continuar (material vela a vela)" });

  // CORPO COM CORPO (simetria de reversão): vela esticada deixa rejeição
  // (pavio) e a seguinte "trava corpo com corpo" — corpos sobrepostos em
  // simetria = reversão (material vela a vela, seção de reversões)
  const prevBodyTop = Math.max(prev.o, prev.c);
  const prevBodyBot = Math.min(prev.o, prev.c);
  const lastBodyTop = Math.max(lastC.o, lastC.c);
  const lastBodyBot = Math.min(lastC.o, lastC.c);
  const bodyOv = Math.min(prevBodyTop, lastBodyTop) - Math.max(prevBodyBot, lastBodyBot);
  const bodySym = bodyOv >= 0.55 * Math.min(prev.body, lastC.body) && lastC.body >= 0.5 * atrVal;
  // "esticada" = quase o dobro do corpo médio recente (medida RELATIVA — o
  // material define visualmente, e tamanhos absolutos variam por ativo)
  const prevRedStretch = prev.body >= 1.7 * bodyAvg && prev.c < prev.o && prev.wickDown >= 0.3 * prev.body;
  const prevGreenStretch = prev.body >= 1.7 * bodyAvg && prev.c > prev.o && prev.wickUp >= 0.3 * prev.body;
  if (prevRedStretch && lastC.c > lastC.o && bodySym && (atSup || priorDecline))
    hits.push({ name: "corpo com corpo (simetria de reversão de alta)", dir: 1, weight: 16, note: "queda esticada com rejeição + a seguinte trava corpo com corpo em simetria — reversão do material vela a vela" });
  if (prevGreenStretch && lastC.c < lastC.o && bodySym && (atRes || priorRise))
    hits.push({ name: "corpo com corpo (simetria de reversão de baixa)", dir: -1, weight: 16, note: "alta esticada com rejeição + a seguinte trava corpo com corpo em simetria — reversão do material vela a vela" });

  // ENTREGA FUTURA: pavio de pressão a favor do fluxo com ESPAÇO livre até a
  // próxima região = o preço vai "entregar" na direção do pavio. TRAVADA em
  // suporte/resistência não entra (regra expressa do material)
  // Leitura de pavios do material: o pavio OPPOSTo à tendência mostra a
  // PRESSÃO do lado da tendência (na baixa, o pavio superior = vendedores
  // empurraram de cima; o pavio inferior = rejeição do comprador). Pressão
  // mais forte que a rejeição + sem região barrando = ENTREGA FUTURA (o
  // preço segue para o alvo). O martelo (pavio inferior na queda) é rejeição
  // — NÃO é entrega de baixa.
  const roomUp = resZone === null || resZone.price - lastC.c > 0.8 * atrVal;
  const roomDown = supZone === null || lastC.c - supZone.price > 0.8 * atrVal;
  const pressUp = lastC.wickDown >= 0.9 * lastC.body && lastC.wickDown > 1.6 * lastC.wickUp;
  const pressDown = lastC.wickUp >= 0.9 * lastC.body && lastC.wickUp > 1.6 * lastC.wickDown;
  if (flowDir > 0 && pressUp && roomUp && !atRes)
    hits.push({ name: "entrega futura de alta (pressão do comprador)", dir: 1, weight: 13, note: "pavio inferior mostra a pressão do comprador mais forte que a rejeição e há espaço até a região — o preço vai entregar para cima (material vela a vela)" });
  if (flowDir < 0 && pressDown && roomDown && !atSup)
    hits.push({ name: "entrega futura de baixa (pressão do vendedor)", dir: -1, weight: 13, note: "pavio superior mostra a pressão do vendedor mais forte que a rejeição e há espaço até a região — o preço vai entregar para baixo (material vela a vela)" });

  // 3 PRA 1 (probabilidade do material): três velas da mesma cor e a quarta
  // tende a reverter. O material exige confluência e análise — nunca isolado.
  // Corpos MODERADOS apenas (três velas FORTES são soldados/corvos = 82%/78%
  // de CONTINUAÇÃO nas medições) e só na borda contra a série, em contexto fraco.
  const seq3red = win.slice(-3).every((c) => c.c < c.o) && win.slice(-3).every((c) => c.body < 0.8 * atrVal);
  const seq3green = win.slice(-3).every((c) => c.c > c.o) && win.slice(-3).every((c) => c.body < 0.8 * atrVal);
  if (seq3red && weakContext && (atSup || inBottomThird) && !lastStrongRed)
    hits.push({ name: "3 pra 1 (três baixas → quarta tende a alta)", dir: 1, weight: 12, note: "probabilidade vela a vela: três velas da cor e a quarta reverte — só com confluência de borda (nunca isolada)" });
  if (seq3green && weakContext && (atRes || inTopThird) && !lastStrongGreen)
    hits.push({ name: "3 pra 1 (três altas → quarta tende a baixa)", dir: -1, weight: 12, note: "probabilidade vela a vela: três velas da cor e a quarta reverte — só com confluência de borda (nunca isolada)" });

  // RETRAÇÃO À MÉDIA 5 (EMA5 do material): após vela de força rompendo,
  // esperar o preço voltar e tocar a média 5 — gatilho de retração
  let ema5 = closes[0];
  for (const c of closes) ema5 = ema5 + (c - ema5) * (2 / 6);
  const touchedEma5 = lastC.l <= ema5 && lastC.h >= ema5;
  const hadBreakCandle = win
    .slice(-4, -1)
    .some((c) => c.body >= 1.5 * bodyAvg && ((flowDir > 0 && c.c > c.o) || (flowDir < 0 && c.c < c.o)));
  if (flowDir > 0 && hadBreakCandle && touchedEma5 && lastC.c > lastC.o && !atRes)
    hits.push({ name: "retração à média 5 (gatilho EMA5)", dir: 1, weight: 14, note: "após a vela de força, o preço voltou a tocar a EMA 5 — gatilho de retração do material vela a vela" });
  if (flowDir < 0 && hadBreakCandle && touchedEma5 && lastC.c < lastC.o && !atSup)
    hits.push({ name: "retração à média 5 (gatilho EMA5)", dir: -1, weight: 14, note: "após a vela de força, o preço voltou a tocar a EMA 5 — gatilho de retração do material vela a vela" });

  /* ===== CATÁLOGO AMPLIADO — padrões clássicos + indicadores reais =====
     (linha perfurante, nuvem negra, três métodos, Bollinger, Estocástico,
     MACD e cruzamento de médias — todos calculados dos próprios candles) */

  // Bandas de Bollinger (20, 2σ) e squeeze (compressão de volatilidade)
  let bbMid = 0;
  let bbSigma = 0;
  {
    const nBb = Math.min(20, closes.length);
    const seg = closes.slice(-nBb);
    bbMid = seg.reduce((a2, b2) => a2 + b2, 0) / nBb;
    bbSigma = Math.sqrt(seg.reduce((a2, b2) => a2 + (b2 - bbMid) ** 2, 0) / nBb);
  }
  const bbPos = bbSigma > 0 ? (lastC.c - bbMid) / (2 * bbSigma) : 0;
  const sigmaAt = (end: number) => {
    const seg = closes.slice(Math.max(0, end - 20), end);
    const mid = seg.reduce((a2, b2) => a2 + b2, 0) / seg.length;
    return Math.sqrt(seg.reduce((a2, b2) => a2 + (b2 - mid) ** 2, 0) / seg.length);
  };
  const sigmaRecent = sigmaAt(Math.max(6, closes.length - 1));
  const sigmaOld = sigmaAt(Math.max(6, closes.length - 11));
  const squeeze = sigmaOld > 0 && sigmaRecent < 0.78 * sigmaOld;

  // Estocástico %K(14) e %D (média do %K de 3 velas atrás)
  let stochK = 50;
  let stochD = 50;
  {
    const nS = Math.min(14, win.length);
    const seg = win.slice(-nS);
    const hhS = Math.max(...seg.map((c) => c.h));
    const llS = Math.min(...seg.map((c) => c.l));
    stochK = hhS > llS ? ((lastC.c - llS) / (hhS - llS)) * 100 : 50;
    const segD = win.slice(-Math.min(14, win.length - 3), -3);
    if (segD.length) {
      const hhD = Math.max(...segD.map((c) => c.h));
      const llD = Math.min(...segD.map((c) => c.l));
      const cD = win[win.length - 4]?.c ?? lastC.c;
      stochD = hhD > llD ? ((cD - llD) / (hhD - llD)) * 100 : 50;
    }
  }

  // séries de MACD (12,26,9) e EMA9/21 para cruzamentos e divergências
  const emaSeriesLocal = (arr: number[], period: number): number[] => {
    const k = 2 / (period + 1);
    const out: number[] = [];
    let prev = arr[0];
    for (const v of arr) {
      prev = prev + (v - prev) * k;
      out.push(prev);
    }
    return out;
  };
  const e12 = emaSeriesLocal(closes, 12);
  const e26 = emaSeriesLocal(closes, 26);
  const macdLine = closes.map((_, i) => e12[i] - e26[i]);
  const macdSignal = emaSeriesLocal(macdLine, 9);
  const macdHist = macdLine.map((v, i) => v - macdSignal[i]);
  const e9s = emaSeriesLocal(closes, 9);
  const e21s = emaSeriesLocal(closes, 21);
  const emaDiffNow = e9s[e9s.length - 1] - e21s[e21s.length - 1];
  const emaDiffBack = e9s[e9s.length - 3] - e21s[e21s.length - 3];

  // 1. Cruzamento de EMA9/EMA21 (cruzamento de médias — clássico de binárias)
  if (Math.sign(emaDiffNow) !== Math.sign(emaDiffBack) && Math.abs(emaDiffNow) > 0.02 * atrVal) {
    const dirCross = emaDiffNow > 0 ? 1 : -1;
    if (flowDir === 0 || Math.sign(flowDir) === dirCross)
      hits.push({ name: `cruzamento de médias (EMA9×EMA21) de ${dirCross > 0 ? "alta" : "baixa"}`, dir: dirCross, weight: 12, note: "as médias se cruzaram na direção do fluxo — gatilho clássico de continuação/reversão" });
  }

  // 2. MACD: histograma virando a favor (momento muda de sinal com o fluxo)
  if (
    flowDir !== 0 &&
    Math.sign(macdHist[macdHist.length - 1]) !== Math.sign(macdHist[macdHist.length - 2]) &&
    Math.sign(macdHist[macdHist.length - 1]) === Math.sign(flowDir)
  )
    hits.push({ name: `MACD: histograma virando de ${flowDir > 0 ? "alta" : "baixa"}`, dir: flowDir > 0 ? 1 : -1, weight: 11, note: "o momento (MACD) mudou de sinal na direção do fluxo — confirmação de momento" });

  // 3. Divergência de MACD (preço novo extremo, momento não acompanha)
  {
    const nDiv = Math.min(12, closes.length - 2);
    const seg = closes.slice(-nDiv);
    const histSeg = macdHist.slice(-nDiv);
    const priceUp = lastC.c > Math.max(...seg.slice(0, -1));
    const priceDn = lastC.c < Math.min(...seg.slice(0, -1));
    const histUp = macdHist[macdHist.length - 1] > Math.max(...histSeg.slice(0, -1));
    const histDn = macdHist[macdHist.length - 1] < Math.min(...histSeg.slice(0, -1));
    if (priceUp && !histUp && (atRes || inTopThird) && flowDir > 0)
      hits.push({ name: "divergência de MACD (topo)", dir: -1, weight: 13, note: "o preço marcou máximo nova mas o momento não — o movimento enfraquece" });
    if (priceDn && !histDn && (atSup || inBottomThird) && flowDir < 0)
      hits.push({ name: "divergência de MACD (fundo)", dir: 1, weight: 13, note: "o preço marcou mínima nova mas o momento não — a queda enfraquece" });
  }

  // 4. Bandas de Bollinger: reversão à banda + rompimento após squeeze
  if (bbPos <= -1 && (atSup || inBottomThird) && !lastStrongRed)
    hits.push({ name: "reversão à banda inferior de Bollinger", dir: 1, weight: 12, note: "fechamento fora da banda inferior + suporte — o preço volta à média das bandas" });
  if (bbPos >= 1 && (atRes || inTopThird) && !lastStrongGreen)
    hits.push({ name: "reversão à banda superior de Bollinger", dir: -1, weight: 12, note: "fechamento fora da banda superior + resistência — o preço volta à média das bandas" });
  if (squeeze && lastC.body > 1.1 * atrVal)
    hits.push({ name: "rompimento após squeeze de Bollinger", dir: lastC.c >= lastC.o ? 1 : -1, weight: 13, note: "volatilidade comprimida resolve com vela de força — expansão de momento" });

  // 5. Estocástico: cruzamento nas extremidades
  if (stochK <= 22 && stochK > stochD && (atSup || inBottomThird) && !lastStrongRed)
    hits.push({ name: "estocástico cruzando da sobrevenda", dir: 1, weight: 11, note: "%K cruza o %D na sobrevenda com suporte — reversão à média clássica" });
  if (stochK >= 78 && stochK < stochD && (atRes || inTopThird) && !lastStrongGreen)
    hits.push({ name: "estocástico cruzando da sobrecompra", dir: -1, weight: 11, note: "%K cruza o %D na sobrecompra com resistência — reversão à média clássica" });

  // 6. Linha perfurante (piercing) / nuvem negra (dark cloud) — reversões de
  //    duas velas com abertura além do extremo e fechamento além do meio do corpo
  {
    const midPrev = prev ? (prev.o + prev.c) / 2 : 0;
    const prevBody = prev ? Math.abs(prev.c - prev.o) : 0;
    const tolMid = prevBody * 0.08;
    const tolExt = prevBody * 0.05;
    const piercing =
      prev && prev.c < prev.o && lastC.c > lastC.o && lastC.o < prev.l + tolExt && lastC.c > midPrev - tolMid && lastC.c < prev.o + tolExt;
    const darkCloud =
      prev && prev.c > prev.o && lastC.c < lastC.o && lastC.o > prev.h - tolExt && lastC.c < midPrev + tolMid && lastC.c > prev.o - tolExt;
    if (piercing) {
      const ctx = atSup || priorDecline;
      hits.push({ name: "linha perfurante (piercing)", dir: 1, weight: ctx ? 15 : 11, note: ctx ? "abre abaixo do fundo e fecha acima do meio da vela vermelha — absorção clássica de baixa" : "absorção clássica de baixa — sem contexto de zona/tendência (desconto)" });
    }
    if (darkCloud) {
      const ctx = atRes || priorRise;
      hits.push({ name: "nuvem negra (dark cloud)", dir: -1, weight: ctx ? 15 : 11, note: ctx ? "abre acima do topo e fecha abaixo do meio da vela verde — absorção clássica de alta" : "absorção clássica de alta — sem contexto de zona/tendência (desconto)" });
    }
  }

  // 7. Três métodos (rising/falling three methods) — continuação com pausa
  {
    const a1 = win[m - 4];
    const b1 = win[m - 3];
    const c1 = win[m - 2];
    if (a1 && b1 && c1) {
      const strong1 = a1.body >= 1.1 * atrVal && a1.c > a1.o;
      const pauses =
        b1.c < b1.o && c1.c < c1.o && b1.h <= a1.h && b1.l >= a1.o && c1.h <= a1.h && c1.l >= a1.o && b1.body < 0.6 * a1.body && c1.body < 0.6 * a1.body;
      const strong2 = lastC.c > lastC.o && lastC.body >= 1.1 * atrVal && lastC.c > a1.h;
      if (strong1 && pauses && strong2 && flowDir >= 0)
        hits.push({ name: "três métodos de alta (continuação)", dir: 1, weight: 16, note: "vela de força + pausa dentro do corpo + rompimento — continuação clássica japonesa" });
      const strong1d = a1.body >= 1.1 * atrVal && a1.c < a1.o;
      const pausesd =
        b1.c > b1.o && c1.c > c1.o && b1.h <= a1.o && b1.l >= a1.c && c1.h <= a1.o && c1.l >= a1.c && b1.body < 0.6 * a1.body && c1.body < 0.6 * a1.body;
      const strong2d = lastC.c < lastC.o && lastC.body >= 1.1 * atrVal && lastC.c < a1.l;
      if (strong1d && pausesd && strong2d && flowDir <= 0)
        hits.push({ name: "três métodos de baixa (continuação)", dir: -1, weight: 16, note: "vela de força + pausa dentro do corpo + rompimento — continuação clássica japonesa" });
    }
  }

  /* ===== SEQUÊNCIAS — Wyckoff (acúmulo/spring) + material 3 (momento) ===== */

  // SAÍDA DE ACÚMULO APÓS CLÍMAX: vela esticada com rejeição (clímax) seguida
  // de velas comprimidas (acúmulo) e fechamento saindo da compressão na
  // direção da reversão — a assinatura de preço do esquema de acúmulo de
  // Wyckoff (clímax de venda → range → SOS). Sem volume na leitura da imagem:
  // usa apenas a assinatura de PREÇO do esquema.
  let climaxIdx = -1;
  for (let k = Math.max(1, m - 9); k <= m - 3; k++) {
    const c = win[k];
    if (c.body >= 1.5 * bodyAvg && c.wickUp + c.wickDown >= 0.7 * c.body) {
      climaxIdx = k;
      break;
    }
  }
  if (climaxIdx >= 0) {
    const climaxC = win[climaxIdx];
    const acum = win.slice(climaxIdx + 1, m - 1);
    // velas de acúmulo: corpos pequenos PERTO do corpo do clímax (Wyckoff:
    // barras estreitas depois do clímax — medir contra o fim da janela seria
    // diluído pela própria saída)
    const compressedSeq =
      acum.length >= 2 &&
      acum.every((c) => c.body <= 0.45 * climaxC.body && c.h - c.l <= 1.3 * atrVal);
    const acuTop = acum.length ? Math.max(...acum.map((c) => c.h)) : NaN;
    const acuBot = acum.length ? Math.min(...acum.map((c) => c.l)) : NaN;
    const climaxRejLow = climaxC.wickDown > 1.2 * climaxC.wickUp;
    const climaxRejHigh = climaxC.wickUp > 1.2 * climaxC.wickDown;
    if (compressedSeq && climaxRejLow && lastC.c > acuTop && lastC.c > lastC.o)
      hits.push({ name: "saída de acúmulo após clímax (Wyckoff)", dir: 1, weight: 16, note: "clímax com rejeição + compressão de acúmulo + rompimento da compressão — sequência de reversão do esquema de acúmulo" });
    if (compressedSeq && climaxRejHigh && lastC.c < acuBot && lastC.c < lastC.o)
      hits.push({ name: "saída de distribuição após clímax (Wyckoff)", dir: -1, weight: 16, note: "clímax com rejeição + compressão de distribuição + rompimento da compressão — sequência de reversão do esquema de distribuição" });
  }

  // TESTE DO SPRING (Wyckoff): a varredura do fundo volta para dentro e o
  // candle seguinte segura um fundo MAIS ALTO = oferta esgotada naquele nível
  let sweepLowIdx = -1;
  let sweepHighIdx = -1;
  for (let k = Math.max(1, m - 3); k < m; k++) {
    const c = win[k];
    const priorLoK = Math.min(...win.slice(Math.max(0, k - 12), k).map((x) => x.l));
    const priorHiK = Math.max(...win.slice(Math.max(0, k - 12), k).map((x) => x.h));
    if (c.l < priorLoK && c.c > priorLoK && sweepLowIdx < 0) sweepLowIdx = k;
    if (c.h > priorHiK && c.c < priorHiK && sweepHighIdx < 0) sweepHighIdx = k;
  }
  // o teste acontece NA BORDA do range (a assinatura de acúmulo é na região
  // do fundo/topo — longe dela o mesmo desenho é ruído)
  // Wyckoff SMI: teste de qualidade exige risco/retorno ≥ 3:1 (stop abaixo do
  // fundo do spring; potencial = topo do range − entrada). Sem range medido, o
  // gate não bloqueia (honesto: não dá para calcular sem as bordas).
  const riskBuy = sweepLowIdx >= 0 ? Math.max(lastC.c - win[sweepLowIdx].l, 0.2 * atrVal) : Infinity;
  const riskSell = sweepHighIdx >= 0 ? Math.max(win[sweepHighIdx].h - lastC.c, 0.2 * atrVal) : Infinity;
  const winHi = Math.max(...win.map((c) => c.h));
  const winLo = Math.min(...win.map((c) => c.l));
  const rr3Buy = winHi - lastC.c >= 3 * riskBuy;
  const rr3Sell = lastC.c - winLo >= 3 * riskSell;
  if (sweepLowIdx >= 0 && sweepLowIdx < m - 1 && lastC.l > win[sweepLowIdx].l && lastC.c >= lastC.o && (atSup || inBottomThird) && rr3Buy)
    hits.push({ name: "teste do spring (fundo mais alto — Wyckoff)", dir: 1, weight: 14, note: "varredura absorvida e o teste segura fundo mais alto na borda — oferta esgotada; stop abaixo do fundo do spring, risco/retorno ≥ 3:1" });
  if (sweepHighIdx >= 0 && sweepHighIdx < m - 1 && lastC.h < win[sweepHighIdx].h && lastC.c <= lastC.o && (atRes || inTopThird) && rr3Sell)
    hits.push({ name: "teste do upthrust (topo mais baixo — Wyckoff)", dir: -1, weight: 14, note: "varredura absorvida e o teste segura topo mais baixo na borda — demanda esgotada; stop acima do topo do upthrust, risco/retorno ≥ 3:1" });

  // MOMENTO ACELERANDO (material 3 §12 + VAcc): velocidade a favor do fluxo e
  // aceleração na mesma direção, com série de velas a favor = momento ganhando
  if (
    flowDir !== 0 &&
    Math.sign(accel) === flowDir &&
    Math.abs(velAtr) >= 0.22 &&
    consec >= 2 &&
    !(flowDir > 0 && atRes) &&
    !(flowDir < 0 && atSup)
  )
    hits.push({ name: "momento acelerando (velocidade VAcc)", dir: flowDir > 0 ? 1 : -1, weight: 13, note: `velocidade ${Math.abs(velAtr).toFixed(2)} ATR/vela e aceleração a favor — o momento ganha ritmo` });

  // NÃO REVERTER CONTRA ROMPIMENTO CONFIRMADO (regra expressa do material):
  // se o preço ROMPEU o suporte/resistência com fechamento além, mesmo com
  // rejeição/pavio não se entra tentando reverter — a falha do rompimento
  // (sweep que volta) é outra história e continua valendo
  // corpo de força fechando além = rompimento CONFIRMADO; pin bar/martelo que
  // fecha um pouco além é varredura (turtle), não rompimento — a rejeição vale
  const brkDown = lastC.c < priorLow && lastC.c < lastC.o && lastC.body > 0.5 * atrVal;
  const brkUp = lastC.c > priorHigh && lastC.c > lastC.o && lastC.body > 0.5 * atrVal;
  if (brkDown || brkUp) {
    const reversalKinds = ["martelo", "rejeição de", "RSI ", "estacado", "fechamento na borda", "corpo com corpo", "reversão de duas velas", "3 pra 1"];
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      const againstBreak = (brkDown && h.dir === 1) || (brkUp && h.dir === -1);
      if (againstBreak && reversalKinds.some((k) => h.name.includes(k))) hits.splice(i, 1);
    }
  }

  const buyHits = hits.filter((h) => h.dir === 1);
  const sellHits = hits.filter((h) => h.dir === -1);
  const bestBuy = buyHits.reduce((a, b) => (b.weight > (a?.weight ?? -1) ? b : a), undefined as Hit | undefined);
  const bestSell = sellHits.reduce((a, b) => (b.weight > (a?.weight ?? -1) ? b : a), undefined as Hit | undefined);

  // gatilho nas bordas do range (lateral operável — material 2)
  // Bordas do range — REGRA DOS TERÇOS: terço externo com gatilho qualificado
  // (≥ 12) das estratégias ampliadas autoriza; o meio do range não opera
  const edgeBuy = lateral && inBottomThird && bestBuy !== undefined && bestBuy.weight >= 12;
  const edgeSell = lateral && inTopThird && bestSell !== undefined && bestSell.weight >= 12;

  const paScore = clamp(
    34 +
      (bestBuy || bestSell ? Math.max(bestBuy?.weight ?? 0, bestSell?.weight ?? 0) * 1.6 : 0) +
      (nearZone ? 12 : -8) +
      (bos ? 10 : 0) +
      (sweep ? 8 : 0),
    0,
    100,
  );
  const paNotes = hits.map((h) => h.name).join(", ");
  const priceAction: ComponentScore = {
    label: "PRICE ACTION",
    score: Math.round(paScore),
    weight: 10,
    points: Math.round((paScore * 10) / 100),
    detail: hits.length
      ? `Gatilhos: ${paNotes}. Preço ${nearZone ? "em zona de rejeição" : "no meio do range (sem zona)"}${bos ? " · BOS" : ""}${sweep ? " · sweep de liquidez" : ""}.`
      : `Sem gatilho de vela. Preço ${nearZone ? "em zona de rejeição" : "no meio do range (sem zona)"}${sweep ? " · sweep de liquidez" : ""}.`,
  };

  /* ================= CONTEXTO (peso 15) ================= */
  const half = Math.floor(m / 2);
  const firstDisp = closes[half] - closes[0];
  const secondDisp = closes[m - 1] - closes[half];
  const aligned = Math.sign(firstDisp) === Math.sign(secondDisp) && Math.sign(firstDisp) !== 0;

  const last10 = win.slice(-10);
  const last10Range = Math.max(...last10.map((c) => c.h)) - Math.min(...last10.map((c) => c.l));
  const compressed = last10Range < rangeVal * 0.32;

  // pós-expansão sem correção: risco, NÃO veto (anti-conservadorismo)
  const postExpansion = bodyRatio < 0.9 && Math.abs(dispNorm) > 0.4 && stalling;

  const contextoScore = clamp(
    (aligned ? 62 : 34) +
      (compressed ? 8 : 22) +
      (nearZone ? 12 : 0) +
      (postExpansion ? -8 : 0) +
      (accumulated ? -22 : 0),
    0,
    100,
  );
  const contexto: ComponentScore = {
    label: "CONTEXTO",
    score: Math.round(contextoScore),
    weight: 15,
    points: Math.round((contextoScore * 15) / 100),
    detail: `Tendência do início ${aligned ? "coerente" : "divergente"} com a ação recente${compressed ? ", compressão" : ""}${nearZone ? ", preço em zona-chave" : ", preço fora de zona (meio do range)"}${postExpansion ? ", pós-expansão sem correção (risco)" : ""}${accumulated ? ", mercado acumulado" : ""}.`,
  };

  /* ================= INDICADORES (peso 10) — UMA família, sem dupla contagem ================= */
  // (RSI+MACD+EMA são a mesma família: um único componente; o Impulso de
  // Elder entra como TERMÔMETRO DE MOMENTUM — alinhado à direção soma,
  // contra desconta; nunca vira entrada própria)
  const rsiV = Math.round(ind.rsi);
  const bandUp = rsiV >= 40 && rsiV <= 82; // banda saudável de alta (anti-conservadorismo)
  const bandDown = rsiV >= 18 && rsiV <= 60;
  const bandHealthy = (flowDir >= 0 && bandUp) || (flowDir < 0 && bandDown) || flowDir === 0;
  const emaAligned = ind.emaFastAbove === (flowDir >= 0);
  // RSI esticado NÃO é punição; só quebra de banda reduz
  const bandBroken = (flowDir > 0 && rsiV < 38) || (flowDir < 0 && rsiV > 62);
  const impulseAligned = (flowDir > 0 && impulseUp) || (flowDir < 0 && impulseDown);
  const impulseContra = (flowDir > 0 && impulseDown) || (flowDir < 0 && impulseUp);
  const indScore = clamp(
    52 +
      (emaAligned ? 16 : -8) +
      (bandHealthy ? 12 : -6) +
      (bandBroken ? -12 : 0) +
      (impulseAligned ? 12 : impulseContra ? -10 : 0) +
      clamp(Math.abs(ind.momentum) * 120, 0, 12),
    0,
    100,
  );
  const indicadores: ComponentScore = {
    label: "INDICADORES",
    score: Math.round(indScore),
    weight: 10,
    points: Math.round((indScore * 10) / 100),
    detail:
      `RSI(14) ${rsiV}${bandHealthy ? " dentro da banda saudável" : " fora da banda do fluxo"} (esticado NÃO é venda sozinho), EMA9 ${ind.emaFastAbove ? "acima" : "abaixo"} da EMA21, ` +
      `Impulso de Elder ${impulseLabel}${impulseAligned ? " (momentum alinhado)" : impulseContra ? " (momentum contra — atenção)" : " (misto)"}. Família única de evidência.`,
  };

  /* ================= NOTA (sem dupla contagem) ================= */
  const components = [estrutura, fluxo, aceleracao, contexto, priceAction, indicadores];
  let nota = components.reduce((acc, c) => acc + c.points, 0);
  const aumenta: string[] = [];
  const reduz: string[] = [];
  if (lateral) {
    nota -= 8;
    reduz.push("Range lateral: menos convicção que tendência — entradas só nos terços externos do range com gatilho das estratégias (−8).");
  }
  if (lateral && (edgeBuy || edgeSell)) {
    nota += 12;
    aumenta.push("Setup qualificado de borda do range (terço externo + gatilho): a reversão à média é a operação do range — 78% medido no backtest (+12).");
  }

  /* -------- Biblioteca de WIN -------- */
  const pullbackShallow = maxAdverse / (gross || 1) < 0.38 && Math.abs(dispNorm) > 0.15 && consec >= 1;
  if (pullbackShallow && flowDir !== 0) {
    nota += 7;
    aumenta.push("WIN · Continuação após pullback raso — fluxo dominante retomando (+7).");
  }
  if (corrected5070) {
    nota += 8;
    aumenta.push("WIN · Correção de 50–70% da vela de força com pivô formado (+8).");
  }
  if (compressed && breakout && bodyRatio > 1.1) {
    nota += 8;
    aumenta.push("WIN · Expansão saindo da compressão (+8).");
  }
  if (bestBuy && flowDir > 0 && nearZone) {
    nota += 6;
    aumenta.push(`WIN · ${bestBuy.name} em zona-chave (${bestBuy.note}) (+6).`);
  }
  if (bestSell && flowDir < 0 && nearZone) {
    nota += 6;
    aumenta.push(`WIN · ${bestSell.name} em zona-chave (${bestSell.note}) (+6).`);
  }
  if (control > 0.62) {
    nota += 5;
    aumenta.push(`WIN · Controle confirmado — ${Math.round(control * 100)}% dos últimos candles do lado do fluxo (+5).`);
  }
  if ((flowDir > 0 && impulseUp) || (flowDir < 0 && impulseDown)) {
    nota += 5;
    aumenta.push(`WIN · Impulso de Elder ${impulseLabel} — tendência (EMA 13) e momentum (histograma MACD) no mesmo sentido (+5).`);
  }
  if (flowDir !== 0 && Math.sign(ind.histNow) === flowDir && Math.sign(ind.histPrev) !== flowDir) {
    nota += 6;
    aumenta.push("WIN · Histograma MACD cruzou o zero no sentido do fluxo — os movimentos mais fortes do sistema de Elder (+6).");
  }
  if (sweep && flowDir !== 0) {
    nota += 5;
    aumenta.push("WIN · Sweep de liquidez — stops capturados antes do movimento (+5).");
  }

  /* -------- Biblioteca de LOSS (só com evidência real) -------- */
  const vetoes: string[] = [];
  const counterTrend = flowDir !== 0 && estruturaDir !== 0 && flowDir !== estruturaDir;

  const recoveryOnly = maxAdverse / (gross || 1) > 0.5 && consec <= 2 && Math.abs(dispNorm) < 0.12;
  if (recoveryOnly) {
    nota -= 12;
    reduz.push("LOSS · Recuperação ≠ continuação — parte do move é só recuperação de terreno (−12).");
  }

  // exaustão real é o ÚNICO veto de movimento forte (anti-conservadorismo)
  if (climax) {
    vetoes.push("LOSS · Clímax/exaustão confirmado — vela esticada travada na zona com perda de ritmo.");
  }

  // pós-expansão sem pullback: risco (penalidade), não veto
  if (postExpansion && !nearZone) {
    nota -= 8;
    reduz.push("LOSS · Pós-expansão sem correção e fora de zona — preço longe de zona de valor (−8).");
  }

  if ((wickRatio > 1.6 || bodyRatio < 0.7) && lateral && Math.abs(dispNorm) < 0.1 && !edgeBuy && !edgeSell) {
    nota -= 10;
    reduz.push("LOSS · Desaceleração em lateral sem gatilho nas bordas — exaustão não gera entrada (−10).");
  }

  if (counterTrend && recoveryOnly) {
    reduz.push("LOSS · Sinal contra a estrutura maior sem quebra de estrutura (Dow) confirmada.");
  }

  /* -------- APRENDIZADOS (Cap. 8 — regras evolutivas) -------- */
  const aprendizados: string[] = [];
  for (const rule of input.rules) {
    const matches =
      rule.trigger === "qualquer" ||
      (rule.trigger === "compra" && flowDir > 0) ||
      (rule.trigger === "venda" && flowDir < 0);
    if (!matches) continue;
    // regra aprendida é POR DURAÇÃO: só vale na duração em que foi aprendida
    if (rule.duracao && rule.duracao !== "todas" && rule.duracao !== duracao) continue;
    nota += rule.delta;
    aprendizados.push(`${rule.text} (${rule.delta > 0 ? "+" : ""}${rule.delta}) — regra evolutiva aplicada.`);
  }

  /* -------- CONFLUÊNCIA REAL (pesquisa 12): gatilhos do MESMO tipo são
     UMA evidência só ("falsa confluência" — indicadores correlacionados
     não são 3 votos); categorias independentes sim multiplicam a
     probabilidade. Sweet spot pesquisado: 3+ fatores independentes. */
  const bucketOf = (n2: string): string => {
    const n = n2.toLowerCase();
    if (/(exaust|armadilha|pres[a]|gravidade|esgotad|desaceler|diverg[êe]ncia)/.test(n)) return "risco/exaustão";
    if (/(rsi|macd|estoc[áa]stic|momentum|impulso|m[ée]dia|bollinger|squeeze|elder)/.test(n)) return "momentum";
    if (/(engolimento|martelo|estrela|doji|soldado|harami|perfurante|nuvem|tr[êe]s |bezerro|gravete|comando|pin)/.test(n)) return "padrão de vela";
    return "estrutura/preço";
  };
  const divHits = hits.filter((h2) => (flowDir > 0 ? h2.dir > 0 : h2.dir < 0));
  const eBuckets = new Set(divHits.map((h2) => bucketOf(h2.name)));
  if (divHits.length >= 2 && eBuckets.size >= 2) {
    nota += 3;
    aumenta.push(`Confluência real: gatilhos de categorias independentes (${[...eBuckets].join(" + ")}) — evidências não-correlacionadas valem mais (+3).`);
  } else if (divHits.length >= 2) {
    nota += 2;
    aumenta.push("Confluência correlacionada: os gatilhos vêm da mesma categoria de evidência — contam menos que categorias independentes (+2).");
  }

  /* -------- PARTICIPAÇÃO (largura ≈ volume) no gatilho
     Pesquisa: pullback com participação CONTRAINDO e gatilho com volume
     voltando = continuação forte; pullback com volume expandindo =
     distribuição (risco). */
  {
    // participação: VOLUME RELATIVO lido no painel do print (rodada 23) e,
    // sem painel, a largura da vela (quando medida)
    const vol = (c2: { vol?: number; w?: number }) => c2.vol ?? c2.w ?? 0;
    const wArr = win.map((c2) => vol(c2)).filter((v2) => v2 > 0);
    const wLast = vol(lastC);
    if (wArr.length >= 6 && wLast > 0 && flowDir !== 0 && (atSup || atRes || nearZone || pullbackShallow)) {
      const prev = wArr.slice(-6, -1);
      const wMed = prev.reduce((a2, b2) => a2 + b2, 0) / prev.length;
      const early = wArr.slice(-6, -3).reduce((a2, b2) => a2 + b2, 0) / 3;
      const late = wArr.slice(-4, -1).reduce((a2, b2) => a2 + b2, 0) / 3;
      const contracting = late < early * 0.95;
      if (contracting && wLast >= 1.15 * wMed) {
        nota += 3;
        aumenta.push("WIN · Participação confirmando o gatilho — volume contraiu no pullback e voltou a expandir na entrada (+3).");
      } else if (late > early * 1.12 && wLast <= 0.92 * wMed) {
        nota -= 4;
        reduz.push("LOSS · Pullback com volume expandindo (possível distribuição) e gatilho fraco em volume (−4).");
      }
    }
  }

  /* -------- ECONOMIA DO TRADE (R:R) — pesquisa: operar só com R:R ≥ 2:1 */
  let rrOk = false;
  {
    const lows = win.slice(-8).map((c2) => c2.l);
    const highs = win.slice(-12).map((c2) => c2.h);
    const rrBase = 0.25 * atrVal;
    const riskBuy = Math.max(Math.max(...lows.map((l2) => lastC.c - l2)) + 0.12 * atrVal, rrBase);
    const riskSell = Math.max(Math.max(...highs.map((h2) => h2 - lastC.c)) + 0.12 * atrVal, rrBase);
    const resAbove = zones.filter((z) => z.type === "R" && z.price > lastC.c).sort((a2, b2) => a2.price - b2.price)[0];
    const supBelow = zones.filter((z) => z.type === "S" && z.price < lastC.c).sort((a2, b2) => b2.price - a2.price)[0];
    const retBuy = Math.max((resAbove?.price ?? lastC.c + 1.6 * atrVal) - lastC.c, 0.2 * atrVal);
    const retSell = Math.max(lastC.c - (supBelow?.price ?? lastC.c - 1.6 * atrVal), 0.2 * atrVal);
    const rrBuy = retBuy / riskBuy;
    const rrSell = retSell / riskSell;
    const rr = flowDir > 0 ? rrBuy : flowDir < 0 ? rrSell : Math.max(rrBuy, rrSell);
    if (flowDir !== 0) {
      if (rr >= 2) {
        nota += 3;
        rrOk = true;
        aumenta.push(`Economia do trade favorável: risco/retorno estimado 1:${rr.toFixed(1)} (≥ 2:1) (+3).`);
      } else if (rr < 1.2) {
        nota -= 8;
        reduz.push(`Economia do trade desfavorável: risco/retorno estimado 1:${rr.toFixed(1)} — alvo próximo demais ou stop longe (−8).`);
      }
    }
  }

  /* -------- CALIBRAÇÃO: espalhar a nota conforme a FORÇA da evidência
     (medido no backtest: sem isto a curva nota×acerto ficava chapada —
     75-84 acertava igual a 85-100; com o espalhamento, nota alta vira
     acerto alto de verdade = assertividade) */
  const alignedTrend = (trendUp && flowDir > 0) || (trendDown && flowDir < 0);
  const sameDirHits = hits.filter((h2) => (flowDir > 0 ? h2.dir > 0 : h2.dir < 0)).length;
  if (alignedTrend && sameDirHits >= 2 && hits.length >= 2) {
    nota += 7;
    aumenta.push("Evidência forte alinhada (tendência + fluxo na mesma direção + 2+ gatilhos): nota elevada (+7).");
  } else if (!trendUp && !trendDown && hits.length <= 1) {
    nota -= 7;
    reduz.push("Evidência fraca (sem tendência clara e poucos gatilhos): nota reduzida (−7).");
  }

  if (contextoReduzido) {
    nota -= 4;
    reduz.push(`Contexto histórico reduzido (${m} velas) — padrões de vela valem, mas indicadores de longo prazo são frágeis (−4).`);
  }

  /* -------- TETO DE EXCELÊNCIA (medido): nota > 88 só quando a EVIDÊNCIA
     ESTRUTURAL é forte de verdade (tendência+fluxo alinhados, categorias
     independentes e R:R ≥ 2). Sem isto, bônus empilhados inflavam a nota
     e a curva nota×acerto invertia no topo. */
  const excellence = (alignedTrend && eBuckets.size >= 2 && rrOk) || false;
  if (!excellence && nota > 84) {
    nota = 84;
    reduz.push("Teto de excelência: para nota acima de 84 a evidência estrutural precisa ser forte (tendência alinhada + categorias independentes + R:R ≥ 2).");
  }

  nota = clamp(Math.round(nota), 0, 100);

  /* ================= DECISÃO ================= */
  const motivosSemEntrada: string[] = [];
  if (accumulated) motivosSemEntrada.push("Mercado acumulado — pouca liquidez, sem direção: não operável.");
  if (lateral && !edgeBuy && !edgeSell) {
    motivosSemEntrada.push(
      nearZone
        ? "Lateral na borda do range, mas nenhum gatilho das estratégias imprimiu (rejeição com corpo, martelo/engolimento/comando, turtle soup, RSI extremo, 2BR, inside bar) — aguardar a confirmação."
        : "Lateral no meio do range — entradas só nos terços externos com gatilho das estratégias.",
    );
  }
  if (lateral && compressed && !breakout && !edgeBuy && !edgeSell && !motivosSemEntrada.some((x) => x.includes("Lateral"))) {
    motivosSemEntrada.push("Compressão sem rompimento — aguardar definição.");
  }
  if (counterTrend && recoveryOnly) motivosSemEntrada.push("Conflito entre estrutura e fluxo — sinais opostos.");
  for (const v of vetoes) motivosSemEntrada.push(v);

  // gatilho exigido: fora de tendência FIRME, sem gatilho = sem entrada.
  // Tendência "fraca" (HH/HL aleatórios de range com pouco deslocamento ou
  // inclinação) perde mais que ganha no backtest (22–31% de acerto) — nela,
  // só entra com gatilho de vela NO SENTIDO da operação ou vela de bounce
  // alinhada (gatilho contrário não é licença para entrar)
  const triggerDir: 1 | -1 | 0 =
    bestBuy && !bestSell ? 1 : bestSell && !bestBuy ? -1 : bestBuy && bestSell ? 0 : 0;
  const alignedTrigger =
    estruturaDir > 0 ? bestBuy !== undefined : estruturaDir < 0 ? bestSell !== undefined : triggerDir !== 0;
  const firmTrend = Math.abs(dispNorm) > 0.5 || ((slopeUp || slopeDown) && r2 > 0.6);
  const barAlignedGate = estruturaDir > 0 ? lastC.c > lastC.o : estruturaDir < 0 ? lastC.c < lastC.o : false;
  if ((!trendUp && !trendDown || !firmTrend) && !alignedTrigger && !barAlignedGate && motivosSemEntrada.length === 0) {
    motivosSemEntrada.push("Sem gatilho de vela confirmado no sentido da operação — não forçar entrada.");
  }

  // tendência forte NÃO é entrada automática: se um padrão de reversão
  // qualificado (peso ≥ 15) acabou de imprimir CONTRA a tendência e não há
  // gatilho no sentido dela, segurar (missão: confiar no contexto, não na régua)
  const trendDirEarly = trendUp ? 1 : trendDown ? -1 : 0;
  // a trava conta só FAMÍLIAS de reversão de verdade (engolimento/comando/
  // corvos/estrela/outside/W/M/2BR/turtle soup) — gatilhos de REAÇÃO DE BORDA
  // (rejeição com corpo, RSI extremo) são estratégias de range na borda, não
  // padrões de reversão de tendência
  const edgeReaction = (n: string) => n.includes("com corpo a favor") || n.startsWith("RSI ");
  const counterPatternRaw = trendDirEarly > 0 ? bestSell : trendDirEarly < 0 ? bestBuy : undefined;
  const counterPattern = counterPatternRaw && !edgeReaction(counterPatternRaw.name) ? counterPatternRaw : undefined;
  const ownTrigger = trendDirEarly > 0 ? bestBuy : trendDirEarly < 0 ? bestSell : undefined;
  if (trendDirEarly !== 0 && counterPattern && counterPattern.weight >= 15 && !ownTrigger && motivosSemEntrada.length === 0) {
    motivosSemEntrada.push(
      `Tendência firme, mas um padrão de reversão qualificado acabou de imprimir (${counterPattern.name}) — tendência forte não é entrada automática.`,
    );
  }
  // exaustão real: movimento esticado + padrão de reversão FORTE contra a
  // tendência trava a entrada até com gatilho próprio (backtest: reversal_v
  // com entrada na direção antiga acertava 0%)
  if (
    trendDirEarly !== 0 &&
    counterPattern &&
    counterPattern.weight >= 20 &&
    Math.abs(dispNorm) > 0.32 &&
    motivosSemEntrada.length === 0
  ) {
    motivosSemEntrada.push(
      `Movimento esticado (${Math.round(Math.abs(dispNorm) * 100)}% do range) com padrão de reversão forte (${counterPattern.name}) — exaustão; aguardar resolução.`,
    );
  }

  // direção final: estrutura+fluxo de acordo; em lateral, gatilho de borda + fluxo do bounce
  let dir = flowDir !== 0 && flowDir === estruturaDir ? flowDir : 0;
  if (dir === 0 && (edgeBuy || edgeSell)) {
    // nas bordas do range a entrada é CONTRÁRIA ao fluxo que trouxe o preço
    // até ali (é o fade do range trading) — o filtro é a localização (terço
    // externo) + gatilho qualificado, não o fluxo de curto prazo
    const edgeDir = edgeBuy && !edgeSell ? 1 : edgeSell && !bestBuy ? -1 : 0;
    if (edgeDir !== 0) dir = edgeDir;
  }

  // CENSURA de Elder: nunca comprar em impulso vermelho, nunca vender em verde.
  // EXCEÇÃO calibrada pelo backtest (128 pullbacks bloqueados com 91–96% de
  // acerto medido): quando a ESTRUTURA é tendência, a vela de entrada já
  // imprimiu a favor e há gatilho qualificado (≥15), é continuação de pullback
  // clássico — o impulso ainda reflete a correção, não o novo movimento.
  // Nas reversões (vela de entrada contra a tendência) a censura permanece.
  const trendAlignedBar = dir > 0 ? lastC.c > lastC.o : dir < 0 ? lastC.c < lastC.o : false;
  // em tendência, a vela de entrada já é o gatilho (mesma filosofia do motor
  // para entradas em tendência) — a exceção exige só vela alinhada
  const pullbackContinuation = dir !== 0 && estruturaDir === dir && trendAlignedBar;
  // no fade de borda do range a operação é CONTRA o impulso por definição
  // (o fluxo trouxe o preço até a borda) — a censura de Elder é régua de
  // tendência, não do fade com stop além da extremidade
  const edgeFade = lateral && dir !== 0 && (edgeBuy || edgeSell);
  // MATERIAL 3 (vela a vela): a entrada de retração acontece DURANTE o impulso
  // contra — "a vela seguinte busca a média 5, entrada na retração". Com o
  // gatilho de retração qualificado (vela de força recente + toque da EMA 5 +
  // fechamento a favor) a censura de Elder cede: ela é regra de TENDÊNCIA e a
  // retração à média é a exceção operável do próprio material.
  const retracaoGatilho = dir !== 0 && hits.some((h) => h.name.includes("retração à média") && h.dir === dir);

  // vela de ENTRADA forte contra a tendência (corpo ≥ 0,55 ATR) = reversão
  // provável em curso — não entrar a favor do movimento antigo (backtest:
  // reversal_v com entrada antiga acertava 0%; barras de ruído do trend nunca
  // passam de ~0,5 ATR de corpo, então o limiar não atinge entradas legítimas)
  const bigCounterBar =
    dir !== 0 &&
    estruturaDir === dir &&
    (dir > 0 ? lastC.c < lastC.o : lastC.c > lastC.o) &&
    lastC.body > 0.55 * atrVal;
  // DUAS velas fechando contra a tendência = virada em curso — não entrar com
  // o movimento antigo. No pullback o último fechamento é o bounce (a favor),
  // então a regra não atinge as continuações (backtest: reversal_v acertava 0%)
  // DUAS velas de FORÇA (corpo ≥ 0,45 ATR) contra a tendência = virada em
  // curso — não entrar com o movimento antigo. Limiar MEDIDO: dips de ruído
  // em tendência passam de 0,40 ATR no máximo (q99); as barras de reversão
  // começam em 0,47 (q10) — vão de 0,45 no vão. Pin bar de rejeição na última
  // vela desliga a regra (o martelo É o gatilho, não a virada).
  const rejectionPin = dir > 0 ? wickBuy : dir < 0 ? wickSell : false;
  const lastCounterBody = dir > 0 ? lastC.c < lastC.o : lastC.c > lastC.o;
  const prevCounterBody = dir > 0 ? prev.c < prev.o : prev.c > prev.o;
  const twoCounterCloses =
    dir !== 0 &&
    estruturaDir === dir &&
    !rejectionPin &&
    lastCounterBody && lastC.body > 0.45 * atrVal &&
    prevCounterBody && prev.body > 0.45 * atrVal;
  if ((bigCounterBar || twoCounterCloses) && motivosSemEntrada.length === 0) {
    motivosSemEntrada.push(
      "Vela de entrada forte contra a tendência ou duas velas fechando contra (possível reversão em curso) — aguardar resolução.",
    );
  }
  if (dir > 0 && impulseDown && !pullbackContinuation && !edgeFade && !retracaoGatilho) {
    motivosSemEntrada.push("Censura de Elder: impulso VERMELHO (EMA 13 e histograma MACD caindo) — proibido comprar neste bar.");
  }
  if (dir < 0 && impulseUp && !pullbackContinuation && !edgeFade && !retracaoGatilho) {
    motivosSemEntrada.push("Censura de Elder: impulso VERDE (EMA 13 e histograma MACD subindo) — proibido vender neste bar.");
  }

  // CONFLITO DE GATILHO: se um padrão de ABSORÇÃO/reversão acabou de imprimir
  // CONTRA a direção da entrada, não entrar contra o que a vela acabou de dizer
  // (backtest: essas entradas perdiam de forma sistemática). Wicks de rejeição
  // (estrela/martelo) não contam — são ruído comum em pullbacks saudáveis.
  const contraryTrigger = dir > 0 ? bestSell : dir < 0 ? bestBuy : undefined;
  const ownTrigger2 = dir > 0 ? bestBuy : dir < 0 ? bestSell : undefined;
  const absorption = (n: string) =>
    n.includes("engolimento") || n.includes("comando") || n.includes("corvos") || n.includes("soldados") || n.includes("estrela da manhã") || n.includes("estrela da noite") || n.includes("W (") || n.includes("M (") || n.includes("outside");
  if (
    dir !== 0 &&
    contraryTrigger &&
    absorption(contraryTrigger.name) &&
    contraryTrigger.weight >= 13 &&
    (!ownTrigger2 || contraryTrigger.weight > ownTrigger2.weight) &&
    motivosSemEntrada.length === 0
  ) {
    motivosSemEntrada.push(
      `Padrão de reversão qualificado contrário acabou de imprimir (${contraryTrigger.name}) — não entrar contra o que a vela acabou de dizer.`,
    );
  }

  if (dir === 0 && motivosSemEntrada.length === 0) {
    motivosSemEntrada.push("Estrutura e fluxo não confirmam a mesma direção.");
  }
  if (motivosSemEntrada.length === 0 && nota < 60) {
    motivosSemEntrada.push(`Nota final ${nota}/100 abaixo do limiar operacional (60).`);
  }

  const sinal: Sinal =
    motivosSemEntrada.length === 0 && dir !== 0 ? (dir > 0 ? "COMPRA" : "VENDA") : "SEM ENTRADA";

  const confluence = hits.length;
  const confianca = Math.round(
    clamp(nota * 0.58 + reading.quality * 0.16 + (dir !== 0 ? 16 : 0) + Math.min(confluence * 4, 12) + (aligned ? 6 : 0), 0, 99),
  );

  /* ===== LEITURA VELA A VELA — papéis dos candles (material 3 + Wyckoff) =====
     Cada vela do fim da janela ganha um papel: comando (corpo de força limpo),
     força, impulsão (range grande), rejeição (pin), descanso (contrária após
     série), acúmulo (corpo pequeno comprimido), fraqueza (contrária forte) ou
     comum. A narrativa mostra a SEQUÊNCIA — o que o gráfico está contando. */
  const classifyRole = (c: Candle, prevC: Candle | undefined, streakSame: number): string => {
    const wickTotal = c.wickUp + c.wickDown;
    const pin = c.wickDown >= 2 * Math.max(c.body, 0.05 * atrVal) || c.wickUp >= 2 * Math.max(c.body, 0.05 * atrVal);
    const counter = prevC !== undefined && (c.c >= c.o) !== (prevC.c >= prevC.o);
    if (c.body > 1.25 * atrVal && wickTotal < 0.8 * c.body) return "comando";
    if (c.body >= 1.2 * bodyAvg && wickTotal < 1.2 * c.body) return "força";
    if (c.body >= 0.8 * bodyAvg && c.h - c.l >= 1.5 * atrVal) return "impulsão";
    if (pin) return "rejeição";
    if (counter && streakSame >= 2 && c.body <= 1.1 * bodyAvg) return "descanso";
    if (counter && c.body >= 0.8 * bodyAvg) return "fraqueza";
    if (c.body <= 0.55 * bodyAvg && c.h - c.l <= 1.1 * atrVal) return "acúmulo";
    return "comum";
  };
  const lastRoles: string[] = [];
  {
    const from = Math.max(1, m - 6);
    for (let k = from; k < m; k++) {
      let streak = 0;
      for (let j = k - 1; j > 0; j--) {
        if ((win[j].c >= win[j].o) === (win[k].c >= win[k].o) && (win[j - 1].c >= win[j - 1].o) === (win[k].c >= win[k].o)) streak++;
        else break;
      }
      const role = classifyRole(win[k], win[k - 1], streak);
      const side = role === "comum" ? "" : win[k].c >= win[k].o ? " de alta" : " de baixa";
      lastRoles.push(`${role}${side}${k === m - 1 ? " (atual)" : ""}`);
    }
  }
  // estrutura da janela (subida/descida/lateralização/reversão) + a vela de
  // comando "lá atrás" (material 3: sempre há uma vela de comando deflagrando)
  let comandoAtras = -1;
  {
    const from2 = Math.max(1, m - 12);
    for (let k = from2; k < m; k++) {
      if (win[k].body > 1.25 * atrVal && win[k].wickUp + win[k].wickDown < 0.8 * win[k].body) comandoAtras = m - 1 - k;
    }
  }
  const reversalHit = hits.find((h) => /reversão|martelo|estrela|rejeição|2BR|turtle|spring|upthrust|acúmulo|distribuição/.test(h.name));
  const structLabel =
    (trendUp ? "subida (tendência de alta)" : trendDown ? "descida (tendência de baixa)" : accumulated ? "acumulação (sem direção)" : "lateralização (range)") +
    (reversalHit && Math.sign(reversalHit.dir) !== Math.sign(flowDir)
      ? " — possível reversão em formação (padrão contra o fluxo impresso)"
      : "");
  const comandoNote = comandoAtras >= 0 ? ` Vela de comando há ${comandoAtras} vela(s) — o ponto de origem do movimento.` : "";
  const leituraVela = `Estrutura da janela: ${structLabel}. Leitura vela a vela: ${lastRoles.join(" → ")}.${comandoNote}`;

  const famOf = (n: string): string => {
    if (/varredura|turtle|spring|upthrust/.test(n)) return "falha de rompimento (varredura de liquidez)";
    if (/martelo|estrela|rejeição de|corpo com corpo|pin bar/.test(n)) return "reversão por rejeição em zona";
    if (/engolimento|outside/.test(n)) return "absorção (engolimento)";
    if (/corvos|soldados|harami|continuação|entrega futura|retração à média|inside|acúmulo|momento|comando/.test(n))
      return "continuação com o fluxo";
    if (/fechamento na borda|RSI|estacado|3 pra 1|descanso/.test(n)) return "reversão à média (range)";
    if (/W \(|M \(|3º toque/.test(n)) return "zonas e estrutura (toques)";
    return "price action combinado";
  };
  /* ===== CLAREZA DA ESTRATÉGIA — o quanto cada estratégia "fala" neste
     gráfico. A clareza NÃO muda a decisão (sinal/nota intocados); ela mede o
     quanto o desenho da estratégia está nítido aqui: peso estatístico da
     família + concordância de fluxo + concordância de zona + confluências −
     conflito com padrão oposto. Sem qualidade de imagem (regra: nunca pesar). */
  const clarityOf = (h: { name: string; dir: number; weight: number }): number => {
    let c = 22 + Math.min(26, (h.weight / 26) * 26);
    if (flowDir !== 0 && Math.sign(h.dir) === flowDir) c += 18;
    else if (flowDir === 0) c += 8;
    else c -= 12;
    if ((h.dir > 0 && (atSup || inBottomThird)) || (h.dir < 0 && (atRes || inTopThird))) c += 12;
    const sameDir = hits.filter((x) => x.dir === h.dir).length;
    c += Math.min(12, sameDir * 4);
    if (hits.some((x) => x.dir !== h.dir && x.weight >= 12)) c -= 18;
    return Math.round(clamp(c, 5, 99));
  };

  // a melhor estratégia é a mais clara DO LADO que será executado (COMPRA →
  // gatilhos de compra…); sem sinal, olha todos
  const sideHits =
    sinal === "COMPRA" ? hits.filter((h) => h.dir > 0) : sinal === "VENDA" ? hits.filter((h) => h.dir < 0) : hits;

  /* ===== ESTRATÉGIAS POR DURAÇÃO DA OPERAÇÃO (rodada 14) =====
     Cada família de estratégia encaixa melhor num horizonte de operação:
     fluxo/absorção domina os 30s (o agora do fluxo), padrões clássicos de
     vela o 1min, estrutura/zonas/os5min. O fit multiplica a clareza no
     RANKING (qual estratégia usar em cada duração) e a clareza exibida é
     calibrada no acerto MEDIDO daquele horizonte (ACERTO_POR_DURACAO). */
  const durFit = (name: string, d: DuracaoOp): number => {
    const cls = /varredura|turtle|engolimento|comando|momento|2BR|squeeze|rompimento|absorção|BOS/.test(name)
      ? "fluxo"
      : /martelo|estrela|doji|corvo|soldado|harami|perfurante|nuvem|método|pin|rejeição/.test(name)
        ? "padrao"
        : "estrutura";
    const FIT: Record<string, Record<DuracaoOp, number>> = {
      fluxo: { "30s": 1.25, "1m": 1.05, "5m": 0.85 },
      padrao: { "30s": 0.9, "1m": 1.2, "5m": 1.0 },
      estrutura: { "30s": 0.8, "1m": 0.95, "5m": 1.25 },
    };
    return FIT[cls][d];
  };
  /* FIT PERSONALIZADO (rodada 15): as SUAS operações reais ensinam o motor —
     famílias que você acerta de verdade (nota ponderada, n ≥ 3) ganham
     prioridade na seleção da estratégia para aquela duração. */
  const famSimples = (name: string): string => {
    if (/varredura|turtle|spring|upthrust/.test(name)) return "falha de rompimento";
    if (/martelo|estrela|rejeição de|corpo com corpo|pin bar/.test(name)) return "rejeição em zona";
    if (/engolimento|outside/.test(name)) return "absorção (engolimento)";
    if (/corvos|soldados|harami|continuação|entrega futura|retração à média|inside|acúmulo|momento|comando/.test(name))
      return "continuação com o fluxo";
    if (/fechamento na borda|RSI|estacado|3 pra 1|descanso/.test(name)) return "reversão à média (range)";
    if (/W \(|M \(|3º toque/.test(name)) return "zonas e estrutura (toques)";
    return "price action combinado";
  };
  const seuFit = (name: string, d: DuracaoOp): number => {
    if (!input.perfis?.length) return 0;
    const fam = famSimples(name);
    const p = input.perfis.find(
      (pf) => pf.family === fam && (pf.duracao === d || pf.duracao === "todas") && pf.n >= 3,
    );
    if (!p) return 0;
    // bônus limitado: o que você acerta DE VERDADE vem primeiro
    return p.weightedWinRate >= 0.65 ? 0.1 : p.weightedWinRate <= 0.35 ? -0.08 : 0;
  };
  const melhorPara = (d: DuracaoOp): { nome: string; clareza: number } => {
    const pool = sideHits.length ? sideHits : hits;
    if (!pool.length) return { nome: "—", clareza: 0 };
    const score = (h2: { name: string; dir: number; weight: number }) =>
      clarityOf(h2) * (durFit(h2.name, d) + seuFit(h2.name, d));
    const top = pool.reduce((a2, b2) => (score(b2) >= score(a2) ? b2 : a2));
    const base = clarityOf(top);
    const clareza = Math.round(
      clamp(
        (input.acertoBase?.[d] ?? ACERTO_POR_DURACAO[d]) +
          (base - 70) * 0.55 +
          (durFit(top.name, d) - 1) * 22 +
          seuFit(top.name, d) * 30,
        35,
        97,
      ),
    );
    return { nome: top.name, clareza };
  };
  const porDuracao: Record<DuracaoOp, { nome: string; clareza: number }> = {
    "30s": melhorPara("30s"),
    "1m": melhorPara("1m"),
    "5m": melhorPara("5m"),
  };
  const selDur = porDuracao[duracao];
  const outrasDuracoes = DURACOES.filter((d) => d !== duracao)
    .map((d) => `${DURACAO_LABEL[d]}: ${porDuracao[d].clareza}% em "${porDuracao[d].nome}"`)
    .join(" · ");

  const aplicacaoDe = (fam: string): string => {
    if (fam.startsWith("falha de rompimento"))
      return "entrada imediata contra a varredura, stop além do extremo furado, alvo no lado oposto do range; invalida se fechar além do extremo.";
    if (fam.startsWith("reversão por rejeição"))
      return "entrada a favor do fechamento da rejeição, stop além do pavio rejeitado, alvo no próximo topo/fundo; invalida se o corpo fechar além do pavio.";
    if (fam.startsWith("absorção"))
      return "entrada no fechamento do engolimento, stop além do corpo engolido, continuação esperada no sentido da absorção.";
    if (fam.startsWith("continuação"))
      return "entrada a favor do fluxo no fechamento atual, stop além da vela de comando, alvo por extensão do movimento.";
    if (fam.startsWith("reversão à média"))
      return "entrada na borda do range com o gatilho de volta à média, stop além da borda, alvo na média/lado oposto do range.";
    if (fam.startsWith("zonas e estrutura"))
      return "entrada no reteste da zona com gatilho, stop além da zona, alvo na extremidade do canal.";
    return "entrada na direção do confluente dominante, stop além do extremo do gatilho.";
  };

  /* plano de execução medido (stop/alvo/R:R) — só existe quando há operação */
  const plano = planoDeOperacao(sinal, duracao, candles, input.planoReal?.[duracao]);
  const planoTexto = plano ? ` Plano de execução: ${plano.resumo}. ${plano.entrada} ${plano.gestao}` : "";

  const estrategia =
    sinal !== "SEM ENTRADA" && selDur.nome !== "—"
      ? `⚡ ${sinal} — SINAL PARA ${DURACAO_LABEL[duracao]} · estratégia selecionada: "${selDur.nome}" (${famOf(selDur.nome)}) — clareza ${selDur.clareza}% nesta duração. Previsão: ${DURACAO_PREVISAO[duracao]}.${hits.length > 1 ? ` ${hits.length - 1} confluência(s) na mesma direção.` : ""} Como aplicar: ${aplicacaoDe(famOf(selDur.nome))} ⏱ Comparações: ${outrasDuracoes}.${planoTexto}`
      : hits.length
        ? `Sem estratégia clara para ${DURACAO_LABEL[duracao]} (maior clareza: ${selDur.clareza}% em "${selDur.nome !== "—" ? selDur.nome : hits[0].name}") — os padrões presentes não se destacam o suficiente. O gráfico está mostrando que NÃO é bom operar agora.`
        : `Nenhum padrão estratégico identificado neste gráfico para ${DURACAO_LABEL[duracao]} — o gráfico está mostrando que NÃO é bom operar agora.`;

  const vereditoFinal =
    sinal === "SEM ENTRADA"
      ? `SEM ENTRADA no ${input.assetName} — ${motivosSemEntrada[0]} Não forçar operação: dizer "não" também é decisão.`
      : `${sinal} no ${input.assetName} — nota ${nota}/100 e confiança ${confianca}%. ${estruturaDetail} ${bestBuy && dir > 0 ? `Gatilho: ${bestBuy.name}. ` : bestSell && dir < 0 ? `Gatilho: ${bestSell.name}. ` : ""}${estrategia} Fluxo e estrutura confirmam a mesma direção; respeitar gestão de risco.`;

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
    gatilhos: hits.map((h) => h.name),
    estrategia,
    leituraVela,
    duracao,
    duracaoLabel: DURACAO_LABEL[duracao],
    previsao: DURACAO_PREVISAO[duracao],
    clarezaPorDuracao: {
      "30s": porDuracao["30s"].clareza,
      "1m": porDuracao["1m"].clareza,
      "5m": porDuracao["5m"].clareza,
    },
    estrategiaPorDuracao: {
      "30s": porDuracao["30s"].nome,
      "1m": porDuracao["1m"].nome,
      "5m": porDuracao["5m"].nome,
    },
    plano,
    volumeLido: reading.volume ? { painel: reading.volume.painel, barras: reading.volume.barras } : undefined,
    /* features da probabilidade calibrada: volatilidade relativa, qualidade da
       tendência, impulso e confluência — tudo já medido nesta análise */
    calibFeatures: [
      nota / 100,
      clamp(atrVal / (rangeVal || 1), 0, 1),
      clamp(Math.abs(slopeMove), 0, 1),
      clamp(r2, 0, 1),
      impulseUp ? 1 : impulseDown ? -1 : 0,
      Math.min(1, hits.length / 6),
      clamp(reading.quality / 100, 0, 1),
      clamp(reading.candles.length / 60, 0, 1),
    ],
  };

  /* ÍNDICE MEDIDO (rodada 23): só existe para a duração que passou no teste
     fora da amostra (hoje: 5 min). Não é "probabilidade de acerto" — é a
     posição do sinal na distribuição medida, com a fonte sempre à mostra. */
  const modelo: CalibModel | undefined = CALIB_MODEL[duracao];
  if (modelo && report.calibFeatures) {
    const p = calibProbability(report.calibFeatures, modelo);
    const q = modelo.q;
    let posto = 0;
    for (let i = 0; i < q.length - 1; i++) {
      const a = q[i];
      const b = q[i + 1];
      if (p >= b) posto = i + 1;
      else if (p > a) {
        posto = i + (p - a) / Math.max(1e-9, b - a);
        break;
      } else break;
    }
    const idx = Math.round(clamp((posto / (q.length - 1)) * 100, 1, 99));
    report.indiceMedido = idx;
    report.indiceFonte = `medido em ${modelo.n} sinais de candles reais; no teste fora da amostra (${modelo.nTeste} sinais) acertou ${(modelo.acertoTeste * 100).toFixed(1).replace(".", ",")}% contra ${(modelo.base * 100).toFixed(1).replace(".", ",")}% da base`;
  }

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
    gatilhos: [],
    estrategia: "—",
    duracao: input.duracao ?? "1m",
    duracaoLabel: DURACAO_LABEL[input.duracao ?? "1m"],
    previsao: DURACAO_PREVISAO[input.duracao ?? "1m"],
    clarezaPorDuracao: { "30s": 0, "1m": 0, "5m": 0 },
    estrategiaPorDuracao: { "30s": "—", "1m": "—", "5m": "—" },
    plano: null,
    leituraVela: "—",
  };
}
