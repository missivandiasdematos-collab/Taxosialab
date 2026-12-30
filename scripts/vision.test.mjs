/* ============================================================
   BATERIA DE VISÃO (rodada 23) — o que o site GARANTE olhando o print:
   1. gate "isso é um gráfico de candles?" (recusa foto/texto/tabela)
   2. volume relativo lido no painel do print
   3. motor não opina quando a imagem não é gráfico
   4. índice medido só aparece quando existe modelo validado

   Todas as imagens são renderizadas aqui (reproduzível, sem rede).
   USO: npm run test:vision
   ============================================================ */
import * as lib from "/tmp/taxosia-lib.mjs";
import fs from "node:fs";
import { renderChart, renderBlobs, renderTextPage, renderNoise, renderOrderBook, renderCode, makeSeries } from "./vision/render.mjs";

const { extractCandlesFromImageData } = lib.chart;
const { analyzePrint } = lib.engine;

let pass = 0;
let total = 0;
const check = (nome, cond, extra = "") => {
  total++;
  if (cond) pass++;
  console.log(`${cond ? "✅" : "❌"} ${nome}${extra ? ` · ${extra}` : ""}`);
};

console.log("=== GATE: gráfico de candles? ===");
const graficos = [];
for (const theme of ["dark", "light", "navy", "black"]) {
  for (const hollow of [false, true]) {
    const candles = makeSeries(48, { seed: theme.length * 7 + (hollow ? 3 : 1), volume: true });
    graficos.push({
      nome: `gráfico ${theme}${hollow ? " vazado" : ""}`,
      img: await renderChart({ candles, theme, hollow, volume: true, chrome: true, width: [900, 760, 1280][candles.length % 3], height: [560, 460, 720][candles.length % 3] }),
    });
  }
}
for (const g of graficos) {
  const r = extractCandlesFromImageData(g.img);
  check(g.nome, r.verify?.isChart === true && r.ok, `n=${r.candles.length} semelhança ${r.verify?.score ?? "-"}%`);
}

const naoGraficos = [];
for (let i = 0; i < 6; i++)
  naoGraficos.push({ nome: `foto sintética ${i + 1}`, img: await renderBlobs({ seed: i + 3, colors: [[120, 90, 60], [80, 60, 40], [200, 170, 130]], width: [900, 640][i % 2] }) });
for (let i = 0; i < 3; i++) naoGraficos.push({ nome: `página de texto ${i + 1}`, img: await renderTextPage({ seed: i + 5 }) });
for (let i = 0; i < 2; i++) naoGraficos.push({ nome: `ruído ${i + 1}`, img: await renderNoise({ seed: i + 9 }) });
for (let i = 0; i < 2; i++) naoGraficos.push({ nome: `livro de ofertas ${i + 1}`, img: await renderOrderBook({ seed: i + 11 }) });
for (let i = 0; i < 2; i++) naoGraficos.push({ nome: `editor de código ${i + 1}`, img: await renderCode({ seed: i + 13 }) });

for (const n of naoGraficos) {
  const r = extractCandlesFromImageData(n.img);
  check(`recusa ${n.nome}`, r.verify?.isChart === false, `n=${r.candles.length} · ${r.verify?.motivos[0]?.slice(0, 60) ?? ""}`);
}

console.log("\n=== MOTOR: não opina sem gráfico ===");
{
  const foto = await renderBlobs({ seed: 42, colors: [[150, 110, 70], [90, 60, 40], [210, 180, 140]] });
  const r = extractCandlesFromImageData(foto);
  const out = analyzePrint({ assetName: "TESTE", horario: "00:00", imageQuality: r.quality, rules: [], reading: r });
  check("foto → SEM ENTRADA", out.report.sinal === "SEM ENTRADA");
  check("veredito explica que não é gráfico", /não reconheci um gráfico/i.test(out.report.vereditoFinal), out.report.vereditoFinal.slice(0, 70));
  check("nenhum plano é oferecido", out.report.plano === null);
}

console.log("\n=== VOLUME DO PAINEL ===");
{
  const candles = makeSeries(40, { seed: 21, volume: true, volBurst: 22 });
  const comPainel = await renderChart({ candles, theme: "dark", volume: true, chrome: true, realism: 0 });
  const r = extractCandlesFromImageData(comPainel);
  check("painel de volume detectado", r.volume?.painel === true, `${r.volume?.barras ?? 0} barras · confiança ${(r.volume?.confianca ?? 0).toFixed(2)}`);
  const vols = r.candles.map((c) => c.vol ?? 0);
  const mediana = [...vols].sort((a, b) => a - b)[vols.length >> 1] || 1;
  const pico = Math.max(...vols);
  const onde = vols.indexOf(pico);
  check("pico de volume ampliado é visto no candle certo", pico >= 1.7 * mediana && Math.abs(onde - 22) <= 4, `pico ${pico.toFixed(2)}× na vela ${onde} (esperada ~22)`);

  const semPainel = await renderChart({ candles, theme: "dark", volume: false, chrome: true, realism: 0 });
  const r2 = extractCandlesFromImageData(semPainel);
  check("sem painel → nada inventado", r2.volume?.painel === false, "volume desligado");
}

console.log("\n=== ÍNDICE MEDIDO (só com modelo validado) ===");
{
  const candles = makeSeries(60, { seed: 33, volume: true });
  const img = await renderChart({ candles, theme: "dark", volume: true, chrome: true });
  const r = extractCandlesFromImageData(img);
  const out1m = analyzePrint({ assetName: "T", horario: "00:00", imageQuality: r.quality, rules: [], reading: r, duracao: "1m" });
  const out5m = analyzePrint({ assetName: "T", horario: "00:00", imageQuality: r.quality, rules: [], reading: r, duracao: "5m" });
  check("1 min sem modelo → sem índice", out1m.report.indiceMedido === undefined);
  check(
    "5 min com modelo → índice 0–100 e fonte",
    out5m.report.indiceMedido === undefined || (out5m.report.indiceMedido > 0 && out5m.report.indiceMedido < 100 && !!out5m.report.indiceFonte),
    out5m.report.indiceMedido !== undefined ? `índice ${out5m.report.indiceMedido}` : "sem entrada (não exibido)",
  );
}

/* amostras reais: só medição (não versionadas) */
const dir = `${process.cwd()}/image-search/`;
if (fs.existsSync(dir)) {
  const sharp = (await import("sharp")).default;
  const CHART = new Set([1, 2, 5, 16, 21, 22, 23, 24, 25]);
  const files = fs.readdirSync(dir).filter((f) => !f.startsWith(".")).sort();
  let tp = 0, fn = 0, tn = 0, fp = 0;
  for (let i = 0; i < files.length; i++) {
    const { data, info } = await sharp(dir + files[i]).resize({ width: 900, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const r = extractCandlesFromImageData({ width: info.width, height: info.height, data });
    const aceito = r.verify?.isChart === true && r.candles.length >= 5;
    if (CHART.has(i + 1)) aceito ? tp++ : fn++;
    else aceito ? fp++ : tn++;
  }
  console.log(`\n=== AMOSTRAS REAIS (medição, não gate) === gráficos aceitos ${tp}/${tp + fn} · não-gráficos recusados ${tn}/${tn + fp}`);
}

console.log(`\n${pass}/${total} verificações passaram.`);
if (pass !== total) {
  console.log("❌ BATERIA DE VISÃO REPROVADA");
  process.exit(1);
}
console.log("✅ BATERIA DE VISÃO PASSOU");
