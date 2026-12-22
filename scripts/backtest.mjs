/* ============================================================
   BACKTEST REAL do motor local — 1000 cenários executados de fato.
   Gera caminhos de preço por regime (tendência, lateral, pullback,
   reversão, armadilha), avalia o motor em um ponto de decisão e mede
   o desfecho REAL para a frente (em unidades de ATR).
   Executar:  npm run test:back
   Importante: sem acesso a dados de mercado reais no sandbox — os
   regimes sintéticos calibram a LEITURA e a DECISÃO, não prometem
   lucro em mercado real.
   ============================================================ */

const lib = await import("/tmp/taxosia-lib.mjs");
const { analyzePrint } = lib.engine;

/* ---------------- RNG determinístico ---------------- */
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = Number(process.env.SCENARIOS || 1000);
const H3 = 3;
const H5 = 5;
const H10 = 10;

/* ---------------- geradores de regime ----------------
   Cada cenário produz P passado + H futuro. O futuro é parte do
   cenário (definido pelo regime com ruído) — o motor só enxerga o
   passado. Desfecho = variação futura / ATR do passado.            */
function genCandles(rand, regime) {
  const P = 60;
  const H = 14;
  const total = P + H;
  const candles = [];
  let price = 100 + rand() * 20;
  let anchor = price;

  // parâmetros por regime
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
      // oscilação realista de range (swings limpos em torno do centro) — o
      // walker puro (ruído alto) quase nunca imprime os padrões das
      // estratégias de borda (RSI extremo, estacar, rejeição); um range de
      // verdade oscila. ATR/ruído mantidos em escala comparável.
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
      futureDrift = -0.42 * dir; // vira com força
      break;
    case "trap":
      drift = 0.38 * dir;
      noise = 0.65;
      futureDrift = -0.5 * dir; // a armadilha reverte logo à frente
      break;
    case "breakout":
      drift = 0.05 * dir;
      meanRevert = 0.12;
      noise = 0.9;
      futureDrift = 0.45 * dir; // rompe e continua
      break;
  }

  for (let i = 0; i < total; i++) {
    const isFuture = i >= P;
    const d = isFuture ? futureDrift : drift;
    const mr = isFuture ? futureRevert : meanRevert;
    const o = price;
    let c = o + d + (rand() - 0.5) * 2 * noise;
    if (mr > 0) c += (anchor - o) * mr;

    // pullback embutido: nos últimos 4 candles do passado, corre contra o drift
    if (!isFuture && regime.startsWith("pullback") && i >= P - 4 && i < P - 1) {
      c = o - Math.sign(drift) * (0.55 + rand() * 0.45);
    }
    // reversão: o topo/fundo acontece nos últimos 2 candles do passado
    if (!isFuture && regime === "reversal_v" && i >= P - 2) {
      c = o - Math.sign(drift) * (0.6 + rand() * 0.5);
    }
    // breakout: compressão até o fim do passado
    if (!isFuture && regime === "breakout" && i >= P - 3) {
      c = o + (rand() - 0.5) * 0.5;
    }

    const body = Math.abs(c - o);
    const wickUp = body * 0.15 + rand() * 0.7;
    const wickDown = body * 0.15 + rand() * 0.7;
    candles.push({
      o,
      c,
      h: Math.max(o, c) + wickUp,
      l: Math.min(o, c) - wickDown,
    });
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

/* ---------------- execução ---------------- */
const REGIMES = [
  ["trend_up", Math.round((180 * N) / 1000)],
  ["trend_down", Math.round((180 * N) / 1000)],
  ["range", Math.round((180 * N) / 1000)],
  ["pullback_up", Math.round((120 * N) / 1000)],
  ["pullback_down", Math.round((120 * N) / 1000)],
  ["reversal_v", Math.round((90 * N) / 1000)],
  ["trap", Math.round((80 * N) / 1000)],
  ["breakout", Math.round((50 * N) / 1000)],
];

const rows = [];
let seed = Number(process.env.SEED || 20261211);
for (const [regime, count] of REGIMES) {
  for (let i = 0; i < count; i++) {
    const rand = mulberry32(seed++);
    const { candles, P } = genCandles(rand, regime);
    const reading = toReading(candles, P);
    const out = analyzePrint({
      assetName: "BT",
      horario: "00:00",
      imageQuality: 90,
      rules: [],
      reading,
    });
    const atr = atrOf(candles.slice(P - 40, P));
    const now = candles[P - 1].c;
    const f3 = (candles[P - 1 + H3].c - now) / atr;
    const f5 = (candles[P - 1 + H5].c - now) / atr;
    const f10 = (candles[P - 1 + H10].c - now) / atr;
    rows.push({
      regime,
      sinal: out.report.sinal,
      nota: out.report.nota,
      pa: (out.report.priceAction && out.report.priceAction.detail || ""),
      conf: out.report.confianca,
      f3,
      f5,
      f10,
      motivo: (out.report.motivosSemEntrada || [])[0] || "",
      estrutura: (out.report.estrutura && out.report.estrutura.detail) || "",
    });
  }
}

/* ---------------- métricas ---------------- */
const q = (x) => (x * 100).toFixed(0) + "%";
const signals = rows.filter((r) => r.sinal !== "SEM ENTRADA");
const sem = rows.filter((r) => r.sinal === "SEM ENTRADA");

const dirOk = (r) => (r.sinal === "COMPRA" ? r.f5 > 0.15 : r.f5 < -0.15);
const dirOk10 = (r) => (r.sinal === "COMPRA" ? r.f10 > 0.15 : r.f10 < -0.15);
const dirOk3 = (r) => (r.sinal === "COMPRA" ? r.f3 > 0.15 : r.f3 < -0.15);
const wins = signals.filter(dirOk).length;
const wins10 = signals.filter(dirOk10).length;
const wins3 = signals.filter(dirOk3).length;
const edge = signals.reduce((a, r) => a + (r.sinal === "COMPRA" ? r.f5 : -r.f5), 0) / Math.max(1, signals.length);

console.log(`=== BACKTEST — ${N} cenários (motor real, desfecho real à frente) ===`);
console.log(`sinais: ${signals.length}/${N} (${q(signals.length / N)}) · SEM ENTRADA: ${sem.length}`);
if (process.env.DIAG) {
  const byMotivo = {};
  for (const r of sem) {
    const k = r.motivo.slice(0, 60) || "(vazio)";
    byMotivo[k] = (byMotivo[k] || 0) + 1;
  }
  console.log("\n— DIAG motivos SEM ENTRADA —");
  for (const [k, v] of Object.entries(byMotivo).sort((a, b) => b[1] - a[1])) console.log(`  ${v}× ${k}`);
  const cross = {};
  for (const r of sem) {
    const m = r.motivo.slice(0, 28) || "(vazio)";
    cross[r.regime] = cross[r.regime] || {};
    cross[r.regime][m] = (cross[r.regime][m] || 0) + 1;
  }
  console.log("\n— DIAG motivo × regime —");
  for (const [reg, ms] of Object.entries(cross)) {
    const top = Object.entries(ms).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${v}×${k}`).join(" · ");
    console.log(`  ${reg}: ${top}`);
  }
  for (const r of sem.filter((x) => x.regime.startsWith("pullback") && x.motivo.startsWith("Censura")).slice(0, 4)) {
    console.log(`  [${r.regime}] nota=${r.nota} PA: ${r.pa}`);
  }
  const hitHist = {};
  for (const r of rows) {
    const m = /Gatilhos: ([^.]*)/.exec(r.pa);
    if (!m) continue;
    for (const n of m[1].split(", ")) hitHist[n] = (hitHist[n] || 0) + 1;
  }
  console.log("\n— DIAG gatilhos (janelas que dispararam cada um) —");
  for (const [k, v] of Object.entries(hitHist).sort((a, b) => b[1] - a[1])) console.log(`  ${v}× ${k}`);
  console.log("\n— DIAG sinais em RANGE (por que perderam) —");
  for (const r of rows.filter((x) => x.regime === "range" && x.sinal !== "SEM ENTRADA").slice(0, 5)) {
    console.log(`  ${r.sinal} f5=${r.f5.toFixed(2)} | PA: ${r.pa}`);
  }
}
console.log(
  `acerto direcional H5 (margem 0,15 ATR): ${wins}/${signals.length} = ${q(wins / Math.max(1, signals.length))} · H10: ${q(wins10 / Math.max(1, signals.length))}`,
);
console.log(`vantagem média por sinal: ${(edge).toFixed(3)} ATR (H5)`);
console.log(
  `\n— acerto POR DURAÇÃO DA OPERAÇÃO (onde o preço estará ao fim da operação) —`,
);
console.log(
  `30 segundos (H3, margem 0,15 ATR): ${wins3}/${signals.length} = ${q(wins3 / Math.max(1, signals.length))}`,
);
console.log(
  `1 minuto (H5): ${wins}/${signals.length} = ${q(wins / Math.max(1, signals.length))}`,
);
console.log(
  `5 minutos (H10): ${wins10}/${signals.length} = ${q(wins10 / Math.max(1, signals.length))}`,
);

// por regime
console.log("\n— por regime —");
for (const [regime] of REGIMES) {
  const rs = rows.filter((r) => r.regime === regime);
  const sig = rs.filter((r) => r.sinal !== "SEM ENTRADA");
  const w = sig.filter(dirOk).length;
  const comp = rs.filter((r) => r.sinal === "COMPRA").length;
  const vend = rs.filter((r) => r.sinal === "VENDA").length;
  const medio = rs.reduce((a, r) => a + r.nota, 0) / rs.length;
  console.log(
    `${regime.padEnd(13)} n=${String(rs.length).padStart(3)} · COMPRA ${String(comp).padStart(3)} · VENDA ${String(vend).padStart(3)} · SEM ${String(rs.length - comp - vend).padStart(3)} · acerto ${sig.length ? q(w / sig.length) : "—"} · nota média ${medio.toFixed(0)}`,
  );
}

// calibração por nota
console.log("\n— calibração (nota × acerto H5) —");
for (const [lo, hi] of [[55, 65], [65, 75], [75, 85], [85, 101]]) {
  const rs = signals.filter((r) => r.nota >= lo && r.nota < hi);
  if (!rs.length) continue;
  const w = rs.filter(dirOk).length;
  console.log(`nota ${lo}-${hi - 1}: n=${rs.length} · acerto ${q(w / rs.length)} · conf média ${(rs.reduce((a, r) => a + r.conf, 0) / rs.length).toFixed(0)}`);
}

// oportunidades perdidas: SEM ENTRADA com desfecho forte na direção do regime
const missed = sem.filter((r) => {
  const strong = Math.abs(r.f5) > 1.2;
  const withTrend =
    (r.regime.includes("up") && r.f5 > 1.2) || (r.regime.includes("down") && r.f5 < -1.2);
  return strong && withTrend;
});
console.log(`\noportunidades perdidas (SEM ENTRADA com desfecho > 1,2 ATR a favor da tendência): ${missed.length}`);
const missBy = {};
for (const m of missed) missBy[m.regime] = (missBy[m.regime] ?? 0) + 1;
console.log("por regime:", JSON.stringify(missBy));

// sinais errados: entrada contra o desfecho
const wrong = signals.filter((r) => !dirOk(r) && Math.abs(r.f5) > 0.35);
console.log(`sinais errados (entrada contra desfecho > 0,35 ATR): ${wrong.length}/${signals.length}`);
