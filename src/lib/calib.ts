/* ============================================================
   PROBABILIDADE CALIBRADA (rodada 23)
   A clareza do motor é uma fórmula; isto aqui é MEDIÇÃO. Um modelo
   logístico treinado em sinais de candles REAIS (scripts/train-calib.mjs)
   transforma o que o motor viu em probabilidade de o preço andar 0,15 ATR
   a favor no horizonte da operação.

   Regra de honestidade: se o modelo não existe ou a amostra é pequena,
   NADA é exibido — nunca inventamos um "92% de certeza".
   ============================================================ */
import type { DuracaoOp } from "./engine";

/** o que o modelo enxerga (tudo já calculado pelo motor na análise) */
export interface CalibInput {
  nota: number;
  estrutura: number;
  fluxo: number;
  aceleracao: number;
  contexto: number;
  priceAction: number;
  indicadores: number;
  /** quantos gatilhos de price action dispararam */
  gatilhos: number;
  /** qualidade da extração do print (0–100) */
  quality: number;
  /** velas lidas */
  candles: number;
}

export interface CalibWeights {
  b: number;
  w: number[];
  mean: number[];
  sd: number[];
}

export interface CalibModel extends CalibWeights {
  /** sinais usados no treino */
  n: number;
  /** acerto base do horizonte (taxa de referência) */
  base: number;
  /** erro de Brier fora da amostra (menor = melhor; 0,25 = moeda) */
  brier: number;
  /** acerto do modelo no teste fora da amostra (0–1) */
  acertoTeste: number;
  /** sinais do teste */
  nTeste: number;
  /** 11 quantis (0,10,…,100%) da probabilidade no treino — o índice 0–100 é a
      posição do sinal nessa distribuição (não satura como faixa fixa) */
  q: number[];
  /** de onde vieram os dados */
  fonte: string;
  /** quando foi treinado */
  data: string;
}

export const CALIB_FEATURES = [
  "nota",
  "estrutura",
  "fluxo",
  "aceleracao",
  "contexto",
  "priceAction",
  "indicadores",
  "gatilhos",
  "quality",
  "candles",
] as const;

/** vetor na ordem de CALIB_FEATURES, já normalizado em 0–1 */
export function calibVector(x: CalibInput): number[] {
  return [
    x.nota / 100,
    x.estrutura / 100,
    x.fluxo / 100,
    x.aceleracao / 100,
    x.contexto / 100,
    x.priceAction / 100,
    x.indicadores / 100,
    Math.min(1, x.gatilhos / 6),
    x.quality / 100,
    Math.min(1, x.candles / 60),
  ];
}

/** probabilidade (0–1) do modelo para o vetor */
export function calibProbability(v: number[], m: CalibWeights): number {
  let z = m.b;
  for (let i = 0; i < v.length; i++) z += m.w[i] * ((v[i] - m.mean[i]) / (m.sd[i] || 1));
  return 1 / (1 + Math.exp(-z));
}

/**
 * Probabilidade calibrada para a duração, em % (0 = sem modelo).
 * Só devolve número quando o modelo existe e foi treinado em amostra
 * suficiente (n ≥ 200 sinais).
 */
export function probabilidadeCalibrada(
  x: CalibInput,
  duracao: DuracaoOp,
  modelos: Partial<Record<DuracaoOp, CalibModel>> | null,
): number | null {
  const m = modelos?.[duracao];
  if (!m || m.n < 200) return null;
  const p = calibProbability(calibVector(x), m);
  return Math.round(Math.max(1, Math.min(99, p * 100)));
}
