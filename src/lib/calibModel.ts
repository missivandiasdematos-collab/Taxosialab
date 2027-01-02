/* GERADO por scripts/train-calib.mjs — NÃO editar à mão.
   Probabilidade calibrada de o preço andar 0,15 ATR a favor no horizonte
   da operação. Treinado e validado em candles REAIS (fora da amostra no
   fim de cada série). */
import type { DuracaoOp } from "./engine";
import type { CalibModel } from "./calib";

export const CALIB_MODEL: Partial<Record<DuracaoOp, CalibModel>> = {

};
