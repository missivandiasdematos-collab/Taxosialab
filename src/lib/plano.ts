/* ============================================================
   PLANO DE OPERAÇÃO — como executar o sinal (stop, alvo, R:R).

   Constantes MEDIDAS em scripts/plano.test.mjs (4.000 cenários,
   validado em 2 seeds): para cada sinal do motor a operação foi
   simulada candle a candle no futuro do cenário — toca o stop → −1R;
   toca o alvo → +R:R; senão sai no fim da operação.

   Regra do plano (honesta, sem inventar):
   • 30s / 1m → alvo fixo com R:R 1:2 (stop 0,8×ATR · alvo 1,6×ATR),
     escolhido por maior expectativa com stop-out ≤ 25% e platô estável.
   • 5m → saída por tempo. MEDIDO: qualquer stop dentro do horizonte
     corta ganhadores (expectativa cai abaixo de segurar até o fim), então
     o plano é sair no fim da operação com invalidação ESTRUTURAL.
   Isto é calibração em regimes sintéticos — não promessa de mercado real.
   ============================================================ */

import type { Candle } from "./chart";
import type { DuracaoOp, Sinal } from "./engine";
import { fmt1 } from "./format";

export type PlanoModo = "alvo" | "tempo";

export interface PlanoOperacao {
  modo: PlanoModo;
  /** stop em múltiplos de ATR (null = sem stop fixo: invalidação estrutural) */
  stopAtr: number | null;
  /** alvo em múltiplos de ATR (null = saída no fim da operação) */
  alvoAtr: number | null;
  /** risco:retorno do plano (null quando não há alvo fixo) */
  rr: number | null;
  /** % medido de sinais que atingiram o alvo (no horizonte da duração) */
  alvoTaxa: number;
  /** % medido de sinais estopados antes do fim */
  stopOut: number;
  /** expectativa medida em R por operação */
  expR: number;
  /** quantos sinais entraram na medição */
  n: number;
  /** acerto medido ENTRANDO NO FECHAMENTO DA VELA SEGUINTE (entrada confirmada) */
  confTaxa: number;
  /** acerto medido entrando imediatamente (sem confirmação) */
  semConfTaxa: number;
  /** % de sinais que sobrevivem à confirmação (os demais devem ser descartados) */
  confMantidos: number;
  /** instrução curta de entrada */
  entrada: string;
  /** stop em % do range visível do gráfico analisado (quando há candles) */
  stopPctRange: number | null;
  /** alvo em % do range visível do gráfico analisado */
  alvoPctRange: number | null;
  /** linha curta para a interface (stop/alvo/R:R + medição) */
  resumo: string;
  /** como executar: entrada, invalidação e saída */
  gestao: string;
}

export interface PlanoMedido {
  modo: PlanoModo;
  stopAtr: number | null;
  alvoAtr: number | null;
  rr: number | null;
  alvoTaxa: number;
  stopOut: number;
  expR: number;
  n: number;
}

/** constantes medidas — ver cabeçalho e docs (rodada 19) */
export const PLANO_MEDIDO: Record<DuracaoOp, PlanoMedido> = {
  "30s": { modo: "alvo", stopAtr: 0.8, alvoAtr: 1.6, rr: 2, alvoTaxa: 18, stopOut: 20, expR: 0.556, n: 2348 },
  "1m": { modo: "alvo", stopAtr: 0.8, alvoAtr: 1.6, rr: 2, alvoTaxa: 42, stopOut: 24, expR: 0.87, n: 2348 },
  "5m": { modo: "tempo", stopAtr: null, alvoAtr: null, rr: null, alvoTaxa: 0, stopOut: 0, expR: 1.758, n: 2348 },
};

/** Entrada confirmada — medido em 640 sinais (rodada 21).
 *  Entrar no fechamento da PRÓXIMA vela (a favor do sinal) em vez de entrar
 *  imediatamente. Descarta os sinais cuja vela seguinte fecha contra. */
export const ENTRADA_CONFIRMADA: Record<DuracaoOp, { taxa: number; semConfirmacao: number; mantidos: number }> = {
  "30s": { taxa: 73.7, semConfirmacao: 67.8, mantidos: 61.3 },
  "1m": { taxa: 83.7, semConfirmacao: 74.8, mantidos: 61.3 },
  "5m": { taxa: 91.3, semConfirmacao: 81.4, mantidos: 61.3 },
};

const num = fmt1;

/** ATR local (mesma definição do motor: média do true range recente). */
function atrLocal(candles: Candle[], period = 10): number {
  if (candles.length < 2) return 0;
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

/**
 * Plano de execução para o sinal na duração escolhida.
 * Devolve null quando não há operação (SEM ENTRADA) — dizer "não" é decisão.
 */
export function planoDeOperacao(
  sinal: Sinal,
  duracao: DuracaoOp,
  candles?: Candle[],
  /** plano medido em dados REAIS do usuário (rodada 22) — substitui o de fábrica */
  medido?: PlanoMedido,
): PlanoOperacao | null {
  if (sinal === "SEM ENTRADA") return null;
  const m = medido ?? PLANO_MEDIDO[duracao];

  let stopPctRange: number | null = null;
  let alvoPctRange: number | null = null;
  if (candles && candles.length >= 5) {
    const atr = atrLocal(candles);
    let lo = Infinity;
    let hi = -Infinity;
    for (const k of candles) {
      lo = Math.min(lo, k.l);
      hi = Math.max(hi, k.h);
    }
    const range = hi - lo;
    if (range > 0 && atr > 0) {
      if (m.stopAtr !== null) stopPctRange = (100 * m.stopAtr * atr) / range;
      if (m.alvoAtr !== null) alvoPctRange = (100 * m.alvoAtr * atr) / range;
    }
  }

  const pct = (v: number) => `${num(v * 100)}% do range`;
  // expectativa pode ser negativa quando medida no mercado real — nunca "esconder" o sinal
  const expR = `${m.expR >= 0 ? "+" : "−"}${Math.abs(m.expR).toFixed(2).replace(".", ",")}R`;
  // de onde vêm as taxas: dado REAL do usuário ou a medição de fábrica
  const fonte = medido ? " nos SEUS dados reais" : "";
  const taxaAlvo = `${num(m.alvoTaxa)}%`;

  const resumo =
    m.modo === "alvo"
      ? `stop ${num(m.stopAtr!)}×ATR${stopPctRange !== null ? ` (${pct(stopPctRange)})` : ""} · alvo ${num(m.alvoAtr!)}×ATR${alvoPctRange !== null ? ` (${pct(alvoPctRange)})` : ""} · R:R 1:${m.rr} — medido${fonte}: alvo ${taxaAlvo} · stop ${num(m.stopOut)}% · ${expR} por operação`
      : `saída no fim da operação · sem stop fixo (medido${fonte}: stop dentro de ${duracao} corta ganhadores) · ${expR} por operação`;

  const conf = ENTRADA_CONFIRMADA[duracao];
  const ganho = conf.taxa - conf.semConfirmacao;

  const entrada = `ENTRADA CONFIRMADA: aguarde o fechamento da vela atual. Se ela fechar A FAVOR do sinal, entre no fechamento dela; se fechar CONTRA, não entre (descarte o sinal). Medido: acerto ${conf.taxa.toFixed(1).replace(".", ",")}% com confirmação contra ${conf.semConfirmacao.toFixed(1).replace(".", ",")}% entrando na hora (+${ganho.toFixed(1).replace(".", ",")} pontos), mantendo ${conf.mantidos.toFixed(0)}% dos sinais.`;

  const gestao =
    m.modo === "alvo"
      ? `Só entrar na vela confirmada (ver acima) e nunca perseguir preço. Stop ${num(m.stopAtr!)}× a volatilidade média (ATR) contra a direção da entrada; alvo ${num(m.alvoAtr!)}×ATR a favor (risco:retorno 1:${m.rr}). Invalida se tocar o stop antes do alvo — sair sem esperança. Sem alvo nem stop até o fim: sair no fim da operação de ${duracao === "30s" ? "30 segundos" : "1 minuto"}.`
      : `Entrar no fechamento da vela atual e SAIR no fim da operação de 5 minutos (execução por tempo). Sem stop fixo: a medição mostra que stop apertado dentro de 5 min corta ganhadores. Invalidação é ESTRUTURAL — se o preço fechar além do extremo que gerou o sinal (topo/fundo de origem), a tese morreu: sair antes do tempo.`;

  return {
    modo: m.modo,
    stopAtr: m.stopAtr,
    alvoAtr: m.alvoAtr,
    rr: m.rr,
    alvoTaxa: m.alvoTaxa,
    stopOut: m.stopOut,
    expR: m.expR,
    n: m.n,
    confTaxa: conf.taxa,
    semConfTaxa: conf.semConfirmacao,
    confMantidos: conf.mantidos,
    entrada,
    stopPctRange,
    alvoPctRange,
    resumo,
    gestao,
  };
}
