import type { JournalEntry, LearningRule } from "./engine";

/* Regras evolutivas AUTOMÁTICAS — derivadas do diário de WIN/LOSS.
   "A cada WIN, a cada LOSS, o site vai melhorando": cada marcação
   recalcula estas regras e elas passam a valer nas próximas análises
   (mesmo mecanismo das regras manuais do Cap. 8: ajuste de nota por
   direção e por gatilho). Identificadores estáveis (auto-…) fazem a
   releitura SUBSTITUIR as regras antigas em vez de acumular. */

const normName = (g: string) => g.replace(/\s*\(.*\)\s*/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

export function deriveAutoRules(journal: JournalEntry[]): LearningRule[] {
  const marks = journal.filter((e) => e.outcome === "WIN" || e.outcome === "LOSS");
  const rules: LearningRule[] = [];
  const now = Date.now();

  // por direção do sinal (COMPRA/VENDA)
  for (const [sinal, trigger] of [
    ["COMPRA", "compra"],
    ["VENDA", "venda"],
  ] as const) {
    const dm = marks.filter((e) => e.sinal === sinal);
    const wins = dm.filter((e) => e.outcome === "WIN").length;
    const n = dm.length;
    if (n >= 4 && wins / n < 0.4 && n - wins >= 3) {
      rules.push({
        id: `auto-dir-${trigger}`,
        text: `Diário de evolução: ${n - wins} LOSS em ${n} sinais de ${sinal} — confiança desse lado reduzida`,
        trigger,
        delta: -4,
        createdAt: now,
      });
    } else if (n >= 4 && wins / n >= 0.7 && wins >= 3) {
      rules.push({
        id: `auto-dir-${trigger}`,
        text: `Diário de evolução: ${wins} WIN em ${n} sinais de ${sinal} — bom histórico desse lado`,
        trigger,
        delta: 3,
        createdAt: now,
      });
    }
  }

  // por gatilho (padrões que apareceram na análise das operações marcadas)
  const byTrigger = new Map<string, { w: number; l: number }>();
  for (const e of marks) {
    for (const g of e.gatilhos ?? []) {
      const k = normName(g);
      if (!k) continue;
      const rec = byTrigger.get(k) ?? { w: 0, l: 0 };
      if (e.outcome === "WIN") rec.w += 1;
      else rec.l += 1;
      byTrigger.set(k, rec);
    }
  }
  for (const [name, { w, l }] of byTrigger) {
    const n = w + l;
    if (n >= 4 && w / n < 0.35 && l >= 3) {
      rules.push({
        id: `auto-gat-${name}`,
        text: `Diário de evolução: o padrão "${name}" apareceu em ${l} LOSS de ${n} marcações — descontar quando ele for o gatilho`,
        trigger: "qualquer",
        delta: -3,
        createdAt: now,
      });
    } else if (n >= 4 && w / n >= 0.75 && w >= 3) {
      rules.push({
        id: `auto-gat-${name}`,
        text: `Diário de evolução: o padrão "${name}" apareceu em ${w} WIN de ${n} marcações — reforçar quando ele for o gatilho`,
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
}

export function deriveStrategyStats(journal: JournalEntry[]): StrategyStat[] {
  const map = new Map<string, { n: number; wins: number }>();
  for (const e of journal) {
    const fams = new Set((e.gatilhos ?? []).map(strategyFamily));
    if (fams.size === 0) continue;
    for (const fam of fams) {
      const cur = map.get(fam) ?? { n: 0, wins: 0 };
      cur.n += 1;
      if (e.outcome === "WIN") cur.wins += 1;
      map.set(fam, cur);
    }
  }
  return [...map.entries()]
    .map(([family, s]) => ({ family, n: s.n, wins: s.wins, winRate: s.n ? s.wins / s.n : 0 }))
    .sort((a, b) => b.n - a.n);
}

export function mergeAutoRules(manual: LearningRule[], journal: JournalEntry[]): LearningRule[] {
  return [...deriveAutoRules(journal), ...manual.filter((r) => !r.id.startsWith("auto-"))];
}
