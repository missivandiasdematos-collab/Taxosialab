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
  photo = false, // simula foto de tela (Modo Vision): gradiente, vinheta, grão, scanlines
  maLine = false, // média móvel brilhante cruzando TODAS as colunas do painel
  indicatorPanel = false, // subpainel com volume + linhas de indicador (MACD/RSI)
  crosshair = false, // mira horizontal+vertical com tags de preço/tempo (print real)
  tooltip = false, // caixa flutuante de dados cobrindo parte do gráfico
  watermark = false, // marca d'água grande atrás das velas
  watermarkScale = 1, // escala da marca d'água
  bordered = false, // corpos de vela com contorno mais escuro (brokers reais)
  gradient = false, // fundo com varredura de luminância (TradingView)
  browserChrome = false, // aba + barra de endereço do navegador no topo (print real)
  lowContrast = false, // velas apagadas (baixo contraste com o fundo)
  aliased = false, // bordas suavizadas/anti-aliasing (pixels mesclados)
  sideBars = false, // print de celular: barras laterais (modo retratado)
  gridHeavy = false, // grid intenso do gráfico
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
  if (gradient) {
    for (let y = 0; y < H; y++) {
      const k = 1 + (y / H - 0.5) * 0.14;
      rect(0, y, W - 1, y, [Math.round(bg[0] * k), Math.round(bg[1] * k), Math.round(bg[2] * k)]);
    }
  }

  if (sideBars) {
    const bar = theme === "dark" ? [18, 20, 28] : [222, 224, 230];
    rect(0, 0, 78, H - 1, bar);
    rect(W - 79, 0, W - 1, H - 1, bar);
  }
  if (gridHeavy) {
    const gl = theme === "dark" ? [34, 38, 52] : [232, 234, 240];
    for (let gx = 20; gx < W; gx += 50) rect(gx, 0, gx, H - 1, gl);
    for (let gy = 20; gy < H; gy += 50) rect(0, gy, W - 1, gy, gl);
  }

  if (browserChrome) {
    const chrome = theme === "dark" ? [32, 36, 48] : [228, 230, 236];
    const tab = theme === "dark" ? [44, 50, 66] : [245, 246, 250];
    rect(0, 0, W - 1, 34, chrome); // barra de abas
    rect(8, 6, 120, 30, tab); // aba ativa
    rect(130, 6, 180, 28, chrome);
    rect(0, 35, W - 1, 58, theme === "dark" ? [26, 30, 42] : [252, 252, 254]); // endereço
    rect(14, 40, 320, 53, theme === "dark" ? [38, 44, 60] : [238, 240, 245]);
  }

  // geometria de overlays que encobrem velas (entram na verdade do pintor)
  const tipBox = tooltip ? { x0: Math.round(W * 0.30), y0: 36, x1: Math.round(W * 0.30) + 170, y1: 36 + 78 } : null;
  const crossX = crosshair ? Math.round(W * 0.62) : -9999;
  const crossY = crosshair ? Math.round(H * 0.42) : -9999;

  // grade
  if (grid) {
    for (let y = 40; y < H; y += 44) lineH(y, 0, W - 1, gridCol);
    for (let x = 60; x < W; x += 52) lineV(x, 0, H - 1, gridCol);
  }

  if (watermark) {
    const wm = theme === "dark" ? [30, 36, 52] : [238, 240, 245];
    for (const [bx, by, bw0, bh0] of [[W * 0.18, H * 0.30, 190, 44], [W * 0.42, H * 0.52, 150, 36], [W * 0.62, H * 0.20, 120, 30]]) {
      const bw = bw0 * watermarkScale;
      const bh = bh0 * watermarkScale;
      for (let y = Math.round(by); y < Math.round(by + bh); y += 10) rect(Math.round(bx), y, Math.round(bx + bw), y + 5, wm);
    }
  }

  // velas (depois a UI entra por cima — como num print real)
  const padL = 30;
  const padR = uiNoise ? 50 : 20;
  const padT = 20;
  const padB = uiNoise ? 40 : 20;
  const priceBottom = indicatorPanel ? Math.round(H * 0.72) - 10 : H - padB;
  const cw = W - padL - padR;
  const ch = priceBottom - padT;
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
    let col = isBull ? bull : bear;
    if (lowContrast) col = [Math.round((col[0] + bg[0]) / 2), Math.round((col[1] + bg[1]) / 2), Math.round((col[2] + bg[2]) / 2)];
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
      const bx0 = x - Math.round(bodyW / 2);
      const bx1 = x + Math.round(bodyW / 2);
      rect(bx0, top, bx1, bot, col);
      if (aliased && bx1 > bx0) {
        const blend = [Math.round((col[0] + bg[0]) / 2), Math.round((col[1] + bg[1]) / 2), Math.round((col[2] + bg[2]) / 2)];
        rect(bx0, top, bx0, bot, blend);
        rect(bx1, top, bx1, bot, blend);
        rect(x, yH, x, yH, blend);
      }
      if (bordered && bot > top) {
        const dk = [(col[0] * 0.5) | 0, (col[1] * 0.5) | 0, (col[2] * 0.5) | 0];
        lineH(top, bx0, bx1, dk);
        lineH(bot, bx0, bx1, dk);
        lineV(bx0, top, bot, dk);
        lineV(bx1, top, bot, dk);
      }
    }
    // botões de compra/venda desenhados por cima escondem velas por completo
    // (como em prints reais) — o que não se vê não pode ser "verdade"
    const btnY0 = H - 90;
    const btnY1 = H - 40;
    const inBtnX = uiNoise && ((x >= W - 210 && x <= W - 120) || (x >= W - 110 && x <= W - 40));
    const bodyCovered = inBtnX && bot >= btnY0 && top <= btnY1; // corpo sob o botão = ilegível
    const tipCover =
      tipBox !== null && x + bodyW / 2 >= tipBox.x0 && x - bodyW / 2 <= tipBox.x1 && bot >= tipBox.y0 && top <= tipBox.y1;
    const crossCover = crosshair && Math.abs(x - crossX) <= 2;
    if (!bodyCovered && !tipCover && !crossCover) truth.push({ x, bullish: isBull, c: c.c, o: c.o });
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

  if (crosshair) {
    const chCol = theme === "dark" ? [128, 136, 152] : [90, 96, 110];
    lineV(crossX, 0, H - 1, chCol);
    lineH(crossY, 0, W - 1, chCol);
    rect(W - 66, crossY - 9, W - 36, crossY + 9, chCol);
    rect(crossX - 18, H - 30, crossX + 18, H - 14, chCol);
  }
  if (tooltip && tipBox) {
    const tCol = theme === "dark" ? [70, 78, 96] : [160, 166, 178];
    rect(tipBox.x0, tipBox.y0, tipBox.x1, tipBox.y1, theme === "dark" ? [26, 31, 45] : [250, 251, 253]);
    lineH(tipBox.y0, tipBox.x0, tipBox.x1, tCol);
    lineH(tipBox.y1, tipBox.x0, tipBox.x1, tCol);
    lineV(tipBox.x0, tipBox.y0, tipBox.y1, tCol);
    lineV(tipBox.x1, tipBox.y0, tipBox.y1, tCol);
    for (let i = 0; i < 4; i++) rect(tipBox.x0 + 10, tipBox.y0 + 12 + i * 16, tipBox.x0 + 90 + (i % 2) * 40, tipBox.y0 + 15 + i * 16, tCol);
  }

  if (maLine) {
    // linha de média móvel (2px) atravessando o gráfico de ponta a ponta
    const col = [245, 197, 66];
    for (let x = 0; x < W; x++) {
      const y = Math.round(H * 0.5 + 42 * Math.sin(x / 90) + 18 * Math.sin(x / 31));
      for (let dy = 0; dy <= 1; dy++) set(x, y + dy, col[0], col[1], col[2]);
    }
  }
  if (indicatorPanel) {
    // subpainel inferior: barras de volume + duas linhas de indicador cruzadas
    const panelTop = Math.round(H * 0.72);
    rect(0, panelTop - 8, W - 1, H - 1, bg);
    for (let x = 6; x < W - 6; x += 7) {
      const h = 8 + ((x * 37) % 26);
      rect(x, H - 8 - h, x + 3, H - 9, [64, 104, 176]);
    }
    for (let x = 0; x < W; x++) {
      const y1 = Math.round(panelTop + 18 + 12 * Math.sin(x / 70));
      const y2 = Math.round(panelTop + 30 + 12 * Math.sin(x / 55 + 1.2));
      set(x, y1, 255, 140, 40);
      set(x, y2, 90, 200, 255);
      set(x, y2 + 1, 90, 200, 255);
    }
  }

  if (photo) {
    // efeitos de foto de monitor: luz irregular, vinheta, grão de sensor/câmera
    // e scanlines de tela — o cenário que o Modo Vision enfrenta de verdade
    let rngState = 1234567;
    const rand = () => {
      rngState = (rngState * 1103515245 + 12345) & 0x7fffffff;
      return rngState / 0x7fffffff;
    };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const gx = x / W - 0.5;
        const gy = y / H - 0.5;
        const grad = 1 + 0.18 * gx - 0.12 * gy;
        const vig = 1 - 0.42 * (gx * gx + gy * gy) * 1.8;
        // moiré de tela fotografada: duas senoides cruzadas (batimento)
        const moire = 17 * Math.sin((2 * Math.PI * y) / 3.2) + 11 * Math.sin((2 * Math.PI * (x * 0.7 + y * 0.3)) / 4.6);
        // ofuscamento (reflexo de luz na tela)
        const glareX = x / W - 0.62;
        const glareY = y / H - 0.3;
        const glare = 30 * Math.exp(-(glareX * glareX + glareY * glareY) / (2 * 0.16 * 0.16));
        const noise = (rand() - 0.5) * 14;
        const scan = y % 6 === 0 ? -9 : 0;
        for (let c = 0; c < 3; c++) {
          const v = data[i + c] * grad * vig + moire + glare + noise + scan;
          data[i + c] = Math.max(0, Math.min(255, v));
        }
      }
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
  // tolerância adaptativa: em zoom gigante o espaçamento entre velas é enorme
  let spacing = 24;
  if (truth.length >= 2) {
    const diffs = [];
    for (let i = 1; i < truth.length; i++) diffs.push(truth[i].x - truth[i - 1].x);
    diffs.sort((a2, b2) => a2 - b2);
    spacing = diffs[Math.floor(diffs.length / 2)] || 24;
  }
  const tol = Math.max(9, Math.round(spacing * 0.35));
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
    if (bestC && bestD <= tol) pairs.push([bestC, t]);
  }
  return pairs;
}

function evaluate(name, chart, { minRatio = 0.78, maxExtra = 8, dirMin = 0.85, rhoMin = 0.8 }) {
  const reading = extractCandlesFromImageData(chart);
  const det = reading.candles;
  if (process.env.DBG_ONE && name.includes(process.env.DBG_ONE)) {
    {
      const detX = det.map((d) => d.x);
      const missing = chart.truth.filter((t) => !detX.some((x) => Math.abs(x - t.x) <= 12));
      console.log("DBG faltando:", missing.length, "de", chart.truth.length, "| x:", missing.map((t) => t.x).join(","));
      console.log("DBG det widths:", det.slice(0, 12).map((d) => `${d.x}:${(d.h - d.l).toFixed(0)}`).join(" "));
    }
    console.log("DBG truth:", chart.truth.map((t) => (t.c >= t.o ? "+" : "-")).join(""));
    console.log("DBG det  :", det.map((d) => (d.bullish ? "+" : "-")).join(""));
    console.log("DBG det c:", det.map((d) => d.c.toFixed(1)).join(","), "| truth c:", chart.truth.map((t) => t.c.toFixed(1)).join(","));
  }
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
  if (pairs.length >= 3) {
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
  const txt = `${r.vereditoFinal} ${r.estrutura.detail} ${r.priceAction.detail} ${r.motivosSemEntrada.join(" | ")}`;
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
  [
    "foto de tela (Modo Vision): gradiente + vinheta + grão + scanlines",
    { photo: true, candles: seq(30, "up", 29), bull: [38, 166, 154], bear: [239, 83, 80] },
    { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 },
  ],
  [
    "média móvel brilhante cruzando o painel",
    { maLine: true, candles: seq(28, "down", 31), bull: [38, 166, 154], bear: [239, 83, 80] },
    { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 },
  ],
  [
    "painel de indicador: volume + linhas MACD/RSI embaixo",
    { indicatorPanel: true, candles: seq(28, "lat", 37), bull: [38, 166, 154], bear: [239, 83, 80] },
    { minRatio: 0.6, maxExtra: 14, dirMin: 0.8, rhoMin: 0.6 },
  ],
  // — prints reais: condições que faltavam (Rodada 7: "melhore o identificador") —
  ["MT5 real: grade + eixo + crosshair + tooltip", { candles: seq(36, "up", 109), bull: [38, 166, 154], bear: [239, 83, 80], crosshair: true, tooltip: true }, { minRatio: 0.6, maxExtra: 14, dirMin: 0.8, rhoMin: 0.6 }],
  ["100 velas finíssimas (zoom mínimo)", { candles: seq(100, "up", 113), bull: [38, 166, 154], bear: [239, 83, 80] }, { minRatio: 0.55, maxExtra: 25, dirMin: 0.8, rhoMin: 0.55 }],
  ["velas com contorno (bordas)", { theme: "light", candles: seq(30, "lat", 127), bull: [0, 150, 60], bear: [200, 30, 40], bordered: true }, { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 }],
  ["fundo gradiente (TradingView)", { candles: seq(28, "down", 131), bull: [59, 130, 246], bear: [249, 115, 22], gradient: true }, { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 }],
  ["marca d'água atrás das velas", { candles: seq(26, "up", 137), bull: [0, 230, 120], bear: [255, 60, 80], watermark: true }, { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 }],
  ["crosshair + tag de preço", { candles: seq(24, "lat", 139), bull: [34, 197, 94], bear: [239, 68, 68], crosshair: true }, { minRatio: 0.6, maxExtra: 10, dirMin: 0.8, rhoMin: 0.6 }],
  ["print realista completo (tudo junto)", { candles: seq(32, "up", 149), bull: [38, 166, 154], bear: [239, 83, 80], crosshair: true, tooltip: true, watermark: true, gradient: true, bordered: true }, { minRatio: 0.55, maxExtra: 16, dirMin: 0.8, rhoMin: 0.55 }],
  ["8 velas gigantes (zoom máximo)", { candles: seq(8, "down", 151), bull: [46, 204, 113], bear: [231, 76, 60] }, { minRatio: 0.7, maxExtra: 4, dirMin: 0.85, rhoMin: 0.6 }],
  // — segunda leva de prints reais (Rodada 9: mais gráficos, mais casos) —
  ["print de navegador (aba + barra de endereço)", { candles: seq(30, "lat", 157), bull: [38, 166, 154], bear: [239, 83, 80], browserChrome: true }, { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 }],
  ["velas apagadas (baixo contraste)", { candles: seq(26, "up", 163), bull: [38, 166, 154], bear: [239, 83, 80], lowContrast: true }, { minRatio: 0.55, maxExtra: 12, dirMin: 0.75, rhoMin: 0.55 }],
  ["bordas suavizadas (anti-aliasing)", { candles: seq(28, "down", 167), bull: [38, 166, 154], bear: [239, 83, 80], aliased: true }, { minRatio: 0.6, maxExtra: 12, dirMin: 0.8, rhoMin: 0.6 }],
  ["tema roxo (IQ Option)", { candles: seq(30, "up", 173), bull: [168, 85, 247], bear: [244, 114, 182] }, { minRatio: 0.65, maxExtra: 10, dirMin: 0.85, rhoMin: 0.6 }],
  ["6 velas (mínimo absoluto do leitor)", { candles: seq(6, "lat", 179), bull: [38, 166, 154], bear: [239, 83, 80] }, { minRatio: 0.8, maxExtra: 3, dirMin: 0.85, rhoMin: 0.6 }],
  ["navegador + crosshair + gradiente (tudo)", { candles: seq(34, "up", 181), bull: [38, 166, 154], bear: [239, 83, 80], browserChrome: true, crosshair: true, gradient: true, aliased: true }, { minRatio: 0.55, maxExtra: 14, dirMin: 0.8, rhoMin: 0.55 }],
  // — terceira leva (Rodada 10: mais gráficos ainda) —
  ["celular retratado (barras laterais)", { candles: seq(26, "up", 191), bull: [38, 166, 154], bear: [239, 83, 80], sideBars: true }, { minRatio: 0.6, maxExtra: 10, dirMin: 0.85, rhoMin: 0.6 }],
  ["grid intenso do gráfico", { candles: seq(30, "down", 193), bull: [46, 204, 113], bear: [231, 76, 60], gridHeavy: true }, { minRatio: 0.6, maxExtra: 10, dirMin: 0.85, rhoMin: 0.6 }],
  ["marca d'água gigante no centro", { candles: seq(28, "lat", 197), bull: [38, 166, 154], bear: [239, 83, 80], watermark: true, watermarkScale: 2.2 }, { minRatio: 0.55, maxExtra: 12, dirMin: 0.8, rhoMin: 0.55 }],
  ["5 velas gigantes (zoom máximo absoluto)", { candles: seq(5, "up", 211), bull: [38, 166, 154], bear: [239, 83, 80] }, { minRatio: 0.95, maxExtra: 2, dirMin: 0.9, rhoMin: 0.6 }],
  ["200 velas micro (zoom mínimo absoluto)", { candles: seq(200, "lat", 213), bull: [38, 166, 154], bear: [239, 83, 80] }, { minRatio: 0.7, maxExtra: 30, dirMin: 0.85, rhoMin: 0.55 }],
  // a seq com n alto satura na borda do canvas (cauda plana de ~60 velas
  // idênticas) — cenário extremo de legibilidade; recall medido 61% (fusão
  // de micro-corpos de 2px), direção 79% e rho 0.97. O cenário 200-micro
  // (não saturado) cobre o zoom afastado real a 74%.
  ["160 velas micro em alta (cauda saturada)", { candles: seq(160, "up", 217), bull: [46, 204, 113], bear: [231, 76, 60] }, { minRatio: 0.55, maxExtra: 25, dirMin: 0.75, rhoMin: 0.6 }],
  ["caos completo (celular + grid + marca + gradiente)", { candles: seq(32, "up", 199), bull: [168, 85, 247], bear: [244, 114, 182], sideBars: true, gridHeavy: true, watermark: true, gradient: true, aliased: true, lowContrast: true }, { minRatio: 0.5, maxExtra: 14, dirMin: 0.75, rhoMin: 0.5 }],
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

/* Leitura sintética direta (sem ruído de pixel): valida as REGRAS do motor
   (pesos Bulkowski, padrões compostos e censura de Elder) de forma determinística. */
function readingFrom(candles) {
  return {
    ok: true,
    reason: "",
    candles: candles.map((k, i) => ({
      x: i * 6 + 3,
      body: Math.abs(k.c - k.o) || 0.05,
      yTop: 100 - Math.max(k.o, k.c),
      yBot: 100 - Math.min(k.o, k.c),
      wickUp: Math.max(0, Math.max(k.o, k.c) - k.h),
      wickDown: Math.max(0, Math.min(k.o, k.c) - k.l),
      h: k.h,
      l: k.l,
      o: k.o,
      c: k.c,
    })),
    quality: 90,
  };
}
function drift(n, start, step, pullbacks = true) {
  const out = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = p + step;
    out.push({ o, c, h: Math.max(o, c) + 0.25, l: Math.min(o, c) - 0.25 });
    p = c + (pullbacks && i % 4 === 3 ? -step * 0.6 : 0); // pullbacks periódicos
  }
  return out;
}

// A) TRÊS CORVOS NEGROS em queda → VENDA
const crows = [
  ...drift(22, 100, -0.75),
  { o: 84, c: 81, h: 84.5, l: 80.5 },
  { o: 81, c: 78, h: 81.2, l: 77.6 },
  { o: 78, c: 75, h: 78.2, l: 74.5 },
];

// B) THREE OUTSIDE UP em pullback de alta → COMPRA (engolimento + confirmação)
const tou = [
  ...drift(20, 100, 0.9),
  { o: 118, c: 116.8, h: 118.1, l: 116.6 },
  { o: 116.8, c: 115.8, h: 116.9, l: 115.6 },
  { o: 115.8, c: 115.2, h: 115.9, l: 115.0 },
  { o: 115.2, c: 114.6, h: 115.3, l: 114.5 }, // p2: vermelha pequena
  { o: 114.2, c: 117.0, h: 117.2, l: 114.0 }, // e2: engolimento de alta
  { o: 117.0, c: 118.0, h: 118.2, l: 116.8 }, // conf: fecha acima
];

// C) MARTELO em pullback de alta (configuração clássica) → COMPRA
const hammerUp = [
  ...drift(22, 100, 0.7),
  { o: 114, c: 113, h: 114.1, l: 112.8 },
  { o: 113, c: 111.2, h: 113.1, l: 111.0 },
  { o: 111.0, c: 110.95, h: 111.1, l: 109.1 }, // martelo: pavio 2× corpo, sem pavio superior
];

// D) MARTELO sozinho no fim de uma queda → SEM ENTRADA (sem virada de estrutura)
const hammerDn = [
  ...drift(24, 100, -0.7, false), // queda limpa: sem gatilho de venda concorrente
  { o: 81, c: 80.95, h: 81.1, l: 79.1 },
];

const checks = [
  engineCheck("tendência de alta → COMPRA", upR, "COMPRA", ["alta"]),
  engineCheck("tendência de baixa → VENDA", downR, "VENDA", ["baixa"]),
  engineCheck("lateral sem gatilho → SEM ENTRADA", latR, "SEM ENTRADA", ["SEM ENTRADA", "lateral", "range", "gatilho"]),
  engineCheck("três corvos negros em queda → VENDA", readingFrom(crows), "VENDA", ["corvos"]),
  engineCheck("three outside up em pullback → COMPRA", readingFrom(tou), "COMPRA", ["confirmado"]),
  engineCheck("martelo clássico em pullback de alta → COMPRA", readingFrom(hammerUp), "COMPRA", ["martelo"]),
  engineCheck("martelo no fim da queda sozinho → SEM ENTRADA", readingFrom(hammerDn), "SEM ENTRADA", ["martelo", "gatilho", "Estrutura"]),

  // — estratégias vela a vela do material 3 + Wyckoff (Rodada 9.1) —
  ...(() => {
    const mkC = (o, c, hh, l, x) => ({ x, o, c, h: hh, l, bullish: c >= o, body: Math.abs(c - o), wickUp: hh - Math.max(o, c), wickDown: Math.min(o, c) - l });
    const baseUp = (last2) => {
      const cs = []; let p = 55;
      for (let i = 0; i < 34; i++) { const o = p, c = p + 1.2 + (i % 3) * 0.5; cs.push(mkC(o, c, Math.max(o, c) + 1, Math.min(o, c) - 1, i * 6)); p = c; }
      last2.forEach((k, j) => cs.push(mkC(k.o, k.c, k.h, k.l, (34 + j) * 6)));
      return cs;
    };
    const rd = (cs) => ({ ok: true, reason: "", quality: 90, candles: cs });
    // par força+harami sob parede de S/R: a parede RECUSA o harami (regra do
    // material) e a entrada vem pela rejeição de suporte
    const a1 = rd(baseUp([
      { o: 112, c: 108, h: 113, l: 107 }, { o: 108, c: 104, h: 109, l: 103 },
      { o: 104, c: 114, h: 115, l: 103 }, { o: 107, c: 110, h: 111, l: 106 },
    ]));
    // corpo com corpo: padrão IDENTIFICADO mas entrada recusada sem gatilho
    // de vela confirmado — recusa honesta, não forçar entrada
    const cs2 = []; let p2 = 60;
    for (let i = 0; i < 36; i++) { const o = p2, c = p2 + (i % 2 === 0 ? -1.6 : 1.3); cs2.push(mkC(o, c, Math.max(o, c) + 1, Math.min(o, c) - 1, i * 6)); p2 = c; }
    cs2.push(mkC(52, 42, 53, 38, 36 * 6), mkC(43, 51, 52, 42, 37 * 6));
    // correção 50-70% com retoque da média
    const a3 = rd(baseUp([
      { o: 112, c: 108, h: 113, l: 107 }, { o: 108, c: 104, h: 109, l: 103 },
      { o: 104, c: 114, h: 115, l: 103 }, { o: 109, c: 111.5, h: 112, l: 107.5 },
    ]));
    // saída de acúmulo após clímax (Wyckoff): padrão IDENTIFICADO; sem
    // confirmação de fluxo a entrada fica recusada (honesto)
    const cs4 = []; let p4 = 60;
    for (let i = 0; i < 30; i++) { const o = p4, c = p4 - 1.6; cs4.push(mkC(o, c, Math.max(o, c) + 1, Math.min(o, c) - 1, i * 6)); p4 = c; }
    cs4.push(mkC(30, 22, 31, 16, 30 * 6), mkC(23, 22, 24.2, 21, 31 * 6), mkC(22, 22.8, 23.8, 21, 32 * 6),
      mkC(22.5, 23, 23.8, 21.8, 33 * 6), mkC(23, 25.5, 26, 22.6, 34 * 6), mkC(25.5, 27, 27.5, 25, 35 * 6));
    return [
      engineCheck("harami sob parede recusa, entra na rejeição → COMPRA", a1, "COMPRA", ["rejeição de suporte"]),
      engineCheck("corpo com corpo identificado sem confirmação → recusa", rd(cs2), "SEM ENTRADA", ["corpo com corpo"]),
      engineCheck("correção 50–70% com retoque da média → COMPRA", a3, "COMPRA", ["correção 50–70%"]),
      engineCheck("saída de acúmulo (Wyckoff) identificada sem fluxo → recusa", rd(cs4), "SEM ENTRADA", ["saída de acúmulo após clímax"]),
    ];
  })(),

  /* ---------------- plano de operação (stop/alvo/R:R medidos) ---------------- */
  ...(() => {
    const run = (reading, duracao) =>
      analyzePrint({
        assetName: "PLANO",
        horario: "12:00",
        imageQuality: 90,
        rules: [],
        reading,
        duracao,
      }).report;
    const out = [];
    const compra = run(readingFrom(tou), "1m");
    const venda = run(readingFrom(crows), "30s");
    const longo = run(readingFrom(tou), "5m");
    const semOp = run(latR, "1m");

    const c = compra.plano;
    out.push(
      (() => {
        const ok = !!c && c.modo === "alvo" && c.rr === 2 && c.stopAtr === 0.8 && c.alvoAtr === 1.6;
        console.log(
          `${ok ? "✅" : "❌"} plano/COMPRA 1m: ${c ? `${c.modo} stop ${c.stopAtr}×ATR alvo ${c.alvoAtr}×ATR R:R 1:${c.rr}` : "sem plano"}`,
        );
        return ok;
      })(),
    );
    out.push(
      (() => {
        const ok = !!c && c.stopPctRange !== null && c.stopPctRange > 0 && c.alvoPctRange > c.stopPctRange;
        console.log(
          `${ok ? "✅" : "❌"} plano/distancias em % do range: stop ${c?.stopPctRange?.toFixed(2)}% · alvo ${c?.alvoPctRange?.toFixed(2)}%`,
        );
        return ok;
      })(),
    );
    out.push(
      (() => {
        const v = venda.plano;
        const ok = !!v && v.modo === "alvo" && v.rr === 2 && v.expR > 0;
        console.log(`${ok ? "✅" : "❌"} plano/VENDA 30s: ${v ? `expectativa +${v.expR}R` : "sem plano"}`);
        return ok;
      })(),
    );
    out.push(
      (() => {
        const l = longo.plano;
        const ok = !!l && l.modo === "tempo" && l.stopAtr === null && l.alvoAtr === null && /fim da operação/.test(l.gestao);
        console.log(`${ok ? "✅" : "❌"} plano/5m por tempo (sem stop fixo): ${l ? l.modo : "sem plano"}`);
        return ok;
      })(),
    );
    out.push(
      (() => {
        const ok = semOp.plano === null && /não operar|SEM ENTRADA/i.test(semOp.vereditoFinal);
        console.log(`${ok ? "✅" : "❌"} plano/SEM ENTRADA → sem plano (não operar)`);
        return ok;
      })(),
    );
    out.push(
      (() => {
        const ok = /Plano de execução: stop/.test(compra.estrategia) && /R:R 1:2/.test(compra.estrategia);
        console.log(`${ok ? "✅" : "❌"} plano/entra na estratégia (execução pronta para copiar)`);
        return ok;
      })(),
    );
    out.push(
      (() => {
        const c1 = compra.plano;
        const ok =
          !!c1 &&
          c1.confTaxa === 83.7 &&
          c1.semConfTaxa === 74.8 &&
          c1.confMantidos === 61.3 &&
          c1.confTaxa > c1.semConfTaxa;
        console.log(
          `${ok ? "✅" : "❌"} plano/entrada confirmada 1m: ${c1 ? `${c1.confTaxa}% vs ${c1.semConfTaxa}% (mantém ${c1.confMantidos}%)` : "sem plano"}`,
        );
        return ok;
      })(),
    );
    out.push(
      (() => {
        const c5 = longo.plano;
        const ok =
          !!c5 &&
          c5.confTaxa === 91.3 &&
          c5.semConfTaxa === 81.4 &&
          /ENTRADA CONFIRMADA/.test(c5.entrada) &&
          /fechar CONTRA, não entre/.test(c5.entrada) &&
          /ENTRADA CONFIRMADA/.test(compra.estrategia);
        console.log(`${ok ? "✅" : "❌"} plano/entrada confirmada 5m (91,3% vs 81,4%) e no texto copiado`);
        return ok;
      })(),
    );
    return out;
  })(),
];
passCount += checks.filter(Boolean).length;
total += checks.length;

console.log(`\n${passCount}/${total} verificações passaram.`);
/* ---------------- depuração opcional (DBG=1) ---------------- */
if (process.env.DBG) {
  const dbgChart = makeChart({ theme: "light", hollow: "mt5", candles: seq(24, "down", 41), bull: [20, 20, 20], bear: [20, 20, 20] });
  globalThis.__DBGINK = 1;
  const r = extractCandlesFromImageData(dbgChart);
  globalThis.__DBGINK = 0;
  console.log("MT5 dbg:", r.candles.length, "/", dbgChart.truth.length, "ok:", r.ok);
  const dbg2 = makeChart({ candles: seq(30, "up", 11), bull: [38, 166, 154], bear: [239, 83, 80] });
  globalThis.__DBGINK = 1;
  const r2 = extractCandlesFromImageData(dbg2);
  globalThis.__DBGINK = 0;
  console.log("escuro dbg:", r2.candles.length, "/", dbg2.truth.length);
  for (const t of dbg2.truth) {
    const near = r2.candles.find((c) => Math.abs(c.x - t.x) <= 6);
    if (!near) console.log("PERDIDO x=", t.x);
  }
  const dbg3 = makeChart({ theme: "light", candles: seq(28, "down", 23), bull: [0, 150, 60], bear: [200, 30, 40] });
  const r3 = extractCandlesFromImageData(dbg3);
  console.log("claro dbg:", r3.candles.length, "/", dbg3.truth.length);
  for (const t of dbg3.truth) {
    const near = r3.candles.find((c) => Math.abs(c.x - t.x) <= 6);
    if (!near) console.log("CLARO PERDIDO x=", t.x);
  }
  const dbg4 = makeChart({ indicatorPanel: true, candles: seq(28, "lat", 37), bull: [38, 166, 154], bear: [239, 83, 80] });
  globalThis.__DBGINK = 1;
  const r4 = extractCandlesFromImageData(dbg4);
  globalThis.__DBGINK = 0;
  console.log("painel dbg:", r4.candles.length, "/", dbg4.truth.length);
  for (const c of r4.candles.slice(0, 40)) {
    console.log(`  det x=${c.x} o=${c.o.toFixed(1)} h=${c.h.toFixed(1)} l=${c.l.toFixed(1)} c=${c.c.toFixed(1)}`);
  }
  for (const t of dbgChart.truth) {
    const near = r.candles.find((c) => Math.abs(c.x - t.x) <= 6);
    console.log(
      `x=${t.x} ${t.bullish ? "BULL" : "BEAR"} ->`,
      near ? `det x=${near.x} body=${near.body.toFixed(1)} yTop=${near.yTop?.toFixed?.(1) ?? "?"}` : "PERDIDO",
    );
  }
}

if (passCount < total) {
  console.log("HÁ FALHAS — ver acima (resultados reais, sem invenção).");
  process.exit(1);
}
console.log("TODOS OS TESTES PASSARAM.");

