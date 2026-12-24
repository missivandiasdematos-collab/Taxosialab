/**
 * CAMPANHA DE SIMULAÇÃO DE OPERAÇÕES (rodada 15)
 *
 * "Com todas as operações que eu fiz, simular operações e gráficos para
 * deixar o motor e o site cada vez mais inteligente."
 *
 * Cria diários sintéticos que REPRODUZEM o perfil de uso real descrito
 * pelo usuário (1min assertivo, 5min consistente, 30s mais recente) e roda
 * milhares de operações simuladas (gráficos com desfecho real à frente,
 * 25% dos padrões falham como no mercado) para medir o motor ONDE ELE
 * REALMENTE OPERA e derivar regras por família + duração.
 *
 * USO: node scripts/simulate-ops.mjs [totalPerProfile=3000]
 */
import { simulator } from "/tmp/taxosia-lib.mjs";

const N = Number(process.argv[2] || 3000);

// famílias de gatilho que o motor produz de verdade (com os nomes reais)
const GAT = {
  martelo: "martelo (rejeição de fundo)",
  engAlta: "engolimento de alta",
  varredura: "varredura de liquidez com retorno (turtle soup)",
  comando: "vela de comando de alta",
  borda: "fechamento na borda do range",
  corpo: "corpo com corpo (simetria)",
};

// diário 1: usuário "1min assertivo" (o perfil que ele descreveu primeiro)
const j1m = [];
let id = 0;
const add = (arr, sinal, nota, outcome, gat, dur) =>
  arr.push({ id: `j${id++}`, timestamp: id, assetName: "SIM", sinal, nota, outcome, note: "", gatilhos: [gat], duracao: dur });
for (let i = 0; i < 16; i++) add(j1m, "COMPRA", 84 + (i % 5), i % 5 === 0 ? "LOSS" : "WIN", [GAT.martelo, GAT.engAlta, GAT.varredura, GAT.comando][i % 4], "1m");
for (let i = 0; i < 6; i++) add(j1m, "VENDA", 86, i % 3 === 0 ? "LOSS" : "WIN", GAT.borda, "1m");

// diário 2: usuário "5min consistente" (acerta, mas pouco volume)
const j5m = [];
for (let i = 0; i < 10; i++) add(j5m, "VENDA", 88, i % 6 === 0 ? "LOSS" : "WIN", [GAT.comando, GAT.corpo][i % 2], "5m");
for (let i = 0; i < 4; i++) add(j5m, "COMPRA", 90, "WIN", GAT.martelo, "5m");

// diário 3: usuário "30s recente" (novo, ainda irregular)
const j30 = [];
for (let i = 0; i < 6; i++) add(j30, "COMPRA", 74, i % 2 === 0 ? "WIN" : "LOSS", GAT.engAlta, "30s");
for (let i = 0; i < 3; i++) add(j30, "VENDA", 72, i % 2 === 0 ? "WIN" : "LOSS", GAT.borda, "30s");

const perfis = [
  { nome: "1min assertivo (16+6 marcas)", journal: j1m },
  { nome: "5min consistente (10+4 marcas)", journal: j5m },
  { nome: "30s recente (6+3 marcas)", journal: j30 },
];

let totalGeral = 0;
let sinaisGeral = 0;
const acertoGeral = { "30s": { n: 0, wins: 0 }, "1m": { n: 0, wins: 0 }, "5m": { n: 0, wins: 0 } };
let regrasTotal = 0;

console.log(`=== SIMULAÇÃO DE OPERAÇÕES — ${N} por perfil × ${perfis.length} perfis = ${N * perfis.length} operações simuladas ===\n`);
for (const p of perfis) {
  const t0 = Date.now();
  const res = simulator.simulateOperations(p.journal, { total: N, seed: 1000 + totalGeral });
  totalGeral += res.total;
  sinaisGeral += res.signals;
  regrasTotal += res.rules.length;
  for (const d of ["30s", "1m", "5m"]) {
    acertoGeral[d].n += res.acerto[d].n;
    acertoGeral[d].wins += res.acerto[d].wins;
  }
  console.log(`— perfil: ${p.nome}`);
  console.log(`  ${res.total} simuladas · ${res.signals} sinais · ${Date.now() - t0}ms`);
  console.log(
    `  acerto: 30s ${Math.round(res.acerto["30s"].rate * 100)}% (${res.acerto["30s"].n}) · 1m ${Math.round(res.acerto["1m"].rate * 100)}% (${res.acerto["1m"].n}) · 5m ${Math.round(res.acerto["5m"].rate * 100)}% (${res.acerto["5m"].n})`,
  );
  for (const pr of res.porPerfil.slice(0, 4)) {
    console.log(`  ${pr.family.padEnd(26)} ${String(pr.duracao).padEnd(6)} ${String(pr.wins).padStart(4)}/${String(pr.n).padEnd(4)} = ${Math.round(pr.rate * 100)}%`);
  }
  const refs = res.rules.filter((r) => r.delta > 0).length;
  const descs = res.rules.filter((r) => r.delta < 0).length;
  console.log(`  regras derivadas: ${res.rules.length} (${refs} reforço / ${descs} desconto)\n`);
}

console.log(`=== CONSOLIDADO — ${totalGeral} operações simuladas · ${sinaisGeral} sinais ===`);
for (const d of ["30s", "1m", "5m"]) {
  const a = acertoGeral[d];
  console.log(`${d}: ${a.wins}/${a.n} = ${a.n ? Math.round((a.wins / a.n) * 100) : 0}%`);
}
console.log(`regras simuladas no total: ${regrasTotal}`);
const geral = (acertoGeral["30s"].wins + acertoGeral["1m"].wins + acertoGeral["5m"].wins) /
  Math.max(1, acertoGeral["30s"].n + acertoGeral["1m"].n + acertoGeral["5m"].n);
console.log(`ACERTO GLOBAL NAS SIMULAÇÕES: ${Math.round(geral * 100)}% (mínimo 62%)`);
if (geral < 0.62) {
  console.log("❌ SIMULAÇÃO ABAIXO DO MÍNIMO");
  process.exit(1);
}
console.log("✅ SIMULAÇÃO PASSOU");
