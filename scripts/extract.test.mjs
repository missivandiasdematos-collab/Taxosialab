/* ============================================================
   Teste REAL do extrator de candles + motor local.
   Pinta gráficos sintéticos pixel a pixel (como prints de
   corretora: temas, velas vazadas, grade, botões, textos) e roda
   o PRÓPRIO código de src/lib/chart.ts + src/lib/engine.ts.
   Executar:  npm run test:extract
   ============================================================ */

const lib = await import("/tmp/taxosia-lib.mjs");
const { extractCandlesFromImageData } = lib.chart;
const { analyzePrint } = lib.engine;

/* ---------------- painter ---------------- */

function makeChart({
  W = 640,
  H = 360,
  theme = "dark", // "dark" | "light"
  candles, // [{ o,h,l,c }] em preço 0..100
  bull,
  bear,
  hollow = "none", // "none" | "both" | "mt5" (alta vazada / baixa sólida)
  grid = true,
  uiNoise = true,
}) {
  const data = new Uint8ClampedArray(W * H * 4);
  const bg = theme === "dark" ? [19, 23, 34] : [255, 255, 255];
  const gridCol = theme === "dark" ? [32, 38, 52] : [232, 234, 238];
  const textCol = theme === "dark" ? [120, 128, 145] : [110, 115, 125];

  const set = (x, y, r, g, b) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  };
  const rect = (x0, y0, x1, y1, [r, g, b]) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, r, g, b);
  };
  const lineH = (y, x0, x1, [r, g, b]) => {
    for (let x = x0; x <= x1; x++) set(x, y, r, g, b);
  };
  const lineV = (x, y0, y1, [r, g, b]) => {
    for (let y = y0; y <= y1; y++) set(x, y, r, g, b);
  };

  // fundo
  rect(0, 0, W - 1, H - 1, bg);

  // grade
  if (grid) {
    for (let y = 40; y < H; y += 44) lineH(y, 0, W - 1, gridCol);
    for (let x = 60; x < W; x += 52) lineV(x, 0, H - 1, gridCol);
  }

  // velas (depois a UI entra por cima — como num print real)
  const padL = 30;
  const padR = uiNoise ? 50 : 20;
  const padT = 20;
  const padB = uiNoise ? 40 : 20;
  const cw = W - padL - padR;
  const ch = H - padT - padB;
  const yOf = (p) => padT + (1 - p / 100) * ch;
  const step = cw / (candles.length + 1);
  const bodyW = Math.max(3, Math.round(step * 0.55));

  const truth = [];
  candles.forEach((c, i) => {
    const x = Math.round(padL + step * (i + 1));
    const yH = Math.round(yOf(c.h));
    const yL = Math.round(yOf(c.l));
    const yO = Math.round(yOf(c.o));
    const yC = Math.round(yOf(c.c));
    const top = Math.min(yO, yC);
    const bot = Math.max(yO, yC);
    const isBull = c.c >= c.o;
    const col = isBull ? bull : bear;
    lineV(x, yH, yL, col);
    const hollowThis = hollow === "both" || (hollow === "mt5" && isBull);
    if (hollowThis) {
      const x0 = x - Math.round(bodyW / 2);
      const x1 = x + Math.round(bodyW / 2);
      rect(x0, top, x1, bot, bg);
      lineH(top, x0, x1, col);
      lineH(bot, x0, x1, col);
      lineV(x0, top, bot, col);
      lineV(x1, top, bot, col);
    } else {
      rect(x - Math.round(bodyW / 2), top, x + Math.round(bodyW / 2), bot, col);
    }
    truth.push({ x, bullish: isBull, c: c.c, o: c.o });
  });

  // ruído de interface (eixos, textos, botões) por cima do gráfico
  if (uiNoise) {
    rect(W - 34, 0, W - 1, H - 1, theme === "dark" ? [24, 28, 40] : [246, 247, 249]);
    for (let y = 30; y < H - 20; y += 44) rect(W - 30, y, W - 12, y + 3, textCol);
    rect(0, H - 26, W - 1, H - 1, theme === "dark" ? [24, 28, 40] : [246, 247, 249]);
    for (let x = 40; x < W - 40; x += 52) rect(x, H - 20, x + 14, H - 17, textCol);
    for (let x = 16; x < 120; x += 7) rect(x, 12, x + 4, 18, textCol);
    // botões de compra/venda (blocos coloridos grandes sobre o gráfico)
    rect(W - 210, H - 90, W - 120, H - 40, [34, 197, 94]);
    rect(W - 110, H - 90, W - 40, H - 40, [239, 68, 68]);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 60; k++) {
      const x = Math.floor(rnd() * (W - 40));
      const y = Math.floor(rnd() * (H - 60));
      rect(x, y, x + 2 + Math.floor(rnd() * 3), y + 1, textCol);
    }
  }

  return { width: W, height: H, data, truth };
}

/* ---------------- geradores de sequência ---------------- */

function seq(n, kind, seed = 1) {
  let s = seed;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const out = [];
  let base = kind === "up" ? 35 : kind === "down" ? 65 : 50;
  for (let i = 0; i < n; i++) {
    const drift = kind === "up" ? 1.6 : kind === "down" ? -1.6 : 0;
    const noise = (rnd() - 0.5) * (kind === "lat" ? 10 : 6);
    const c = Math.max(8, Math.min(92, base + drift + noise));
    const body = 2 + rnd() * (kind === "lat" ? 5 : 8);
    const o = Math.max(6, Math.min(94, c + (rnd() > 0.5 ? body : -body)));
    const h = Math.max(o, c) + 1 + rnd() * 5;
    const l = Math.min(o, c) - 1 - rnd() * 5;
    out.push({ o, h, l, c });
    base = c;
  }
  return out;
}

/* ---------------- métricas ---------------- */

function spearman(a, b) {
  const rank = (arr) => {
    const idx = arr.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
    const r = new Array(arr.length);
    idx.forEach(([, i], k) => (r[i] = k));
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  let d2 = 0;
  for (let i = 0; i < n; i++) d2 += (ra[i] - rb[i]) ** 2;
  return 1 - (6 * d2) / (n * (n * n - 1));
}

function pairByX(det, truth) {
  const pairs = [];
  for (const t of truth) {
    let bestD = Infinity;
    let bestC = null;
    for (const d of det) {
      const dd = Math.abs(d.x - t.x);
      if (dd < bestD) {
        bestD = dd;
        bestC = d;
      }
    }
    if (bestC && bestD <= 9) pairs.push([bestC, t]);
  }
  return pairs;
}

function evaluate(name, chart, { minRatio = 0.78, maxExtra = 8, dirMin = 0.85, rhoMin = 0.8 }) {
  const reading = extractCandlesFromImageData(chart);
  const det = reading.candles;
  const truth = chart.truth;
  const problems = [];

  if (!reading.ok) problems.push(`extração falhou: ${reading.reason}`);
  const ratio = det.length / truth.length;
  if (det.length < truth.length * minRatio) problems.push(`poucas velas: ${det.length}/${truth.length}`);
  if (det.length > truth.length + maxExtra) problems.push(`velas demais (ruído): ${det.length}/${truth.length}`);

  const pairs = pairByX(det, truth);
  const hit = pairs.filter(([d, t]) => d.bullish === t.bullish).length;
  const dirAcc = pairs.length ? hit / pairs.length : 0;
  if (dirAcc < dirMin) problems.push(`direção errada: ${(dirAcc * 100).toFixed(0)}% (${pairs.length} pares)`);

  // correlação de rank dos closes nos pares (invariante à normalização)
  let rho = NaN;
  if (pairs.length >= 6) {
    rho = spearman(pairs.map(([d]) => d.c), pairs.map(([, t]) => t.c));
    if (rho < rhoMin) problems.push(`sequência de preços ruim: rho=${rho.toFixed(2)}`);
  }

  const pass = problems.length === 0;
  console.log(
    `${pass ? "✅" : "❌"} ${name}: velas ${det.length}/${truth.length} · direção ${(dirAcc * 100).toFixed(0)}% · rho ${rho.toFixed(2)} · q ${reading.quality}` +
      (pass ? "" : `\n     → ${problems.join(" | ")}`),
  );
  return { pass, reading, det, ratio };
}

function engineCheck(name, reading, expectSinal, expectWords) {
  const out = analyzePrint({
    assetName: "TESTE",
    horario: "12:00",
    imageQuality: 90,
    rules: [],
    reading,
  });
  const r = out.report;
  const txt = `${r.vereditoFinal} ${r.estrutura.detail}`;
  const ok = r.sinal === expectSinal && expectWords.some((w) => txt.includes(w));
  console.log(
    `${ok ? "✅" : "❌"} motor/${name}: sinal=${r.sinal} (esperado ${expectSinal}) nota=${r.nota} conf=${r.confianca}` +
      (ok ? "" : `\n     → veredito: ${r.vereditoFinal}\n     → motivos: ${JSON.stringify(r.motivosSemEntrada)}`),
  );
  return ok;
}

/* ---------------- cenários ---------------- */

console.log("— extração —");
let passCount = 0;
let total = 0;

const scenarios = [
  ["escuro verde/vermelho (IQ-like), 30 velas", { candles: seq(30, "up", 11), bull: [38, 166, 154], bear: [239, 83, 80] }, {}],
  ["claro vermelho/verde, 28 velas", { theme: "light", candles: seq(28, "down", 23), bull: [0, 150, 60], bear: [200, 30, 40] }, {}],
  ["azul/laranja (TradingView), 26 velas", { candles: seq(26, "up", 31), bull: [59, 130, 246], bear: [249, 115, 22] }, {}],
  ["vazadas MT5 (alta vazada/baixa sólida), 24 velas", { theme: "light", hollow: "mt5", candles: seq(24, "down", 41), bull: [20, 20, 20], bear: [20, 20, 20] }, {}],
  ["vazadas coloridas tema escuro, 24 velas", { hollow: "both", candles: seq(24, "up", 47), bull: [0, 230, 120], bear: [255, 60, 80] }, {}],
  ["denso: 45 velas finas + botões de UI", { candles: seq(45, "lat", 53), bull: [34, 197, 94], bear: [239, 68, 68] }, {}],
  ["zoom alto: 14 velas grossas", { candles: seq(14, "up", 61), bull: [46, 204, 113], bear: [231, 76, 60] }, { minRatio: 0.7, rhoMin: 0.6 }],
  ["sem grade e sem ruído de UI (controle)", { grid: false, uiNoise: false, candles: seq(32, "down", 71), bull: [0, 200, 150], bear: [255, 90, 90] }, {}],
];

const readings = {};
for (const [name, cfg, opts] of scenarios) {
  const chart = makeChart(cfg);
  const r = evaluate(name, chart, opts);
  readings[name] = r;
  total++;
  if (r.pass) passCount++;
}

console.log("— motor (ponta a ponta: print → velas → decisão) —");
const upChart = makeChart({ candles: seq(32, "up", 11), bull: [38, 166, 154], bear: [239, 83, 80] });
const downChart = makeChart({ candles: seq(32, "down", 23), bull: [38, 166, 154], bear: [239, 83, 80] });
const latChart = makeChart({ candles: seq(32, "lat", 53), bull: [38, 166, 154], bear: [239, 83, 80] });
const upR = extractCandlesFromImageData(upChart);
const downR = extractCandlesFromImageData(downChart);
const latR = extractCandlesFromImageData(latChart);

const checks = [
  engineCheck("tendência de alta → COMPRA", upR, "COMPRA", ["alta"]),
  engineCheck("tendência de baixa → VENDA", downR, "VENDA", ["baixa"]),
  engineCheck("lateral sem gatilho → SEM ENTRADA", latR, "SEM ENTRADA", ["SEM ENTRADA", "lateral", "range", "gatilho"]),
];
passCount += checks.filter(Boolean).length;
total += checks.length;

console.log(`\n${passCount}/${total} verificações passaram.`);
if (passCount < total) {
  console.log("HÁ FALHAS — ver acima (resultados reais, sem invenção).");
  process.exit(1);
}
console.log("TODOS OS TESTES PASSARAM.");
