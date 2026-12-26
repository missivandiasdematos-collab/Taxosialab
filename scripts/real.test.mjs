/* ============================================================
   BACKTEST COM DADOS REAIS DE MERCADO (script de medição)
   Lê CSVs reais de candles, roda o motor janela a janela e mede
   acerto por duração + o plano (stop × alvo) nos MESMOS dados.

   Dados em scripts/data/ (fontes públicas):
   · EURUSD_H1_2017.csv — 5.000 barras H1 reais (amostra do backtesting.py, MIT)
   · AAPL_D1_2015.csv   — 506 dias reais (plotly/datasets)
   · BTCUSD_M1_2012.csv — 156 meses reais (backtesting.py, MIT)

   Executar: npm run test:real
   ============================================================ */

const lib = await import("/tmp/taxosia-lib.mjs");
const { parseCandlesCsv, runRealBacktest } = lib.realtest;
const { planoDeOperacao } = lib.plano;
const fs = await import("node:fs");

const ARQUIVOS = [
  ["scripts/data/EURUSD_H1_2017.csv", "EURUSD · H1 (forex intraday)"],
  ["scripts/data/AAPL_D1_2015.csv", "AAPL · diário"],
  ["scripts/data/BTCUSD_M1_2012.csv", "BTCUSD · mensal"],
];

const pct = (v) => `${(v * 100).toFixed(1)}%`;
const d = (t) => new Date(t).toISOString().slice(0, 10);

let falhas = 0;
const consolidado = {};
console.log("=== BACKTEST COM DADOS REAIS ===\n");

for (const [arquivo, nome] of ARQUIVOS) {
  const texto = fs.readFileSync(arquivo, "utf8");
  const parsed = parseCandlesCsv(texto);
  if (parsed.erro) {
    console.log(`❌ ${nome}: ${parsed.erro}`);
    falhas++;
    continue;
  }
  const t0 = performance.now();
  const r = runRealBacktest(parsed.candles, { janela: 40, maxJanelas: 4000 });
  const ms = performance.now() - t0;

  console.log(`— ${nome} —`);
  console.log(
    `  ${parsed.candles.length} candles · ${d(r.inicio)} → ${d(r.fim)} · formato: ${parsed.formato} · ${parsed.ignoradas} linha(s) ignorada(s)`,
  );
  console.log(
    `  janelas ${r.janelas} · sinais ${r.sinais} (${pct(r.taxaSinal)}) · recusa ${r.recusa} · ${ms.toFixed(0)} ms`,
  );
  for (const dur of ["30s", "1m", "5m"]) {
    const a = r.acerto[dur];
    const p = r.plano[dur];
    console.log(
      `  ${dur.padEnd(4)}: acerto ${a.hits}/${a.n} = ${pct(a.rate)}` +
        (p
          ? ` · plano stop ${p.stopAtr}×ATR alvo ${p.alvoAtr}×ATR (1:${p.rr}) → ${p.taxa}% alvo, ${p.stopOut}% stop, ${p.expR >= 0 ? "+" : ""}${p.expR}R`
          : " · plano: poucos sinais"),
    );
    consolidado[dur] = consolidado[dur] || { hits: 0, n: 0 };
    consolidado[dur].hits += a.hits;
    consolidado[dur].n += a.n;
  }
  const top = r.porFamilia.slice(0, 3).map((f) => `${f.familia} ${pct(f.rate)} (n=${f.n})`);
  if (top.length) console.log(`  famílias medidas: ${top.join(" · ")}`);
  console.log("");

  if (r.sinais < 20) {
    console.log(`❌ ${nome}: sinais insuficientes (${r.sinais})`);
    falhas++;
  }
}

/* o plano MEDIDO no CSV precisa chegar ao texto do veredito (não ficar só na tela) */
{
  const r = runRealBacktest(parseCandlesCsv(fs.readFileSync(ARQUIVOS[1][0], "utf8")).candles, {
    janela: 40,
    maxJanelas: 1500,
  });
  const p = r.plano["30s"];
  if (!p) {
    console.log("❌ plano real ausente para 30s (AAPL)");
    falhas++;
  } else {
    const op = planoDeOperacao(
      "COMPRA",
      "30s",
      undefined,
      { modo: "alvo", stopAtr: p.stopAtr, alvoAtr: p.alvoAtr, rr: p.rr, alvoTaxa: p.taxa, stopOut: p.stopOut, expR: p.expR, n: r.acerto["30s"].n },
    );
    const ok =
      !!op &&
      op.resumo.includes("SEUS dados reais") &&
      Math.abs(op.stopAtr - p.stopAtr) < 1e-9 &&
      Math.abs(op.rr - p.rr) < 1e-9;
    console.log(`— PLANO REAL NO VEREDITO — ${ok ? "✅" : "❌"} ${op ? op.resumo : "sem plano"}`);
    if (!ok) falhas++;
  }
}

console.log("— CONSOLIDADO (3 mercados reais somados) —");
for (const dur of ["30s", "1m", "5m"]) {
  const c = consolidado[dur];
  if (!c || !c.n) continue;
  console.log(`  ${dur.padEnd(4)}: ${c.hits}/${c.n} = ${pct(c.hits / c.n)}`);
}
if (falhas) {
  console.log(`\n❌ BACKTEST REAL REPROVADO (${falhas} falha(s))`);
  process.exit(1);
}
console.log("\n✅ BACKTEST REAL PASSOU (pipeline lê CSV real e mede o motor)");
