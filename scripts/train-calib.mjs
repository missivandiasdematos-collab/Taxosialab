/* ============================================================
   TREINO DA PROBABILIDADE CALIBRADA (rodada 23)
   Roda o motor janela a janela em candles REAIS, guarda o que ele viu
   (nota, componentes, gatilhos, qualidade) e o que aconteceu de fato
   (preço andou 0,15 ATR a favor no horizonte da duração).

   Validação honesta: treino no começo da série, teste no FIM de cada
   ativo (fora da amostra). Se não melhorar o Brier da taxa base, o
   modelo não é publicado.

   USO: node scripts/train-calib.mjs
   Saída: src/lib/calibModel.ts
   ============================================================ */
import fs from "node:fs";
import * as lib from "/tmp/taxosia-lib.mjs";

const { parseCandlesCsv, readingFromWindow, HORIZONTE_REAL } = lib.realtest;
const { analyzePrint } = lib.engine;

const MARGEM = 0.15;
const ARQUIVOS = [
  ["scripts/data/EURUSD_H1_2017.csv", "EURUSD H1"],
  ["scripts/data/AAPL_D1_2015.csv", "AAPL D1"],
  ["scripts/data/BTCUSD_M1_2012.csv", "BTCUSD mensal"],
];
const DUR = ["30s", "1m", "5m"];

const atrOf = (cs, a, b) => {
  let sum = 0, n = 0;
  for (let i = Math.max(1, a); i < b; i++) {
    sum += Math.max(cs[i].h - cs[i].l, Math.abs(cs[i].h - cs[i - 1].c), Math.abs(cs[i].l - cs[i - 1].c));
    n++;
  }
  return n ? sum / n : 0;
};

const feats = (input, report) =>
  report.calibFeatures ?? [
  report.nota / 100,
  report.estrutura.score / 100,
  report.fluxo.score / 100,
  report.aceleracao.score / 100,
  report.contexto.score / 100,
  report.priceAction.score / 100,
  report.indicadores.score / 100,
  Math.min(1, report.gatilhos.length / 6),
  (input.quality ?? 0) / 100,
  Math.min(1, input.nCandles / 60),
  ];

const amostras = [];
for (const [arquivo, nome] of ARQUIVOS) {
  const parsed = parseCandlesCsv(fs.readFileSync(arquivo, "utf8"));
  const cs = parsed.candles;
  const janela = 40;
  const maxH = HORIZONTE_REAL["5m"];
  let janelas = 0;
  for (let i = janela; i <= cs.length - maxH - 1; i += 1) {
    const reading = readingFromWindow(cs, i - janela, i);
    const out = analyzePrint({ assetName: nome, horario: "00:00", imageQuality: 90, rules: [], reading, duracao: "1m" });
    const rep = out.report;
    if (rep.sinal === "SEM ENTRADA") continue;
    const entry = cs[i - 1].c;
    const atr = atrOf(cs, Math.max(0, i - 40), i);
    if (!(atr > 0)) continue;
    const dir = rep.sinal === "COMPRA" ? 1 : -1;
    const y = {};
    for (const d of DUR) {
      const fim = cs[i - 1 + HORIZONTE_REAL[d]];
      y[d] = fim && (dir * (fim.c - entry)) / atr > MARGEM ? 1 : 0;
    }
    const x = feats({ quality: reading.quality, nCandles: reading.candles.length }, rep);
    amostras.push({ x, y, nome, i, corte: Math.floor(cs.length * 0.7) });
    janelas++;
  }
  console.log(`${nome}: ${janelas} sinais`);
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
function treinar(X, Y) {
  const d = X[0].length;
  const mean = Array(d).fill(0), sd = Array(d).fill(0);
  for (let j = 0; j < d; j++) {
    mean[j] = X.reduce((a, x) => a + x[j], 0) / X.length;
    sd[j] = Math.sqrt(X.reduce((a, x) => a + (x[j] - mean[j]) ** 2, 0) / X.length) || 1;
  }
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / sd[j]));
  const w = Array(d).fill(0);
  let b = 0;
  const lr = 0.5, l2 = 0.05;
  for (let it = 0; it < 3000; it++) {
    const gw = Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < Z.length; i++) {
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * Z[i][j];
      const e = sigmoid(z) - Y[i];
      gb += e;
      for (let j = 0; j < d; j++) gw[j] += e * Z[i][j];
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / Z.length + l2 * w[j]);
    b -= lr * (gb / Z.length);
  }
  return { b, w, mean, sd, predict: (x) => sigmoid(x.reduce((acc, v, j) => acc + w[j] * ((v - mean[j]) / sd[j]), b)) };
}

const brier = (preds, ys) => preds.reduce((a, p, i) => a + (p - ys[i]) ** 2, 0) / preds.length;
const logit = (p) => Math.log(Math.max(1e-6, Math.min(1 - 1e-6, p)) / (1 - Math.max(1e-6, Math.min(1 - 1e-6, p))));

/** TEMPERATURA (Platt): o modelo ordena bem, mas costuma exagerar na certeza.
    Ajusta a e c em p' = sigmoide(a·logit(p) + c) numa fatia separada do treino. */
function ajustarTemperatura(preds, ys) {
  let a = 1;
  let c = 0;
  const lr = 0.05;
  const L = preds.map(logit);
  for (let it = 0; it < 2000; it++) {
    let ga = 0;
    let gc = 0;
    for (let i = 0; i < L.length; i++) {
      const e = sigmoid(a * L[i] + c) - ys[i];
      ga += e * L[i];
      gc += e;
    }
    a -= lr * (ga / L.length);
    c -= lr * (gc / L.length);
  }
  return { a, c, aplicar: (p) => sigmoid(a * logit(p) + c) };
}

const modelos = {};
console.log("\n=== CALIBRAÇÃO POR DURAÇÃO (teste fora da amostra: fim de cada série) ===");
for (const d of DUR) {
  const treino = amostras.filter((a) => a.i < a.corte);
  const teste = amostras.filter((a) => a.i >= a.corte);
  if (treino.length < 150 || teste.length < 50) {
    console.log(`${d}: amostra insuficiente (treino ${treino.length}, teste ${teste.length}) — sem modelo`);
    continue;
  }
  // separa uma fatia do treino SÓ para a temperatura (nunca o teste)
  const corteTemp = Math.floor(treino.length * 0.8);
  const treinoA = treino.slice(0, corteTemp);
  const treinoB = treino.slice(corteTemp);
  const m = treinar(treinoA.map((a) => a.x), treinoA.map((a) => a.y[d]));
  const temp = ajustarTemperatura(treinoB.map((a) => m.predict(a.x)), treinoB.map((a) => a.y[d]));
  const pTeste = teste.map((a) => temp.aplicar(m.predict(a.x)));
  const yTeste = teste.map((a) => a.y[d]);
  const b = brier(pTeste, yTeste);
  const base = yTeste.reduce((a, v) => a + v, 0) / yTeste.length;
  const brierBase = yTeste.reduce((a, v) => a + (base - v) ** 2, 0) / yTeste.length;
  const acerto = pTeste.filter((p, i) => (p >= 0.5) === (yTeste[i] === 1)).length / yTeste.length;
  // escala do ÍNDICE (0–100): posição da probabilidade dentro da distribuição de treino
  const pTreino = treinoB.map((a) => temp.aplicar(m.predict(a.x))).sort((x, y) => x - y);
  const q = Array.from({ length: 11 }, (_, i) => pTreino[Math.min(pTreino.length - 1, Math.round((pTreino.length - 1) * (i / 10)))] ?? 0);
  console.log(
    `${d}: treino ${treino.length} · teste ${teste.length} · base ${(base * 100).toFixed(1)}% · acerto ${(acerto * 100).toFixed(1)}% (maioria ${(100 * Math.max(base, 1 - base)).toFixed(1)}%) · Brier ${b.toFixed(4)} vs base ${brierBase.toFixed(4)} ${b < brierBase - 0.002 ? "✅ melhor" : "❌ sem ganho"}`,
  );
  /* Publica quando o modelo SEPARA de verdade fora da amostra (acerto ≥ base
     + 3 pts). O que vai para a tela é um ÍNDICE de 0–100 (posição medida),
     não uma "probabilidade de acerto" — Brier melhor/pior fica registrado. */
  /* critério único e duro: Brier melhor que a taxa base (com folga de 0,002).
     Acerto não serve como critério: com base < 50%, "nunca acerta" já daria
     mais acerto que a base — é o truque que este projeto não usa. */
  const separa = b < brierBase - 0.002;
  if (separa) {
    modelos[d] = {
      b: temp.a * m.b + temp.c,
      w: m.w.map((v) => v * temp.a),
      mean: m.mean, sd: m.sd,
      q,
      n: treino.length + teste.length, base, brier: b, acertoTeste: acerto, nTeste: teste.length,
      fonte: "candles reais: EURUSD H1, AAPL D1, BTCUSD mensal (scripts/data)",
      data: new Date().toISOString().slice(0, 10),
    };
  }
}

if (!Object.keys(modelos).length) {
  console.log("\nNenhum modelo melhorou a taxa base — nada será publicado (honestidade acima de número bonito).");
  process.exit(0);
}

const ts = `/* GERADO por scripts/train-calib.mjs — NÃO editar à mão.
   Probabilidade calibrada de o preço andar 0,15 ATR a favor no horizonte
   da operação. Treinado e validado em candles REAIS (fora da amostra no
   fim de cada série). */
import type { DuracaoOp } from "./engine";
import type { CalibModel } from "./calib";

export const CALIB_MODEL: Partial<Record<DuracaoOp, CalibModel>> = {
${Object.entries(modelos)
  .map(
    ([d, m]) => `  "${d}": {
    b: ${m.b.toFixed(6)},
    w: [${m.w.map((v) => v.toFixed(6)).join(", ")}],
    mean: [${m.mean.map((v) => v.toFixed(6)).join(", ")}],
    sd: [${m.sd.map((v) => v.toFixed(6)).join(", ")}],
    n: ${m.n},
    base: ${m.base.toFixed(6)},
    brier: ${m.brier.toFixed(6)},
    acertoTeste: ${m.acertoTeste.toFixed(6)},
    nTeste: ${m.nTeste},
    q: [${m.q.map((v) => v.toFixed(6)).join(", ")}],
    fonte: ${JSON.stringify(m.fonte)},
    data: "${m.data}",
  },`,
  )
  .join("\n")}
};
`;
fs.writeFileSync("src/lib/calibModel.ts", ts);
console.log("\n✅ modelo gravado em src/lib/calibModel.ts");
