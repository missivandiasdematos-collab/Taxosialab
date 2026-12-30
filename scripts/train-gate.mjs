/* ============================================================
   TREINO DO MODELO DE PORTAS — "isso é um gráfico de candles?"
   Positivos: gráficos renderizados (vários temas/estilos/tamanhos).
   Negativos: fotos sintéticas (manchas), texto, ruído, livro de
   ofertas e editor de código.

   IMPORTANTE (honestidade): o modelo é treinado SÓ com imagens
   geradas aqui. As imagens REAIS (image-search/, não versionadas)
   servem apenas para MEDIR generalização — nenhum ajuste é feito
   olhando para elas.

   USO: node scripts/train-gate.mjs
   Saída: src/lib/gateModel.ts
   ============================================================ */
import fs from "node:fs";
import sharp from "sharp";
import * as lib from "/tmp/taxosia-lib.mjs";
import { renderChart, renderBlobs, renderTextPage, renderNoise, renderOrderBook, renderCode, makeSeries } from "./vision/render.mjs";

const { gateFeatures, featureVector, FEATURES } = lib.vision;
const { extractCandlesFromImageData } = lib.chart;

const feats = (img) => {
  const r = extractCandlesFromImageData(img);
  return { f: gateFeatures(img, r.candles), ok: r.ok, n: r.candles.length };
};

/** passa a imagem por ruído+JPEG (como um print real) — mesmo tratamento
    nos dois lados para o modelo não aprender artefato de treino */
async function photolike(img, q = 72) {
  const buf = await sharp(Buffer.from(img.data), { raw: { width: img.width, height: img.height, channels: 4 } }).jpeg({ quality: q }).toBuffer();
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/* ---------------- conjunto de treino (sintético) ---------------- */
const pos = [];
const neg = [];

let seed = 1;
for (const theme of ["dark", "light", "navy", "black"]) {
  for (const hollow of [false, true]) {
    for (const volume of [false, true]) {
      for (const chrome of [false, true]) {
        for (const size of [[900, 560], [640, 400], [1280, 720]]) {
          const n = 30 + Math.floor(((seed * 37) % 60));
          const candles = makeSeries(n, { seed: seed * 7, volume, drift: ((seed % 5) - 2) * 0.12 });
          const img = await renderChart({ candles, theme, hollow, volume, chrome, width: size[0], height: size[1], seed, realism: 0.5 + (seed % 3) * 0.2 });
          pos.push({ ...feats(await photolike(img, 66 + (seed % 4) * 8)), y: 1 });
          seed++;
        }
      }
    }
  }
}

const palettes = [
  [[120, 90, 60], [80, 60, 40], [200, 170, 130]],
  [[40, 60, 30], [30, 45, 25], [140, 120, 60]],
  [[40, 70, 110], [25, 45, 80], [200, 210, 220]],
  [[150, 60, 40], [110, 40, 30], [230, 200, 160]],
];
const pushNeg = async (img) => neg.push({ ...feats(await photolike(img, 70)), y: 0 });
for (let i = 0; i < 24; i++) await pushNeg(await renderBlobs({ seed: i + 1, colors: palettes[i % palettes.length], width: [900, 640, 500][i % 3], height: [560, 420, 700][i % 3] }));
for (let i = 0; i < 12; i++) await pushNeg(await renderTextPage({ seed: i + 1, width: [900, 640, 1280][i % 3] }));
for (let i = 0; i < 12; i++) await pushNeg(await renderNoise({ seed: i + 1, width: [640, 900][i % 2] }));
for (let i = 0; i < 12; i++) await pushNeg(await renderOrderBook({ seed: i + 1, width: [900, 640][i % 2] }));
for (let i = 0; i < 12; i++) await pushNeg(await renderCode({ seed: i + 1, width: [900, 1280][i % 2] }));

/* ---------------- normalização + regressão logística ---------------- */
const X = [...pos, ...neg].map((s) => featureVector(s.f));
const y = [...pos, ...neg].map((s) => s.y);
const d = FEATURES.length;
const mean = new Array(d).fill(0);
const sd = new Array(d).fill(0);
for (let j = 0; j < d; j++) {
  mean[j] = X.reduce((a, x) => a + x[j], 0) / X.length;
  sd[j] = Math.sqrt(X.reduce((a, x) => a + (x[j] - mean[j]) ** 2, 0) / X.length) || 1;
}
const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / sd[j]));

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const w = new Array(d).fill(0);
let b = 0;
const lr = 0.35;
const l2 = 0.02;
for (let it = 0; it < 4000; it++) {
  const gw = new Array(d).fill(0);
  let gb = 0;
  for (let i = 0; i < Z.length; i++) {
    let z = b;
    for (let j = 0; j < d; j++) z += w[j] * Z[i][j];
    const err = sigmoid(z) - y[i];
    gb += err;
    for (let j = 0; j < d; j++) gw[j] += err * Z[i][j];
  }
  for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / Z.length + l2 * w[j]);
  b -= lr * (gb / Z.length);
}

const predict = (f) => {
  const x = featureVector(f);
  let z = b;
  for (let j = 0; j < d; j++) z += w[j] * ((x[j] - mean[j]) / sd[j]);
  return sigmoid(z);
};

/* ---------------- avaliação ---------------- */
const acc = (set) => {
  const hit = set.filter((s) => (predict(s.f) >= 0.5) === (s.y === 1)).length;
  return { hit, n: set.length, pct: (100 * hit) / set.length };
};
const trPos = acc(pos);
const trNeg = acc(neg);

// amostras reais (se existirem) — SÓ para medir, nunca para treinar
const dir = `${process.cwd()}/image-search/`;
const CHART_IDS = new Set([1, 2, 5, 16, 21, 22, 23, 24, 25]);
const reais = [];
if (fs.existsSync(dir)) {
  const files = fs.readdirSync(dir).filter((f) => !f.startsWith(".")).sort();
  for (let i = 0; i < files.length; i++) {
    const { data, info } = await sharp(dir + files[i]).resize({ width: 900, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = { width: info.width, height: info.height, data };
    const r = extractCandlesFromImageData(img);
    const f = gateFeatures(img, r.candles);
    reais.push({ nome: files[i], y: CHART_IDS.has(i + 1) ? 1 : 0, p: predict(f), n: r.candles.length, ok: r.ok, f });
  }
}

/* ---------------- relatório ---------------- */
const pct = (v) => (100 * v).toFixed(1).replace(".", ",") + "%";
console.log("=== TREINO DO GATE (é gráfico?) ===");
console.log(`amostras sintéticas: ${pos.length} gráficos · ${neg.length} não-gráficos`);
console.log(`acuracao treino: gráficos ${trPos.hit}/${trPos.n} (${pct(trPos.pct)}) · não-gráficos ${trNeg.hit}/${trNeg.n} (${pct(trNeg.pct)})`);
console.log("pesos:", FEATURES.map((k, j) => `${k}=${w[j].toFixed(2)}`).join(" "));

if (reais.length) {
  console.log("\n--- AMOSTRAS REAIS (não usadas no treino) ---");
  let tp = 0, fn = 0, tn = 0, fp = 0, fpNomes = [];
  for (const r of reais) {
    const aceito = r.p >= 0.5 && r.n >= 6;
    const ok = (aceito ? 1 : 0) === r.y;
    if (r.y === 1) (aceito ? tp++ : fn++);
    else if (aceito) {
      fp++;
      fpNomes.push(r.nome);
    } else tn++;
    console.log(`${ok ? "ok " : "ERRO"} ${r.nome.slice(0, 40).padEnd(42)} real=${r.y ? "gráfico " : "não     "} p=${pct(r.p)} n=${String(r.n).padStart(3)} → ${aceito ? "aceita" : "recusa"}`);
  }
  console.log(`\ngráficos reais aceitos: ${tp}/${tp + fn} · não-gráficos recusados: ${tn}/${tn + fp}`);
  if (fpNomes.length) console.log("falsos positivos:", fpNomes.join(", "));
}

/* ---------------- grava o modelo ---------------- */
const ts = `/* GERADO por scripts/train-gate.mjs — NÃO editar à mão.
   Modelo de portas: probabilidade de a imagem ser um gráfico de candles.
   Treinado em ${pos.length} gráficos renderizados + ${neg.length} imagens que NÃO
   são gráfico (foto/texto/ruído/livro de ofertas/editor). */
import type { GateModel } from "./vision";

export const GATE_MODEL: GateModel = {
  b: ${b.toFixed(6)},
  w: [${w.map((v) => v.toFixed(6)).join(", ")}],
  mean: [${mean.map((v) => v.toFixed(6)).join(", ")}],
  sd: [${sd.map((v) => v.toFixed(6)).join(", ")}],
  versao: "${new Date().toISOString().slice(0, 10)}-${pos.length + neg.length}",
  nTreino: ${pos.length + neg.length},
};
`;
fs.writeFileSync("src/lib/gateModel.ts", ts);
console.log("\n✅ modelo gravado em src/lib/gateModel.ts");
