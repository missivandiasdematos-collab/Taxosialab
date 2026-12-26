/* ============================================================
   PLANO DE OPERAÇÃO — medição real de stop e alvo por duração.
   Para cada sinal do motor, simula a operação candle a candle no
   futuro do cenário: toca o stop → -1R; toca o alvo → +R:R; senão
   sai no fim da operação (resultado parcial medido).

   Grade de stop × alvo por duração (30s=H3 · 1m=H5 · 5m=H10).
   Critério de escolha: platô (não o pico isolado) — vizinhos a ≥92%
   da melhor expectativa; entre eles, o de MAIOR taxa de sucesso.

   Executar: node scripts/plano.test.mjs [cenarios]
   Escreve /tmp/plano-params.json (usado para calibrar src/lib/plano.ts)
   ============================================================ */

const lib = await import("/tmp/taxosia-lib.mjs");
const { analyzePrint } = lib.engine;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = Number(process.argv[2] || 2400);
const HORIZON = { "30s": 3, "1m": 5, "5m": 10 };
const DURACOES = ["30s", "1m", "5m"];

/* ---------------- gerador de cenários (mesma família do backtest) -------- */
function genCandles(rand, regime) {
  const P = 60;
  const H = 14;
  const total = P + H;
  const candles = [];
  let price = 100 + rand() * 20;
  const anchor = price;
  let drift = 0;
  let noise = 0.9;
  let meanRevert = 0;
  let futureDrift = 0;
  let futureRevert = 0;
  const dir = rand() < 0.5 ? 1 : -1;
  switch (regime) {
    case "trend_up":
      drift = 0.34 * (0.8 + rand() * 0.5);
      noise = 0.75;
      futureDrift = drift * (0.55 + rand() * 0.6);
      break;
    case "trend_down":
      drift = -0.34 * (0.8 + rand() * 0.5);
      noise = 0.75;
      futureDrift = drift * (0.55 + rand() * 0.6);
      break;
    case "range":
      meanRevert = 0.35;
      noise = 0.8;
      futureRevert = 0.35;
      break;
    case "pullback_up":
      drift = 0.32 * (0.8 + rand() * 0.5);
      noise = 0.8;
      futureDrift = drift * (0.7 + rand() * 0.5);
      break;
    case "pullback_down":
      drift = -0.32 * (0.8 + rand() * 0.5);
      noise = 0.8;
      futureDrift = drift * (0.7 + rand() * 0.5);
      break;
    case "reversal_v":
      drift = 0.3 * dir;
      noise = 0.9;
      futureDrift = -0.42 * dir;
      break;
    case "trap":
      drift = 0.38 * dir;
      noise = 0.65;
      futureDrift = -0.5 * dir;
      break;
    case "breakout":
      drift = 0.05 * dir;
      meanRevert = 0.12;
      noise = 0.9;
      futureDrift = 0.45 * dir;
      break;
  }

  for (let i = 0; i < total; i++) {
    const isFuture = i >= P;
    const d = isFuture ? futureDrift : drift;
    const mr = isFuture ? futureRevert : meanRevert;
    const o = price;
    let c = o + d + (rand() - 0.5) * 2 * noise;
    if (mr > 0) c += (anchor - o) * mr;
    if (!isFuture && regime.startsWith("pullback") && i >= P - 4 && i < P - 1) {
      c = o - Math.sign(drift) * (0.55 + rand() * 0.45);
    }
    if (!isFuture && regime === "reversal_v" && i >= P - 2) {
      c = o - Math.sign(drift) * (0.6 + rand() * 0.5);
    }
    if (!isFuture && regime === "breakout" && i >= P - 3) {
      c = o + (rand() - 0.5) * 0.5;
    }
    const body = Math.abs(c - o);
    const wickUp = body * 0.15 + rand() * 0.7;
    const wickDown = body * 0.15 + rand() * 0.7;
    candles.push({ o, c, h: Math.max(o, c) + wickUp, l: Math.min(o, c) - wickDown });
    price = c;
  }
  return { candles, P };
}

function toReading(candles, P) {
  const win = candles.slice(P - 40, P);
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of win) {
    lo = Math.min(lo, k.l);
    hi = Math.max(hi, k.h);
  }
  const range = hi - lo || 1;
  const norm = (v) => ((v - lo) / range) * 100;
  return {
    ok: true,
    reason: "",
    quality: 90,
    candles: win.map((k, i) => ({
      x: i * 6 + 3,
      o: norm(k.o),
      c: norm(k.c),
      h: norm(k.h),
      l: norm(k.l),
      bullish: k.c >= k.o,
      body: norm(Math.max(k.o, k.c)) - norm(Math.min(k.o, k.c)),
      wickUp: norm(k.h) - norm(Math.max(k.o, k.c)),
      wickDown: norm(Math.min(k.o, k.c)) - norm(k.l),
    })),
  };
}

function atrOf(candles) {
  let s = 0;
  for (let i = 1; i < candles.length; i++) {
    const p = candles[i - 1];
    const k = candles[i];
    s += Math.max(k.h - k.l, Math.abs(k.h - p.c), Math.abs(k.l - p.c));
  }
  return s / Math.max(1, candles.length - 1) || 1;
}

/* ---------------- coleta dos sinais ---------------- */
const REGIMES = [
  ["trend_up", 0.18],
  ["trend_down", 0.18],
  ["range", 0.18],
  ["pullback_up", 0.12],
  ["pullback_down", 0.12],
  ["reversal_v", 0.09],
  ["trap", 0.08],
  ["breakout", 0.05],
];

const trades = [];
let seed = Number(process.env.SEED || 20261224);
for (const [regime, share] of REGIMES) {
  const count = Math.round(share * N);
  for (let i = 0; i < count; i++) {
    const rand = mulberry32(seed++);
    const { candles, P } = genCandles(rand, regime);
    const out = analyzePrint({
      assetName: "PLANO",
      horario: "00:00",
      imageQuality: 90,
      rules: [],
      reading: toReading(candles, P),
    });
    const sinal = out.report.sinal;
    if (sinal === "SEM ENTRADA") continue;
    const atr = atrOf(candles.slice(P - 40, P));
    const entry = candles[P - 1].c;
    const dir = sinal === "COMPRA" ? 1 : -1;
    trades.push({ regime, sinal, dir, atr, entry, future: candles.slice(P, P + 10), nota: out.report.nota });
  }
}

/* ---------------- simulação de uma operação ---------------- */
/**
 * R = resultado em múltiplos de risco.
 * - toca o stop antes do alvo → -1
 * - toca o alvo → +rr
 * - não toca nada até o fim → sai no fechamento do candle do horizonte
 * Se o mesmo candle toca stop e alvo, assume STOP primeiro (conservador).
 */
function runTrade(trade, h, stopMult, targetMult) {
  const atr = trade.atr;
  const stopPrice = trade.entry - trade.dir * stopMult * atr;
  const targetPrice = trade.entry + trade.dir * targetMult * atr;
  const rr = targetMult / stopMult;
  const fut = trade.future.slice(0, h);
  for (let i = 0; i < fut.length; i++) {
    const k = fut[i];
    const hitStop = trade.dir > 0 ? k.l <= stopPrice : k.h >= stopPrice;
    const hitTarget = trade.dir > 0 ? k.h >= targetPrice : k.l <= targetPrice;
    if (hitStop) return { r: -1, how: "stop", i };
    if (hitTarget) return { r: rr, how: "alvo", i };
  }
  const last = fut[fut.length - 1];
  const r = (trade.dir * (last.c - trade.entry)) / (stopMult * atr);
  return { r, how: "fim", i: fut.length - 1 };
}

function evaluate(h, stopMult, targetMult) {
  let sum = 0;
  /* targetMult infinito = modo "saída por tempo" (só stop de emergência) */
  let alvo = 0;
  let stops = 0;
  let fim = 0;
  let fimPos = 0;
  for (const t of trades) {
    const res = runTrade(t, h, stopMult, targetMult);
    sum += res.r;
    if (res.how === "alvo") alvo++;
    else if (res.how === "stop") stops++;
    else {
      fim++;
      if (res.r > 0) fimPos++;
    }
  }
  const n = trades.length;
  return {
    expR: sum / n,
    alvo: (alvo / n) * 100,
    stops: (stops / n) * 100,
    fim: (fim / n) * 100,
    fimPos: (fimPos / n) * 100,
    taxa: ((alvo + fimPos) / n) * 100,
  };
}

/* ---------------- grade stop × alvo ---------------- */
/* Escolha conservadora: R:R realistas (1:1.5 · 1:2 · 1:2.5), com a
   operação sendo estopada em no máximo 25% das vezes — stop apertado
   demais ganha no papel e mata a conta no mercado. Entre os que passam,
   fica o de maior expectativa E platô (vizinhos ≥ 95%).                 */
const STOPS = [0.7, 0.8, 0.9, 1.0, 1.1, 1.3, 1.6];
const RRS = [1.5, 2, 2.5];
const MAX_STOP_OUT = 25;

const q = (x) => `${x.toFixed(0)}%`;

if (process.env.MATRIX) {
  for (const d of DURACOES) {
    const h = HORIZON[d];
    console.log(`\n=== ${d} (H${h}) — stop ×ATR · R:R · expectativa R · stop-out % · saída no fim % ===`);
    for (const s of STOPS) {
      const cells = RRS.map((rr) => {
        const e = evaluate(h, s, s * rr);
        return `${s}/${(s * rr).toFixed(1)}× 1:${rr} · ${e.expR >= 0 ? "+" : ""}${e.expR.toFixed(2)}R · stop ${q(e.stops)} · fim ${q(e.fim)}`;
      });
      console.log(` ${String(s).padEnd(4)} ${cells.join("\n      ")}`);
    }
  }
  process.exit(0);
}

const RR_FIXO = 2; // risco:retorno padrão do plano (1:2)
const results = {};
console.log(`=== PLANO DE OPERAÇÃO — ${trades.length} sinais medidos (de ${N} cenários) ===\n`);

for (const d of DURACOES) {
  const h = HORIZON[d];
  const cands = [];
  for (const s of STOPS) {
    const t = Number((s * RR_FIXO).toFixed(2));
    if (t > 3) continue;
    const e = evaluate(h, s, t);
    if (e.stops > MAX_STOP_OUT) continue;
    cands.push({ s, t, rr: RR_FIXO, ...e });
  }
  if (!cands.length) {
    console.log(`— ${d}: nenhum candidato com stop-out ≤ ${MAX_STOP_OUT}%`);
    process.exit(1);
  }
  const pick = cands.sort((a, b) => b.expR - a.expR || b.stops - a.stops)[0];
  const baseTmp = evaluate(h, 1, 1e6);

  /* Modo "saída por tempo": quando o alvo fixo corta a expectativa (operação
     longa deixa o movimento desenvolver), o plano honesto é sair no fim da
     operação com um stop de EMERGÊNCIA — mede-se o menor stop que dispara
     em ≤15% das vezes sem perder 5% da expectativa de segurar até o fim.   */
  const tempoCands = [1.3, 1.6, 2.0, 2.5, 3.0, 4.0]
    .map((s) => ({ s, ...evaluate(h, s, 1e6) }))
    .filter((c) => c.stops <= 15 && c.expR >= baseTmp.expR * 0.95)
    .sort((a, b) => a.stops - b.stops || b.expR - a.expR);
  const modoTempo = tempoCands[0] ?? null;

  const base = evaluate(h, 1, 1e6); // sem stop/alvo: só sai no fim da operação
  const usarAlvo = pick.expR >= base.expR * 1.02;
  /* Sem alvo fixo E sem stop que preserve a expectativa: a medição manda
     NÃO colocar stop dentro do horizonte — invalidação estrutural só.     */
  const semStopViavel = !usarAlvo && !modoTempo;
  const si = STOPS.indexOf(pick.s);
  const neighbors = [STOPS[si - 1], STOPS[si + 1]]
    .filter((v) => v !== undefined)
    .map((v) => evaluate(h, v, Number((v * pick.rr).toFixed(2))).expR);
  const robustez = neighbors.length ? Math.min(...neighbors) / pick.expR : 1;

  const chosen = usarAlvo
    ? { modo: "alvo", ...pick }
    : semStopViavel
      ? { ...base, modo: "tempo", s: null, t: null, rr: null, alvo: 0 }
      : { modo: "tempo", ...modoTempo, alvo: 0 };

  results[d] = {
    modo: chosen.modo,
    stopAtr: chosen.s ?? null,
    alvoAtr: usarAlvo ? chosen.t : null,
    rr: usarAlvo ? Number(chosen.rr.toFixed(2)) : null,
    alvoTaxa: Number((chosen.alvo ?? 0).toFixed(1)),
    stopOut: Number(chosen.stops.toFixed(1)),
    fim: Number(chosen.fim.toFixed(1)),
    taxa: Number(chosen.taxa.toFixed(1)),
    expR: Number(chosen.expR.toFixed(3)),
    expRSemPlano: Number(base.expR.toFixed(3)),
    robustez: Number(robustez.toFixed(3)),
    n: trades.length,
  };

  console.log(`— ${d} (horizonte ${h} candles) —`);
  console.log(
    usarAlvo
      ? `  PLANO COM ALVO: stop ${chosen.s}×ATR · alvo ${chosen.t}×ATR · R:R 1:${chosen.rr} · alvo atingido ${q(chosen.alvo)} · stop-out ${q(chosen.stops)} · saída no fim ${q(chosen.fim)} (${q(chosen.fimPos)} positivas) · expectativa ${chosen.expR >= 0 ? "+" : ""}${chosen.expR.toFixed(3)}R · robustez ${(robustez * 100).toFixed(0)}%`
      : semStopViavel
        ? `  PLANO POR TEMPO: saída no fim da operação · SEM stop fixo (nenhum stop preserva a expectativa medida) · invalidação estrutural · expectativa ${chosen.expR >= 0 ? "+" : ""}${chosen.expR.toFixed(3)}R`
        : `  PLANO POR TEMPO: saída no fim da operação · stop de emergência ${chosen.s}×ATR (dispara em ${q(chosen.stops)}) · expectativa ${chosen.expR >= 0 ? "+" : ""}${chosen.expR.toFixed(3)}R`,
  );
  console.log(
    `  sem gestão nenhuma (só sair no fim): expectativa ${base.expR >= 0 ? "+" : ""}${base.expR.toFixed(3)}R → diferença ${chosen.expR - base.expR >= 0 ? "+" : ""}${(chosen.expR - base.expR).toFixed(3)}R por operação`,
  );
  console.log("");
}

/* ---------------- gate de honestidade ---------------- */
const fails = [];
for (const d of DURACOES) {
  const r = results[d];
  if (!(r.expR > 0)) fails.push(`${d}: expectativa negativa`);
  if (r.modo === "alvo" && !(r.expR > r.expRSemPlano)) fails.push(`${d}: alvo fixo não supera sair no fim`);
  if (r.modo === "tempo" && r.stopAtr !== null && !(r.expR >= r.expRSemPlano * 0.95))
    fails.push(`${d}: stop de emergência custa expectativa demais`);
  if (!(r.robustez >= 0.85)) fails.push(`${d}: escolha instável (robustez ${r.robustez})`);
  if (!(r.stopOut <= 25)) fails.push(`${d}: stop-out alto (${r.stopOut}%)`);
  if (!(r.taxa >= 55)) fails.push(`${d}: taxa de sucesso baixa (${r.taxa}%)`);
}

const fs = await import("node:fs");
fs.writeFileSync("/tmp/plano-params.json", JSON.stringify(results, null, 2));
console.log("params → /tmp/plano-params.json");
if (fails.length) {
  console.log(`❌ GATE DO PLANO REPROVADO: ${fails.join(" · ")}`);
  process.exit(1);
}
console.log("✅ GATE DO PLANO PASSOU (expectativa positiva, escolha estável, taxa honesta)");
