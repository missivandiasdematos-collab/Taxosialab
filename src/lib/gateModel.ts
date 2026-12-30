/* GERADO por scripts/train-gate.mjs — NÃO editar à mão.
   Modelo de portas: probabilidade de a imagem ser um gráfico de candles.
   Treinado em 96 gráficos renderizados + 72 imagens que NÃO
   são gráfico (foto/texto/ruído/livro de ofertas/editor). */
import type { GateModel } from "./vision";

export const GATE_MODEL: GateModel = {
  b: 0.858203,
  w: [0.315743, 0.306740, -0.275798, -0.014811, 0.999176, 0.365363, -0.117719, 1.070660, 0.817319, -0.274209, -0.157779, 0.488728, 0.220135, -0.069307, 0.115809, 0.247356, -0.409107, -0.203197],
  mean: [0.539530, 0.549259, 0.438760, 0.379013, 0.642857, 0.464204, 0.513206, 0.635746, 0.527736, 0.574901, 0.469246, 0.526389, 0.233418, 0.712891, 0.713428, 0.370641, 0.351760, 0.218560],
  sd: [0.362952, 0.322210, 0.274520, 0.266225, 0.479157, 0.276944, 0.246574, 0.236646, 0.368258, 0.277228, 0.266053, 0.383577, 0.174872, 0.183441, 0.191687, 0.340768, 0.385049, 0.250415],
  versao: "2026-12-30-168",
  nTreino: 168,
};
