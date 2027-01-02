/* ============================================================
   BATERIA DE ESTADO E ARMAZENAMENTO (rodada 24)

   O que ela garante, sem navegador:
   1. localStorage bloqueado, cheio ou com JSON corrompido NÃO derruba o app;
   2. dado antigo no formato esperado continua sendo lido;
   3. a gravação em degraus (histórico) cabe no navegador perdendo o mínimo;
   4. a leitura do CSV identifica o timeframe do arquivo (M1/H1/D1);
   5. as etapas do pipeline correspondem a operações reais do fluxo.

   USO: npm run test:state
   ============================================================ */
import * as lib from "/tmp/taxosia-lib.mjs";

const { storage, realtest, analysis } = lib;

let pass = 0;
let total = 0;
const check = (nome, cond, extra = "") => {
  total++;
  if (cond) pass++;
  console.log(`${cond ? "✅" : "❌"} ${nome}${extra ? ` · ${extra}` : ""}`);
};

/* ---------- localStorage de mentira, com modos de falha ---------- */
function fakeStorage(modo = "ok") {
  const mapa = new Map();
  return {
    mapa,
    getItem: (k) => {
      if (modo === "bloqueado") throw new Error("SecurityError");
      return mapa.has(k) ? mapa.get(k) : null;
    },
    setItem: (k, v) => {
      if (modo === "bloqueado") throw new Error("SecurityError");
      if (modo === "cheio" && String(v).length > 900) {
        const e = new Error("QuotaExceededError");
        e.name = "QuotaExceededError";
        throw e;
      }
      mapa.set(k, String(v));
    },
    removeItem: (k) => {
      if (modo === "bloqueado") throw new Error("SecurityError");
      mapa.delete(k);
    },
  };
}
const instalar = (mock) => {
  globalThis.localStorage = mock;
};

console.log("=== ARMAZENAMENTO: bloqueado / corrompido / cheio ===");
{
  // 1. navegador bloqueado: ler e gravar não podem lançar
  instalar(fakeStorage("bloqueado"));
  let lancou = false;
  try {
    storage.lerTexto("x");
    storage.gravarTexto("x", "1");
  } catch {
    lancou = true;
  }
  check("bloqueado não lança exceção", !lancou);
  check("armazenamento() devolve null quando bloqueado", storage.armazenamento() === null);
  check("leitura volta da memória da sessão", storage.lerTexto("x") === "1");
  check("armazenamentoDisponivel() = false", storage.armazenamentoDisponivel() === false);
  let apagouSemErro = true;
  try {
    storage.apagarChave("x");
  } catch {
    apagouSemErro = false;
  }
  check("apagar chave bloqueada não lança", apagouSemErro && storage.lerTexto("x") === null);
}
{
  // 2. conteúdo corrompido: devolve o padrão, sem lançar
  instalar(fakeStorage("ok"));
  localStorage.setItem("taxosia:journal", "{isso não é json");
  const v = storage.lerJson("taxosia:journal", storage.ehArray, ["padrao"]);
  check("JSON quebrado → valor padrão", Array.isArray(v) && v[0] === "padrao");
  localStorage.setItem("taxosia:rules", JSON.stringify({ a: 1 }));
  const r = storage.lerJson("taxosia:rules", storage.ehArray, []);
  check("formato inesperado → valor padrão", Array.isArray(r) && r.length === 0);
}
{
  // 3. dado antigo válido continua valendo (sem migração)
  instalar(fakeStorage("ok"));
  const antigo = [
    {
      id: "abc",
      timestamp: 1,
      assetName: "Bitcoin",
      sinal: "COMPRA",
      nota: 80,
      outcome: "WIN",
      gatilhos: ["martelo"],
      duracao: "1m",
    },
  ];
  localStorage.setItem("taxosia:journal", JSON.stringify(antigo));
  const lido = storage.lerJson("taxosia:journal", storage.ehArray, []).filter(storage.pareceEntradaDiario);
  check("registro antigo do diário é aceito", lido.length === 1 && lido[0].id === "abc");
  check("registro inválido é descartado", !storage.pareceEntradaDiario({ id: 1, nota: "x" }));
}
{
  // 4. cota estourada: gravação em degraus perde miniatura antes de perder registro
  instalar(fakeStorage("cheio"));
  const historico = Array.from({ length: 12 }, (_, i) => ({
    id: `r${i}`,
    assetName: "BTC",
    timestamp: Date.now(),
    thumbnail: "x".repeat(120),
    metrics: {},
    report: null,
  }));
  const out = storage.gravarComFaxina("taxosia:history", historico, (atual, tentativa) => {
    if (tentativa === 1) return atual.map((r) => ({ ...r, thumbnail: "" }));
    if (tentativa === 2) return atual.slice(0, 6);
    return null;
  });
  const salvo = JSON.parse(localStorage.getItem("taxosia:history") ?? "[]");
  check("cota cheia: histórico ainda foi gravado", out.caberNoNavegador === true && salvo.length > 0);
  check(
    "cota cheia: degradou na ordem certa (tira miniatura, depois corta)",
    out.tentativas >= 2 && salvo.every((r) => r.thumbnail === ""),
    `${out.tentativas} tentativa(s), ${salvo.length} registro(s)`,
  );
  check("cota cheia não perde o registro mais novo", salvo[0]?.id === "r0");
}

console.log("\n=== CSV: timeframe do arquivo (não confundir com duração) ===");
{
  const linhas = ["time,open,high,low,close"];
  let t = Date.UTC(2024, 0, 1);
  for (let i = 0; i < 240; i++) {
    const iso = new Date(t).toISOString().slice(0, 16).replace("T", " ");
    linhas.push(`${iso},100,101,99,100.5`);
    t += 60_000; // M1
  }
  const m1 = realtest.parseCandlesCsv(linhas.join("\n"));
  check("CSV M1 identificado", m1.timeframeLabel === "M1", `${m1.timeframeSec}s`);
  const h1Linhas = ["time,open,high,low,close"];
  let t2 = Date.UTC(2024, 0, 1);
  for (let i = 0; i < 120; i++) {
    h1Linhas.push(`${new Date(t2).toISOString().slice(0, 16).replace("T", " ")},100,101,99,100.5`);
    t2 += 3_600_000; // H1
  }
  const h1 = realtest.parseCandlesCsv(h1Linhas.join("\n"));
  check("CSV H1 identificado", h1.timeframeLabel === "H1", h1.timeframeLabel);
  check("medianaIntervalo é robusta a buraco", realtest.medianaIntervalo([
    { t: 0 }, { t: 60_000 }, { t: 120_000 }, { t: 600_000 }, { t: 660_000 },
    { t: 720_000 }, { t: 780_000 }, { t: 840_000 }, { t: 900_000 }, { t: 960_000 },
    { t: 1_020_000 },
  ]) === 60);
  check("rótulos conhecidos", realtest.timeframeLabel(60) === "M1" && realtest.timeframeLabel(3600) === "H1" && realtest.timeframeLabel(86400) === "D1");
}

console.log("\n=== PIPELINE: etapas = operações reais ===");
{
  const etapas = analysis.PIPELINE_STEPS;
  check("5 etapas (sem etapa inventada para preencher tempo)", etapas.length === 5, `${etapas.length}`);
  const ids = etapas.map((e) => e.id);
  check(
    "ordem real: carregar → extrair → conferir → analisar → registrar",
    ids.join(">") === "carregar>extrair>conferir>analisar>registrar",
    ids.join(" > "),
  );
  check(
    "nenhuma etapa promete o que o motor não faz (ex.: timeframe do print)",
    !etapas.some((e) => /timeframe/i.test(e.label) || /timeframe/i.test(e.hint)),
  );
  check(
    "toda etapa tem rótulo e explicação",
    etapas.every((e) => e.label.length > 3 && e.hint.length > 3),
  );
}

console.log(`\n${pass}/${total} verificações passaram.`);
if (pass !== total) {
  console.log("❌ BATERIA DE ESTADO REPROVADA");
  process.exit(1);
}
console.log("✅ BATERIA DE ESTADO PASSOU");
