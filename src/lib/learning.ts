import type { JournalEntry, LearningRule } from "./engine";

/* Regras evolutivas AUTOMÁTICAS — derivadas do diário de WIN/LOSS.
   "A cada WIN, a cada LOSS, o site vai melhorando": cada marcação
   recalcula estas regras e elas passam a valer nas próximas análises
   (mesmo mecanismo das regras manuais do Cap. 8: ajuste de nota por
   direção e por gatilho). Identificadores estáveis (auto-…) fazem a
   releitura SUBSTITUIR as regras antigas em vez de acumular. */

const normName = (g: string) => g.replace(/\s*\(.*\)\s*/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

/** SIGNIFICÂNCIA da marcação conforme a nota do sinal (pedido do usuário):
   nota ≥ 80 = o motor viu muita coisa boa → mexe forte no aprendizado;
   nota 70–79 = significância normal; nota < 70 = o motor não viu tanta
   coisa boa → quase não conta. */
export function sigWeight(nota: number): number {
  if (nota >= 80) return 2;
  if (nota >= 70) return 1;
  return 0.3;
}

/** WIN/LOSS ponderado pela significância da nota. */
export function deriveAutoRules(journal: JournalEntry[]): LearningRule[] {
  const marks = journal.filter((e) => e.outcome === "WIN" || e.outcome === "LOSS");
  const rules: LearningRule[] = [];
  const now = Date.now();

  // por direção do sinal (COMPRA/VENDA) — média ponderada pela nota
  for (const [sinal, trigger] of [
    ["COMPRA", "compra"],
    ["VENDA", "venda"],
  ] as const) {
    const dm = marks.filter((e) => e.sinal === sinal);
    let wN = 0;
    let wWins = 0;
    let rawWins = 0;
    for (const e of dm) {
      const w = sigWeight(e.nota ?? 75);
      wN += w;
      if (e.outcome === "WIN") {
        wWins += w;
        rawWins += 1;
      }
    }
    const wRate = wN > 0 ? wWins / wN : 0;
    if (dm.length >= 3 && wN >= 3 && wRate < 0.4 && wN - wWins >= 2.5) {
      rules.push({
        id: `auto-dir-${trigger}`,
        text: `Diário de evolução (ponderado pela nota): ${dm.length - rawWins} LOSS em ${dm.length} sinais de ${sinal} — confiança desse lado reduzida`,
        trigger,
        delta: -4,
        createdAt: now,
      });
    } else if (dm.length >= 3 && wN >= 3 && wRate >= 0.7 && wWins >= 2.5) {
      rules.push({
        id: `auto-dir-${trigger}`,
        text: `Diário de evolução (ponderado pela nota): ${rawWins} WIN em ${dm.length} sinais de ${sinal} — bom histórico desse lado`,
        trigger,
        delta: 3,
        createdAt: now,
      });
    }
  }

  // por gatilho — mesma ponderação: LOSS de nota baixa quase não desconta
  const byTrigger = new Map<string, { w: number; l: number; wN: number; raw: number }>();
  for (const e of marks) {
    const wgt = sigWeight(e.nota ?? 75);
    for (const g of e.gatilhos ?? []) {
      const k = normName(g);
      if (!k) continue;
      const rec = byTrigger.get(k) ?? { w: 0, l: 0, wN: 0, raw: 0 };
      if (e.outcome === "WIN") rec.w += wgt;
      else rec.l += wgt;
      rec.wN += wgt;
      rec.raw += 1;
      byTrigger.set(k, rec);
    }
  }
  for (const [name, { w, l, wN, raw }] of byTrigger) {
    const rate = wN > 0 ? w / wN : 0;
    if (raw >= 3 && wN >= 3 && rate < 0.35 && l >= 2.5) {
      rules.push({
        id: `auto-gat-${name}`,
        text: `Diário de evolução (ponderado pela nota): o padrão "${name}" apareceu em LOSS de nota forte — descontar quando ele for o gatilho`,
        trigger: "qualquer",
        delta: -3,
        createdAt: now,
      });
    } else if (raw >= 3 && wN >= 3 && rate >= 0.75 && w >= 2.5) {
      rules.push({
        id: `auto-gat-${name}`,
        text: `Diário de evolução (ponderado pela nota): o padrão "${name}" apareceu em WIN de nota forte — reforçar quando ele for o gatilho`,
        trigger: "qualquer",
        delta: 2,
        createdAt: now,
      });
    }
  }

  return rules.slice(0, 12);
}

/** Junta regras automáticas recalculadas com as regras manuais (sem duplicar auto). */
/** família de estratégia de um gatilho (mesma taxonomia do motor) */
export function strategyFamily(name: string): string {
  if (/varredura|turtle|spring|upthrust/.test(name)) return "falha de rompimento";
  if (/martelo|estrela|rejeição de|corpo com corpo|pin bar/.test(name)) return "rejeição em zona";
  if (/engolimento|outside/.test(name)) return "absorção (engolimento)";
  if (/corvos|soldados|harami|continuação|entrega futura|retração à média|inside|acúmulo|momento|comando/.test(name))
    return "continuação com o fluxo";
  if (/fechamento na borda|RSI|estacado|3 pra 1|descanso/.test(name)) return "reversão à média (range)";
  if (/W \(|M \(|3º toque/.test(name)) return "zonas e estrutura (toques)";
  return "price action combinado";
}

/** estatística por família de estratégia a partir do diário WIN/LOSS */
export interface StrategyStat {
  family: string;
  n: number;
  wins: number;
  winRate: number;
  weightedRate: number;
}

export function deriveStrategyStats(journal: JournalEntry[]): StrategyStat[] {
  const map = new Map<string, { n: number; wins: number; wN: number; wWins: number }>();
  for (const e of journal) {
    const fams = new Set((e.gatilhos ?? []).map(strategyFamily));
    if (fams.size === 0) continue;
    const wgt = sigWeight(e.nota ?? 75);
    for (const fam of fams) {
      const cur = map.get(fam) ?? { n: 0, wins: 0, wN: 0, wWins: 0 };
      cur.n += 1;
      cur.wN += wgt;
      if (e.outcome === "WIN") {
        cur.wins += 1;
        cur.wWins += wgt;
      }
      map.set(fam, cur);
    }
  }
  return [...map.entries()]
    .map(([family, s]) => ({
      family,
      n: s.n,
      wins: s.wins,
      winRate: s.n ? s.wins / s.n : 0,
      weightedRate: s.wN ? s.wWins / s.wN : 0,
    }))
    .sort((a, b) => b.n - a.n);
}

export function mergeAutoRules(manual: LearningRule[], journal: JournalEntry[]): LearningRule[] {
  return [...deriveAutoRules(journal), ...manual.filter((r) => !r.id.startsWith("auto-"))];
}
