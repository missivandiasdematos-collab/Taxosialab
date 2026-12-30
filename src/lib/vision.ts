/* ============================================================
   SEGUNDA OPINIÃO DE VISÃO (rodada 23) — "isso é um gráfico?"
   Nada de IA generativa: NENHUM texto/palpite é inventado aqui.
   Só medimos ESTRUTURA nos pixels do print e comparamos com o modelo
   de portas (ver scripts/train-gate.mjs), treinado com gráficos
   renderizados e imagens que NÃO são gráfico (fotos, texto, ruído).

   Regra de ouro: na dúvida, RECUSA. É melhor dizer "não consegui ler
   um gráfico" do que inventar um sinal a partir de uma foto.
   ============================================================ */

export interface Pixels {
  width: number;
  height: number;
  /** RGBA — aceita Uint8ClampedArray (canvas), Uint8Array (Node) ou number[] */
  data: ArrayLike<number>;
}

export interface GateFeatures {
  /** velas encontradas pelo extrator */
  n: number;
  /** regularidade do espaçamento entre velas (0–1) */
  gap: number;
  /** completude: velas presentes / esperadas pela grade (0–1) */
  cover: number;
  /** variação da altura das velas (menor = mais parecido com gráfico) */
  heightCv: number;
  /** dominância do fundo (fração do pixel mais comum) */
  bgDom: number;
  /** linhas horizontais longas (grade/eixo) 0–1 */
  grid: number;
  /** coluna vertical contínua junto à borda direita (eixo) 0–1 */
  axis: number;
  /** alinhamento das velas numa grade regular 0–1 */
  colAlign: number;
  /** proporção de bordas verticais entre as bordas fortes 0–1 */
  edgeV: number;
  /** faixas totalmente lisas (fundo) 0–1 */
  flat: number;
  /** quantas cores dominantes (clusters > 1,5% dos pixels) */
  colors: number;
  /** corpo das velas em relação à altura total (candles ≈ 0,3–0,9; linha fina ≈ 0) */
  body: number;
  /** espessura mediana do traço horizontal (velas são blocos; texto é fino) */
  stroke: number;
  /** fração da tinta em blocos largos (≥ 6 px) — corpo de vela */
  blocky: number;
  /** fração da tinta em traços verticais longos (≥ 8 px) — pavio/corpo */
  vert: number;
  /** continuidade de preço entre velas vizinhas (0–1; série real é contínua) */
  cont: number;
  /** fração de saltos grandes entre velas vizinhas (série real quase não tem) */
  jump: number;
  /** fração da tinta em faixas horizontais MUITO largas (tabelas/painéis) */
  wide: number;
}

export interface ChartGate {
  /** decisão final: pode analisar como gráfico? */
  isChart: boolean;
  /** 0–100 — probabilidade de ser gráfico (modelo de portas) */
  score: number;
  /** explicação em pt-BR do que foi (ou não) reconhecido */
  motivos: string[];
  features: GateFeatures;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** luminância 0–255 por pixel (reutilizada em toda a medição) */
function lums(px: Pixels): Float32Array {
  const { width: W, height: H, data: d } = px;
  const out = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  return out;
}

/** fundo = cor mais comum (quantizada em 5 bits por canal) + sua dominância */
function background(px: Pixels): { lum: number; dom: number; colors: number } {
  const { width: W, height: H, data: d } = px;
  const hist = new Map<number, number>();
  for (let i = 0; i < W * H; i++) {
    const key = ((d[i * 4] >> 3) << 10) | ((d[i * 4 + 1] >> 3) << 5) | (d[i * 4 + 2] >> 3);
    hist.set(key, (hist.get(key) ?? 0) + 1);
  }
  let bgKey = 0;
  let best = -1;
  let colors = 0;
  for (const [k, c] of hist) {
    if (c > best) {
      best = c;
      bgKey = k;
    }
    if (c > W * H * 0.015) colors++;
  }
  const r = ((bgKey >> 10) & 31) << 3;
  const g = ((bgKey >> 5) & 31) << 3;
  const b = (bgKey & 31) << 3;
  return { lum: 0.2126 * r + 0.7152 * g + 0.0722 * b, dom: best / (W * H), colors };
}

/** linha horizontal longa e quase constante = grade/eixo de gráfico */
function gridLines(px: Pixels, L: Float32Array, bgLum: number): number {
  const { width: W, height: H, data: d } = px;
  let hits = 0;
  for (let y = 0; y < H; y++) {
    let on = 0;
    let n = 0;
    let sum = 0;
    let sum2 = 0;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const dist = Math.abs(L[i] - bgLum);
      const chroma = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
      // "tinta de grade": fraca, pouco colorida, distinta do fundo
      if (dist >= 4 && dist <= 90 && chroma < 60) {
        on++;
        sum += L[i];
        sum2 += L[i] * L[i];
        n++;
      }
    }
    if (n < W * 0.5) continue;
    const mean = sum / n;
    const varr = Math.max(0, sum2 / n - mean * mean);
    if (varr < 26) hits++; // linha praticamente constante
  }
  return clamp01(hits / 12); // 12 linhas ≈ gráfico cheio
}

/** coluna vertical contínua na faixa do eixo de preço (borda direita) */
function axisLine(px: Pixels, L: Float32Array, bgLum: number): number {
  const { width: W, height: H } = px;
  const from = Math.floor(W * 0.78);
  let best = 0;
  for (let x = from; x < W; x++) {
    let run = 0;
    let longest = 0;
    for (let y = 0; y < H; y++) {
      if (Math.abs(L[y * W + x] - bgLum) > 6) {
        run++;
        if (run > longest) longest = run;
      } else run = 0;
    }
    if (longest > best) best = longest;
  }
  return clamp01(best / (H * 0.45));
}

/** proporção de bordas verticais entre as bordas fortes (candles/pavios) */
function verticalEdges(px: Pixels, L: Float32Array): number {
  const { width: W, height: H } = px;
  let v = 0;
  let h = 0;
  for (let y = 1; y < H - 1; y += 2) {
    for (let x = 1; x < W - 1; x += 2) {
      const i = y * W + x;
      const gx = L[i + 1] - L[i - 1];
      const gy = L[i + W] - L[i - W];
      const mag = Math.abs(gx) + Math.abs(gy);
      if (mag < 70) continue;
      if (Math.abs(gx) > 2.2 * Math.abs(gy)) v++;
      else if (Math.abs(gy) > 2.2 * Math.abs(gx)) h++;
    }
  }
  return v + h < 40 ? 0 : v / (v + h);
}

/** faixas de fundo liso (gráfico tem áreas limpas; foto quase não tem) */
function flatBands(px: Pixels, L: Float32Array, bgLum: number): number {
  const { width: W, height: H } = px;
  let flat = 0;
  for (let y = 0; y < H; y++) {
    let near = 0;
    for (let x = 0; x < W; x++) if (Math.abs(L[y * W + x] - bgLum) < 8) near++;
    if (near > W * 0.82) flat++;
  }
  return clamp01(flat / H);
}

export interface CandleX {
  x: number;
  h: number;
  l: number;
  /** altura do corpo (|o−c|) quando disponível */
  body?: number;
  /** fechamento normalizado (0–100) — usado para medir continuidade da série */
  c?: number;
  /** largura do componente em px (proxy de corpo de vela) */
  w?: number;
}

/** mede a grade e o formato das velas encontradas */
function candleShape(candles: CandleX[]): {
  gap: number;
  cover: number;
  heightCv: number;
  colAlign: number;
  body: number;
  cont: number;
  jump: number;
} {
  const n = candles.length;
  if (n < 2) return { gap: 0, cover: 0, heightCv: 1, colAlign: 0, body: 0, cont: 0, jump: 1 };
  const xs = candles.map((c) => c.x).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < n; i++) gaps.push(xs[i] - xs[i - 1]);
  const sorted = gaps.slice().sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1] || 1;
  const p10 = sorted[Math.floor(sorted.length * 0.1)] || med;
  const dev = gaps.reduce((a, g) => a + Math.abs(g - med), 0) / gaps.length / Math.max(med, 1);
  const gap = clamp01(1 - dev);
  const span = xs[n - 1] - xs[0];
  const expected = Math.max(n, span / Math.max(p10, 2) + 1);
  const cover = clamp01(n / expected);
  // altura das velas: gráfico tem variação, mas não caos
  const hs = candles.map((c) => Math.abs(c.h - c.l) + 1).sort((a, b) => a - b);
  const meanH = hs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(hs.reduce((a, h) => a + (h - meanH) ** 2, 0) / n);
  const heightCv = clamp01(sd / Math.max(meanH, 1));
  // alinhamento numa grade: resíduo do encaixe em múltiplos do espaçamento
  let resid = 0;
  for (const x of xs) {
    const k = Math.round((x - xs[0]) / Math.max(p10, 1));
    resid += Math.abs(x - xs[0] - k * p10);
  }
  const colAlign = clamp01(1 - resid / n / Math.max(p10 * 0.5, 1));
  // corpo/total: gráfico de candles tem corpo; gráfico de linha tem só traço fino
  const bodies = candles
    .filter((c) => typeof c.body === "number")
    .map((c) => Math.abs(c.body!) / Math.max(Math.abs(c.h - c.l), 1))
    .sort((a, b) => a - b);
  const body = bodies.length ? bodies[bodies.length >> 1] : 0;

  /* CONTINUIDADE DE PREÇO: numa série de candles, o fechamento de uma vela
     começa perto do fechamento da anterior. Formas aleatórias (texto, foto,
     tabela) saltam de um lugar para outro — é a impressão digital do "não é
     gráfico". Medida na escala normalizada 0–100 das velas extraídas. */
  const cs = candles.filter((c) => typeof c.c === "number").map((c) => c.c!);
  let cont = 0;
  let jump = 1;
  if (cs.length >= 4) {
    const diffs: number[] = [];
    for (let i = 1; i < cs.length; i++) diffs.push(Math.abs(cs[i] - cs[i - 1]));
    const dsort = diffs.slice().sort((a, b) => a - b);
    const medD = dsort[dsort.length >> 1];
    cont = clamp01(1 - medD / 12); // 12 pts de 100 ≈ salto típico de série real
    jump = clamp01(diffs.filter((d) => d > 34).length / diffs.length);
  }
  return { gap, cover, heightCv, colAlign, body: clamp01(body), cont, jump };
}

/** estatística da "tinta" (tudo que não é fundo): espessura e orientação */
function inkStats(px: Pixels, L: Float32Array, bgLum: number): { stroke: number; blocky: number; vert: number; wide: number } {
  const { width: W, height: H, data: d } = px;
  const ink = new Uint8Array(W * H);
  let total = 0;
  for (let i = 0; i < W * H; i++) {
    const dist = Math.abs(L[i] - bgLum);
    const chroma = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    if (dist > 22 || (chroma > 40 && dist > 8)) {
      ink[i] = 1;
      total++;
    }
  }
  if (!total) return { stroke: 0, blocky: 0, vert: 0, wide: 0 };
  // corridas horizontais
  const hRuns: number[] = [];
  for (let y = 0; y < H; y++) {
    let run = 0;
    for (let x = 0; x <= W; x++) {
      const on = x < W && ink[y * W + x];
      if (on) run++;
      else if (run) {
        hRuns.push(run);
        run = 0;
      }
    }
  }
  let inBlocks = 0;
  let inWide = 0;
  const wideMin = Math.max(18, Math.round(W * 0.06));
  for (let y = 0; y < H; y++) {
    let run = 0;
    for (let x = 0; x <= W; x++) {
      const on = x < W && ink[y * W + x];
      if (on) run++;
      else {
        if (run >= 6) inBlocks += run;
        if (run >= wideMin) inWide += run;
        run = 0;
      }
    }
  }
  // corridas verticais longas (pavios e corpos)
  let inVert = 0;
  for (let x = 0; x < W; x++) {
    let run = 0;
    for (let y = 0; y <= H; y++) {
      const on = y < H && ink[y * W + x];
      if (on) run++;
      else {
        if (run >= 8) inVert += run;
        run = 0;
      }
    }
  }
  const sorted = hRuns.sort((a, b) => a - b);
  const med = sorted.length ? sorted[sorted.length >> 1] : 0;
  return {
    stroke: clamp01(med / 14),
    blocky: clamp01(inBlocks / total),
    vert: clamp01(inVert / total),
    wide: clamp01(inWide / total),
  };
}

export function gateFeatures(px: Pixels, candles: CandleX[]): GateFeatures {
  const L = lums(px);
  const bg = background(px);
  const shape = candleShape(candles);
  const ink = inkStats(px, L, bg.lum);
  return {
    n: candles.length,
    ...shape,
    bgDom: bg.dom,
    grid: gridLines(px, L, bg.lum),
    axis: axisLine(px, L, bg.lum),
    edgeV: verticalEdges(px, L),
    flat: flatBands(px, L, bg.lum),
    colors: bg.colors,
    ...ink,
  };
}

/* ------------------------------------------------------------------
   MODELO DE PORTAS — pesos treinados em scripts/train-gate.mjs com
   gráficos renderizados (positivo) x foto/texto/ruído (negativo).
   Roda em microssegundos e não depende de rede.
   ------------------------------------------------------------------ */
export interface GateModel {
  /** viés */
  b: number;
  /** pesos por feature (na ordem de FEATURES) */
  w: number[];
  /** centragem/escala usadas no treino */
  mean: number[];
  sd: number[];
  /** versão do modelo (aparece na explicação da tela) */
  versao: string;
  /** tamanho da amostra de treino */
  nTreino: number;
}

/** ordem canônica das features do modelo */
export const FEATURES = [
  "gap",
  "cover",
  "heightCv",
  "bgDom",
  "grid",
  "axis",
  "colAlign",
  "edgeV",
  "flat",
  "colors",
  "body",
  "n",
  "stroke",
  "blocky",
  "vert",
  "cont",
  "jump",
  "wide",
] as const;
export type FeatureName = (typeof FEATURES)[number];

export function featureVector(f: GateFeatures): number[] {
  const out: number[] = [];
  for (const k of FEATURES) {
    if (k === "colors") out.push(Math.min(12, f.colors) / 12);
    else if (k === "n") out.push(Math.min(60, f.n) / 60);
    else out.push((f as unknown as Record<string, number>)[k]);
  }
  return out;
}

/** logística com features padronizadas */
export function gateProbability(f: GateFeatures, model: GateModel): number {
  const x = featureVector(f);
  let z = model.b;
  for (let i = 0; i < x.length; i++) {
    const xi = (x[i] - model.mean[i]) / (model.sd[i] || 1);
    z += model.w[i] * xi;
  }
  return 1 / (1 + Math.exp(-z));
}

/** mínimo de velas para sequer considerar que existe gráfico */
export const MIN_CANDLES = 6;

/**
 * Decide se a imagem pode ser analisada como gráfico de candles.
 * `candles` são as velas já extraídas (x em px, h/l normalizados 0–100).
 *
 * Estratégia medida em 25 imagens reais (17 não-gráficos: foto de macaco,
 * paisagem, pizza, livro de ofertas, editor de código + 9 gráficos):
 *  - REGRAS DURAS de estrutura — o que nenhuma tela de cotação deixa de ter:
 *    fundo dominante (tela) e grade/áreas lisas. Foto não tem nenhum dos dois.
 *  - ZONA DE DÚVIDA: quando a estrutura é ambígua, o MODELO de portas decide
 *    (e, na dúvida, recusa — o motor não inventa veredito).
 */
export function verifyChart(px: Pixels, candles: CandleX[], model: GateModel): ChartGate {
  const features = gateFeatures(px, candles);
  const p = gateProbability(features, model);
  const score = Math.round(clamp01(p) * 100);
  const motivos: string[] = [];

  // ---- 1. regras duras de estrutura (tela de gráfico) ----
  if (features.n < MIN_CANDLES) motivos.push(`Só ${features.n} forma(s) parecida(s) com vela — um gráfico de candles tem dezenas.`);
  if (features.bgDom < 0.1) motivos.push("A imagem não tem fundo de tela de gráfico — é uma foto/cena, não uma cotação.");
  const temGrade = features.grid >= 0.1 || features.flat >= 0.3;
  if (!temGrade) motivos.push("Não há grade nem áreas lisas de tela de cotação na imagem.");

  /* ---- 2. segunda opinião do modelo, em zona ambígua ----
     O modelo é treinado só em imagens sintéticas; medido em 25 telas reais ele
     generaliza mal (3/9 gráficos), então NÃO decide sozinho: só reforça a recusa
     numa faixa estreita em que as regras ficam em cima do muro. */
  const duvida =
    features.bgDom >= 0.1 && features.bgDom < 0.32 && features.grid < 0.6 && features.flat < 0.6 && features.n >= MIN_CANDLES;
  if (duvida && score < 25) {
    motivos.push(`Estrutura ambígua: semelhança de gráfico medida em ${score}% — prefiro não opinar.`);
  }

  const isChart = motivos.length === 0;
  return { isChart, score, motivos, features };
}
