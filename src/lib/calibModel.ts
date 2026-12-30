/* GERADO por scripts/train-calib.mjs — NÃO editar à mão.
   Probabilidade calibrada de o preço andar 0,15 ATR a favor no horizonte
   da operação. Treinado e validado em candles REAIS (fora da amostra no
   fim de cada série). */
import type { DuracaoOp } from "./engine";
import type { CalibModel } from "./calib";

export const CALIB_MODEL: Partial<Record<DuracaoOp, CalibModel>> = {
  "5m": {
    b: -0.075518,
    w: [0.110731, -0.148062, -0.117974, -0.034562, 0.185710, 0.036435, 0.000000, -0.000000],
    mean: [0.759935, 0.166613, 0.676270, 0.557642, 0.073699, 0.372953, 0.900000, 0.666667],
    sd: [0.081648, 0.068891, 0.260898, 0.263797, 0.730470, 0.238024, 0.000000, 0.000000],
    n: 2533,
    base: 0.498753,
    brier: 0.244505,
    acertoTeste: 0.564838,
    nTeste: 802,
    p10: 0.390099,
    p90: 0.570526,
    fonte: "candles reais: EURUSD H1, AAPL D1, BTCUSD mensal (scripts/data)",
    data: "2026-12-30",
  },
};
