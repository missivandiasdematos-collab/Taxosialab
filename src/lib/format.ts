/* ============================================================
   Formatação numérica pt-BR — uma fonte só para o site inteiro.
   (Antes: cada componente tinha o seu `fmt`.)
   ============================================================ */

/** uma casa decimal com vírgula (1.5 → "1,5") */
export const fmt1 = (v: number) => v.toFixed(1).replace(".", ",");

/** inteiro com separador de milhar (1899 → "1.899") */
export const fmtInt = (v: number) => Math.round(v).toLocaleString("pt-BR");

/** percentual inteiro (0.72 → "72%") */
export const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
