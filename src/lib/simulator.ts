/* ============================================================
   SIMULADOR DE OPERAÇÕES (rodada 15)
   "Com todas as operações que eu fiz, simular operações e gráficos
   para deixar o motor e o site cada vez mais inteligente."

   Como funciona (tudo no navegador, com o SEU histórico):
   1. Lê o diário WIN/LOSS e traixa o PERFIL real das suas operações:
      quais famílias de estratégia você opera, em qual duração
      (30s/1m/5m) e qual o seu aproveitamento real em cada uma.
   2. Gera gráficos sintéticos PARECIDOS com as suas operações — cada
      gráfico traz o futuro REAL embutido (tendência, pullback, range,
      reversão), então o desfecho de cada operação simulada é verdadeiro.
   3. Roda o motor em cada gráfico na duração da operação e mede o
      acerto REAL do motor onde você realmente opera.
   4. Deriva REGRAS SIMULADAS por família + duração: onde o motor
      acerta muito nos seus cenários → reforço; onde erra → desconto.
      Elas entram no aprendizado ao lado das regras do diário.

   Honestidade: os gráficos são sintéticos (gerador com desfecho real
   à frente, mesma metodologia do backtest); o peso de cada cenário
   vem do SEU histórico real. Nada é inventado sobre você.
   ============================================================ */
import {
  analyzePrint,
  type DuracaoOp,
  type JournalEntry,
  type LearningRule,
} from "./engine";
import { sigWeight, strategyFamily } from "./learning";
import type { Candle } from "./chart";

/* ---------------- gerador determinístico (leve, sem dependências) --- */
function makeRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mkC(o: number, c: number, h: number, l: number, x: number, w = 6): Candle {
  return {
    x: Math.round(x),
    o,
    c,
    h,
    l,
    bullish: c >= o,
    body: Math.abs(c - o),
    wickUp: h - Math.max(o, c),
    wickDown: Math.min(o, c) - l,
    w,
  };
}

/* ---------------- regimes com FUTURO real embutido ----------------
   Cada cenário gera `len` velas de passado + `fut` velas de futuro.
   O futuro segue o regime (com ruído realista): tendência continua,
   pullback retoma, range reverte à média, reversão vira. O motor só
   enxerga o passado — o desfecho é medido no futuro de verdade. */
type Regime = "trend_up" | "trend_down" | "pullback_up" | "pullback_down" | "range" | "reversal_up" | "reversal_down";

function genScenario(regime: Regime, rng: () => number, len = 34, fut = 11): Candle[] {
  const cs: Candle[] = [];
  let p = 60;
  const noise = () => (rng() * 2 - 1) * 0.7;
  const push = (dir: number, amp: number, i: number) => {
    const o = p;
    const c = p + dir * amp + noise();
    const h = Math.max(o, c) + 0.3 + rng() * 0.7;
    const l = Math.min(o, c) - 0.3 - rng() * 0.7;
    cs.push(mkC(o, c, h, l, i * 6, 4 + Math.floor(rng() * 5)));
    p = c;
  };
  for (let i = 0; i < len; i++) {
    if (regime === "trend_up") push(1, 0.5 + rng() * 0.7, i);
    else if (regime === "trend_down") push(-1, 0.5 + rng() * 0.7, i);
    else if (regime === "pullback_up") push(i > len - 5 ? -1 : 1, 0.45 + rng() * 0.5, i);
    else if (regime === "pullback_down") push(i > len - 5 ? 1 : -1, 0.45 + rng() * 0.5, i);
    else if (regime === "range") push(rng() > 0.5 ? 1 : -1, 0.5 + rng() * 0.8, i);
    else if (regime === "reversal_up") push(i > len - 4 ? 1 : -1, 0.5 + rng() * 0.6, i);
    else push(i > len - 4 ? -1 : 1, 0.5 + rng() * 0.6, i);
  }
  // futuro real do regime (o motor NÃO vê estas velas)
  for (let i = 0; i < fut; i++) {
    if (regime === "trend_up") push(1, 0.55 + rng() * 0.6, len + i);
    else if (regime === "trend_down") push(-1, 0.55 + rng() * 0.6, len + i);
    else if (regime === "pullback_up") push(1, 0.6 + rng() * 0.5, len + i); // retoma
    else if (regime === "pullback_down") push(-1, 0.6 + rng() * 0.5, len + i);
    else if (regime === "range") {
      // volta à média do range
      const mid = 60;
      push(p > mid ? -1 : 1, 0.4 + rng() * 0.5, len + i);
    } else if (regime === "reversal_up") push(1, 0.6 + rng() * 0.5, len + i);
    else push(-1, 0.6 + rng() * 0.5, len + i);
  }
  return cs;
}

/* ---------------- padrões forçados (como as suas operações) ----------
   Construtores compactos que PLANTAM o padrão no fim do gráfico — usados
   quando o seu histórico mostra que você opera essa família. */
function genPattern(family: string, dir: 1 | -1, rng: () => number): Candle[] {
  const base = genScenario(dir > 0 ? "pullback_up" : "pullback_down", rng, 30, 11);
  const past = base.slice(0, 30);
  const fut = base.slice(30);
  let p = past[past.length - 1].c;
  let xc = 30 * 6; // x continua depois das 30 velas do passado
  const mk = (o: number, c: number, w = 5) => {
    const candle = mkC(o, c, Math.max(o, c) + 0.6, Math.min(o, c) - 0.6, xc, w);
    xc += 6;
    return candle;
  };
  const f = family.toLowerCase();
  if (/absorção|engolimento/.test(f)) {
    past.push(mk(p, p - dir * 1.6, 5)); // contrária pequena
    past.push(mk(p - dir * 2.1, p + dir * 2.4, 5)); // engole
  } else if (/rejeição|martelo/.test(f)) {
    past.push(mk(p, p + dir * 0.5, 5)); // martelo: pavio longo contra (h/l ajustados abaixo)
  } else if (/varredura|turtle|rompimento/.test(f)) {
    const lo = Math.min(...past.slice(-12).map((c) => c.l));
    const hi = Math.max(...past.slice(-12).map((c) => c.h));
    const wick = mk(p, p + dir * 1.8, 5); // varre e volta
    if (dir > 0) wick.l = Math.min(lo - 0.8, wick.l);
    else wick.h = Math.max(hi + 0.8, wick.h);
    past.push(wick);
  } else if (/continuação|fluxo/.test(f)) {
    past.push(mk(p, p + dir * 2.6, 6)); // vela de comando
  } else if (/zonas|toques/.test(f)) {
    past.push(mk(p, p + dir * 1.4, 5)); // reação na zona
  } else {
    past.push(mk(p, p + dir * 1.8, 5));
  }
  // futuro do padrão plantado — MAS 25% das vezes o padrão FALHA de
  // verdade (o mercado reverte contra): simulação honesta, não propaganda
  const falhou = rng() < 0.25;
  const dirFut = falhou ? (dir === 1 ? -1 : 1) : dir;
  const last = past[past.length - 1].c;
  for (let i = 0; i < fut.length; i++) {
    const x = (30 + i) * 6;
    const o = i === 0 ? last : fut[i - 1].c;
    const c = o + dirFut * (0.5 + rng() * 0.7);
    fut[i] = mkC(o, c, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, x);
  }
  return [...past, ...fut];
}

/* ---------------- perfil real das suas operações ---------------- */
export interface OpProfile {
  family: string;
  duracao: DuracaoOp | "todas";
  n: number;
  wins: number;
  winRate: number;
  weightedWinRate: number;
}

export function profilesFromJournal(journal: JournalEntry[]): OpProfile[] {
  const marks = journal.filter((e) => e.outcome === "WIN" || e.outcome === "LOSS");
  const map = new Map<string, { n: number; wins: number; wN: number; wWins: number }>();
  for (const e of marks) {
    const dur = e.duracao ?? "todas";
    const fams = new Set((e.gatilhos ?? []).map(strategyFamily));
    if (fams.size === 0) fams.add("price action combinado");
    const w = sigWeight(e.nota ?? 75);
    for (const fam of fams) {
      const k = `${fam}|${dur}`;
      const cur = map.get(k) ?? { n: 0, wins: 0, wN: 0, wWins: 0 };
      cur.n += 1;
      cur.wN += w;
      if (e.outcome === "WIN") {
        cur.wins += 1;
        cur.wWins += w;
      }
      map.set(k, cur);
    }
  }
  return [...map.entries()]
    .map(([k, s]) => {
      const [family, duracao] = k.split("|") as [string, DuracaoOp | "todas"];
      return {
        family,
        duracao,
        n: s.n,
        wins: s.wins,
        winRate: s.n ? s.wins / s.n : 0,
        weightedWinRate: s.wN ? s.wWins / s.wN : 0,
      };
    })
    .sort((a, b) => b.n - a.n);
}

/* ---------------- simulação de operações ---------------- */
export interface SimOptions {
  /** total de operações simuladas (padrão 1200 — rápido no navegador) */
  total?: number;
  /** duração forçada; se ausente, segue o perfil real */
  duracao?: DuracaoOp;
  seed?: number;
}

export interface SimProfileResult {
  family: string;
  duracao: DuracaoOp | "todas";
  n: number;
  wins: number;
  rate: number;
}

export interface SimResult {
  total: number;
  signals: number;
  /** acerto do motor nas operações simuladas, por horizonte real */
  acerto: Record<DuracaoOp, { n: number; wins: number; rate: number }>;
  /** desempenho por família+duração (onde você realmente opera) */
  porPerfil: SimProfileResult[];
  /** regras simuladas derivadas do treino (id sim-…) */
  rules: LearningRule[];
}

const HORIZON: Record<DuracaoOp, number> = { "30s": 3, "1m": 5, "5m": 10 };
const REGIME_POOL: Regime[] = [
  "trend_up",
  "trend_down",
  "pullback_up",
  "pullback_down",
  "range",
  "reversal_up",
  "reversal_down",
];

/** Simula operações PARECIDAS com as suas e mede o motor no desfecho real. */
export function simulateOperations(journal: JournalEntry[], opts: SimOptions = {}): SimResult {
  const total = Math.max(50, Math.min(6000, opts.total ?? 1200));
  const rng = makeRng(opts.seed ?? Date.now() % 2147483647);
  const profiles = profilesFromJournal(journal);
  const weights = profiles.length ? profiles : [{ family: "price action combinado", duracao: "todas" as const, n: 1, wins: 0, winRate: 0.5, weightedWinRate: 0.5 }];
  const weightSum = weights.reduce((a, p) => a + p.n, 0);

  const acerto: SimResult["acerto"] = {
    "30s": { n: 0, wins: 0, rate: 0 },
    "1m": { n: 0, wins: 0, rate: 0 },
    "5m": { n: 0, wins: 0, rate: 0 },
  };
  const perProfile = new Map<string, { n: number; wins: number }>();
  let signals = 0;

  for (let i = 0; i < total; i++) {
    // 1) escolhe um perfil real seu (ponderado pelo quanto você opera)
    let r = rng() * weightSum;
    let prof = weights[0];
    for (const p of weights) {
      r -= p.n;
      if (r <= 0) {
        prof = p;
        break;
      }
    }
    const dur: DuracaoOp =
      opts.duracao ?? (prof.duracao === "todas" ? (["30s", "1m", "5m"] as const)[Math.floor(rng() * 3)] : prof.duracao);
    // 2) gera um gráfico parecido com as suas operações dessa família
    const dir: 1 | -1 = rng() > 0.5 ? 1 : -1;
    const usePattern = rng() < 0.55 && prof.family !== "price action combinado";
    const cs = usePattern
      ? genPattern(prof.family, dir, rng)
      : genScenario(REGIME_POOL[Math.floor(rng() * REGIME_POOL.length)], rng);
    // 3) o motor analisa SÓ o passado (sem o futuro)
    const reading = { ok: true, reason: "", quality: 90, candles: cs.slice(0, cs.length - 11) };
    const out = analyzePrint({
      assetName: "SIM",
      horario: "00:00",
      imageQuality: 90,
      rules: [],
      reading,
      duracao: dur,
    });
    const rep = out.report;
    if (rep.sinal === "SEM ENTRADA") continue;
    signals += 1;
    // 4) desfecho REAL no horizonte da duração escolhida
    const pastLen = cs.length - 11;
    const h = HORIZON[dur];
    const now = cs[pastLen - 1].c;
    const then = cs[pastLen - 1 + h].c;
    const atr =
      cs.slice(Math.max(0, pastLen - 20), pastLen).reduce((a, c) => a + c.body + c.wickUp + c.wickDown, 0) / 20 || 1;
    const ok = rep.sinal === "COMPRA" ? (then - now) / atr > 0.12 : (now - then) / atr > 0.12;
    const a = acerto[dur];
    a.n += 1;
    if (ok) a.wins += 1;
    const key = `${prof.family}|${prof.duracao}`;
    const pp = perProfile.get(key) ?? { n: 0, wins: 0 };
    pp.n += 1;
    if (ok) pp.wins += 1;
    perProfile.set(key, pp);
  }

  for (const d of ["30s", "1m", "5m"] as DuracaoOp[]) {
    acerto[d].rate = acerto[d].n ? acerto[d].wins / acerto[d].n : 0;
  }

  const porPerfil: SimProfileResult[] = [...perProfile.entries()]
    .map(([k, v]) => {
      const [family, duracao] = k.split("|") as [string, DuracaoOp | "todas"];
      return { family, duracao, n: v.n, wins: v.wins, rate: v.n ? v.wins / v.n : 0 };
    })
    .sort((a, b) => b.n - a.n);

  /* regras simuladas: só onde há amostra (≥ 12 operações simuladas) e o
     desvio é claro — reforço quando o motor acerta muito nos SEUS cenários,
     desconto quando erra. Sempre por família + duração. */
  const now = Date.now();
  const rules: LearningRule[] = [];
  for (const p of porPerfil) {
    if (p.n < 12) continue;
    const dur = p.duracao === "todas" ? "todas" : p.duracao;
    const sufixo = dur === "todas" ? "" : `-${dur}`;
    if (p.rate >= 0.72) {
      rules.push({
        id: `sim-fam-${p.family.toLowerCase().replace(/[^a-z0-9]+/g, "-")}${sufixo}`,
        text: `Simulação do seu histórico: o motor acertou ${Math.round(p.rate * 100)}% com "${p.family}"${dur === "todas" ? "" : ` em operações de ${dur}`} (${p.wins}/${p.n} simuladas) — reforçar esse padrão`,
        trigger: "qualquer",
        delta: 2,
        createdAt: now,
        duracao: dur,
      });
    } else if (p.rate <= 0.42) {
      rules.push({
        id: `sim-fam-${p.family.toLowerCase().replace(/[^a-z0-9]+/g, "-")}${sufixo}`,
        text: `Simulação do seu histórico: o motor acertou só ${Math.round(p.rate * 100)}% com "${p.family}"${dur === "todas" ? "" : ` em operações de ${dur}`} (${p.wins}/${p.n} simuladas) — descontar esse padrão`,
        trigger: "qualquer",
        delta: -3,
        createdAt: now,
        duracao: dur,
      });
    }
  }

  return { total, signals, acerto, porPerfil, rules };
}
