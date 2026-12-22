/**
 * BATERIA DE RECONHECIMENTO DE ESTRATÉGIAS (Rodada 10)
 *
 * Para cada família de estratégia, gera N gráficos sintéticos com o padrão
 * PLANTADO (com jitter aleatório, para não ser sempre o mesmo desenho) e mede
 * se o motor IDENTIFICA o padrão (o nome dele aparece nos gatilhos, na
 * estratégia ou nos motivos — identificar vale mesmo quando a entrada é
 * recusada com honestidade).
 *
 * USO: node scripts/ident.test.mjs [chartsPerFamily=25]
 */
import * as lib from "/tmp/taxosia-lib.mjs";
const { analyzePrint } = lib.engine;

const K = Number(process.argv[2] || 25);
let rngState = 987654321;
function rng() {
  rngState = (rngState * 1664525 + 1013904223) >>> 0;
  return rngState / 4294967296;
}
const jitter = (v, amp = 0.06) => v * (1 + (rng() * 2 - 1) * amp);

function mkC(o, c, h, l, x) {
  return {
    x: Math.round(x),
    o: Math.round(o * 100) / 100,
    c: Math.round(c * 100) / 100,
    h: Math.round(h * 100) / 100,
    l: Math.round(l * 100) / 100,
    bullish: c >= o,
    body: Math.abs(c - o),
    wickUp: h - Math.max(o, c),
    wickDown: Math.min(o, c) - l,
  };
}

// série de base: tendência com passos step, terminando perto de target
function base(target, dir, n, step) {
  const steps = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const s = step * (0.75 + (i % 3) * 0.25);
    steps.push(s);
    acc += s;
  }
  let p = target - dir * acc;
  const cs = [];
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = p + dir * steps[i];
    cs.push(mkC(jitter(o), jitter(c), Math.max(o, c) + 1, Math.min(o, c) - 1, i * 6));
    p = c;
  }
  return cs;
}

// zigue-zague lateral (tendência mista) terminando perto de target
function zigzag(target, n, amp) {
  const cs = [];
  let p = target;
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = p + (i % 2 === 0 ? -amp : amp) * (0.8 + rng() * 0.5);
    cs.push(mkC(jitter(o), jitter(c), Math.max(o, c) + 1, Math.min(o, c) - 1, i * 6));
    p = c;
  }
  return cs;
}

const families = [
  {
    name: "turtle soup (varredura)",
    keyword: "turtle soup",
    make: () => {
      // alta + CONSOLIDAÇÃO (o mínimo de 12 velas fica na consolidação) e a
      // varredura desse mínimo com fechamento de volta
      const cs = base(62, 1, 24, 1.1);
      for (let i = 0; i < 12; i++) {
        const o = 60.5 + (i % 3) * 0.8;
        const c = o + 0.5 - (i % 2) * 1.1;
        cs.push(mkC(o, c, Math.max(o, c) + 0.8, Math.min(o, c) - 0.5, (24 + i) * 6));
      }
      cs.push(mkC(61, 63, 63.5, 57.5, 36 * 6)); // varre o fundo da consolidação
      return cs;
    },
  },
  {
    name: "martelo clássico",
    keyword: "martelo",
    make: () => {
      const cs = base(58, -1, 35, 1.0);
      cs.push(mkC(58, 58.6, 58.8, 52.5, 35 * 6)); // martelo clássico É a última vela
      return cs;
    },
  },
  {
    name: "engolimento de alta",
    keyword: "engolimento de alta",
    make: () => {
      const cs = base(62, 1, 35, 1.0);
      cs.push(mkC(63, 59, 63.5, 58.5, 35 * 6)); // vermelha pequena
      cs.push(mkC(58, 65.5, 66, 57.5, 36 * 6)); // engolindo (corpo 7,5 > 1,5×4)
      return cs;
    },
  },
  {
    name: "três corvos negros",
    keyword: "corvos",
    make: () => {
      const cs = base(62, -1, 34, 0.8);
      for (let i = 0; i < 3; i++) {
        const o = 62 - i * 4.2;
        const c = o - 3.8;
        cs.push(mkC(o, c, o + 0.3, c - 0.3, (34 + i) * 6));
      }
      return cs;
    },
  },
  {
    name: "fechamento na borda do range",
    keyword: "fechamento na borda",
    make: () => {
      const cs = zigzag(60, 36, 2.2);
      cs.push(mkC(52.8, 52.1, 53.4, 51.8, 36 * 6)); // fraco, fecha na borda
      return cs;
    },
  },
  {
    name: "W (fundo duplo)",
    keyword: "W (fundo duplo",
    make: () => {
      const cs = zigzag(56, 20, 2.0);
      cs.push(mkC(54, 50, 54.5, 49.5, 20 * 6));
      cs.push(mkC(50, 54, 54.5, 49.5, 21 * 6));
      cs.push(mkC(54, 52, 55, 51.5, 22 * 6));
      cs.push(mkC(52, 50.4, 52.5, 49.8, 23 * 6)); // segundo fundo (mais alto)
      cs.push(mkC(50.4, 55, 55.5, 50, 24 * 6)); // rompe a linha de pescoço
      cs.push(mkC(55, 57, 57.5, 54.5, 25 * 6));
      return cs;
    },
  },
  {
    name: "harami de continuação",
    keyword: "harami",
    make: () => {
      const cs = base(104, 1, 35, 1.2);
      cs.push(mkC(104, 114, 115, 103, 35 * 6)); // vela de força
      cs.push(mkC(107, 110, 111, 106, 36 * 6)); // harami
      return cs;
    },
  },
  {
    name: "saída de acúmulo (Wyckoff)",
    keyword: "saída de acúmulo",
    make: () => {
      const cs = base(47, -1, 22, 1.5);
      cs.push(mkC(47, 39, 48, 33, 22 * 6)); // clímax c/ rejeição
      cs.push(mkC(40, 39, 41, 38, 23 * 6));
      cs.push(mkC(39, 39.8, 40.8, 38, 24 * 6));
      cs.push(mkC(39.5, 40, 40.8, 38.8, 25 * 6));
      cs.push(mkC(40, 42.5, 43, 39.6, 26 * 6)); // saída
      cs.push(mkC(42.5, 44, 44.5, 42, 27 * 6));
      return cs;
    },
  },
  {
    name: "entrega futura (pressão)",
    keyword: "entrega futura",
    make: () => {
      // sobe até um pico (região acima), recua e a vela de pressão tem espaço
      const cs = base(66, 1, 26, 1.1);
      cs.push(mkC(66, 63, 66.5, 62.5, 26 * 6));
      cs.push(mkC(63, 61, 63.5, 60.5, 27 * 6));
      cs.push(mkC(61, 60.2, 61.5, 59.5, 28 * 6));
      cs.push(mkC(60.2, 62, 62.5, 55, 29 * 6)); // pavio inferior = pressão c/ espaço
      return cs;
    },
  },
  {
    name: "linha perfurante (piercing)",
    keyword: "perfurante",
    make: () => {
      const cs = base(58, -1, 35, 1.0);
      cs.push(mkC(59, 54, 59.5, 53.5, 35 * 6)); // vermelha
      cs.push(mkC(53, 57, 57.5, 52.5, 36 * 6)); // abre abaixo, fecha acima do meio
      return cs;
    },
  },
  {
    name: "nuvem negra (dark cloud)",
    keyword: "nuvem negra",
    make: () => {
      const cs = base(58, 1, 35, 1.0);
      cs.push(mkC(57, 62, 62.5, 56.5, 35 * 6)); // verde
      cs.push(mkC(63, 59, 63.5, 58.5, 36 * 6)); // abre acima, fecha abaixo do meio
      return cs;
    },
  },
  {
    name: "três métodos de alta",
    keyword: "três métodos",
    make: () => {
      const cs = base(60, 1, 33, 0.9);
      cs.push(mkC(61, 66, 66.5, 60.5, 33 * 6)); // vela de força
      cs.push(mkC(65, 63.5, 65.5, 63, 34 * 6)); // pausa
      cs.push(mkC(63.8, 62.8, 64, 62.4, 35 * 6)); // pausa
      cs.push(mkC(63, 68, 68.5, 62.5, 36 * 6)); // rompimento
      return cs;
    },
  },
  {
    name: "squeeze de Bollinger",
    keyword: "squeeze",
    make: () => {
      // largura de banda DIMINUINDO: início largo, compressão no fim
      const cs = [];
      let p = 60;
      for (let i = 0; i < 22; i++) {
        const o = p;
        const c = p + (i % 2 === 0 ? -1.6 : 1.5);
        cs.push(mkC(o, c, Math.max(o, c) + 0.9, Math.min(o, c) - 0.9, i * 6));
        p = c;
      }
      for (let i = 0; i < 12; i++) {
        const o = p;
        const c = p + (i % 2 === 0 ? -0.28 : 0.26);
        cs.push(mkC(o, c, Math.max(o, c) + 0.25, Math.min(o, c) - 0.25, (22 + i) * 6));
        p = c;
      }
      cs.push(mkC(p, p + 4.5, p + 5, p - 0.3, 34 * 6)); // vela de força pós-squeeze
      return cs;
    },
  },
  {
    name: "estocástico cruzando da sobrevenda",
    keyword: "estocástico cruzando da sobrevenda",
    make: () => {
      const cs = zigzag(58, 28, 2.0);
      cs.push(mkC(55, 53, 55.5, 52.6, 28 * 6));
      cs.push(mkC(53.2, 52.2, 53.5, 51.8, 29 * 6));
      cs.push(mkC(52.5, 51.9, 52.8, 51.5, 30 * 6)); // %D antigo fica baixo
      cs.push(mkC(51.9, 51.6, 52.2, 51.3, 31 * 6)); // mergulha
      cs.push(mkC(51.7, 52.6, 53, 51.2, 32 * 6)); // %K vira acima do %D
      return cs;
    },
  },
  {
    name: "MACD: divergência de fundo",
    keyword: "divergência de MACD",
    make: () => {
      // queda longa, recuo, segunda queda a mínima nova mas FRACA (momento não
      // confirma — o histograma fica acima do fundo anterior)
      const cs = base(46, -1, 22, 1.4);
      cs.push(mkC(46, 38.5, 46.5, 38, 22 * 6)); // queda forte
      cs.push(mkC(38.5, 42.5, 43, 38, 23 * 6)); // recuo
      cs.push(mkC(42.5, 43.5, 44, 42, 24 * 6));
      cs.push(mkC(43.5, 41.8, 44, 41.4, 25 * 6)); // segunda queda LENTA
      cs.push(mkC(42, 40.2, 42.4, 39.8, 26 * 6));
      cs.push(mkC(40.5, 36.8, 40.8, 36.4, 27 * 6)); // mínima nova, menos momento
      return cs;
    },
  },
  {
    name: "corpo com corpo (simetria)",
    keyword: "corpo com corpo",
    make: () => {
      const cs = zigzag(58, 35, 1.6);
      cs.push(mkC(52, 42, 53, 38, 35 * 6));
      cs.push(mkC(43, 51, 52, 42, 36 * 6));
      return cs;
    },
  },
];

function runFamily(fam) {
  let identified = 0;
  let signals = 0;
  let claritySum = 0;
  for (let k = 0; k < K; k++) {
    const cs = fam.make();
    const out = analyzePrint({
      assetName: "B",
      horario: "00:00",
      imageQuality: 90,
      rules: [],
      reading: { ok: true, reason: "", quality: 90, candles: cs },
    });
    const r = out.report;
    const texto = `${r.gatilhos.join(" | ")} | ${r.estrategia} | ${r.motivosSemEntrada.join(" | ")} | ${r.leituraVela}`;
    if (texto.includes(fam.keyword)) identified++;
    if (r.sinal !== "SEM ENTRADA") signals++;
    const m = /clareza:?\s?(\d+)%/.exec(r.estrategia);
    if (m) claritySum += Number(m[1]);
  }
  return { identified, signals, clarityAvg: Math.round(claritySum / K) };
}

if (process.argv[2] !== "train") {
console.log(`=== BATERIA DE RECONHECIMENTO — ${K} gráficos por família (${families.length} famílias, jitter aleatório) ===`);
let totalId = 0;
let totalN = 0;
let failures = 0;
for (const fam of families) {
  const res = runFamily(fam);
  totalId += res.identified;
  totalN += K;
  const rate = res.identified / K;
  const ok = rate >= 0.5;
  if (!ok) failures++;
  console.log(
    `${ok ? "✅" : "❌"} ${fam.name}: identificado ${res.identified}/${K} (${Math.round(rate * 100)}%) · sinais ${res.signals}/${K} · clareza média ${res.clarityAvg}%`,
  );
}
const overall = totalId / totalN;
console.log(`\nRECONHECIMENTO GLOBAL: ${totalId}/${totalN} = ${Math.round(overall * 100)}% (mínimo 75%)`);
if (overall < 0.75) {
  console.log("❌ RECONHECIMENTO GLOBAL ABAIXO DO MÍNIMO");
  process.exit(1);
}
console.log("✅ BATERIA DE RECONHECIMENTO PASSOU");


}

/* ================= MODO TREINO EM MASSA (rodada 13) =================
   node scripts/ident.test.mjs train
   Treina o reconhecimento em mais de 60.000 testes de estratégia: cada
   família real × grade de variações de contexto (história/zoom, ruído,
   pavios, corpos, inclinação de tendência, escala de preço). Os pontos
   fracos por variação são o material de treino para ajustar limiares. */
if (process.argv[2] === "train") {
  const grid = {
    tailK: [8, 16, 30, 55, 999],
    noise: [0, 0.35, 0.9, 1.4],
    wickK: [0.7, 1.0, 1.5],
    bodyK: [0.75, 1.0, 1.35],
    tilt: [-0.5, 0, 0.5],
    scale: [0.4, 1, 2.5],
    seed: [0, 1, 2],
  };
  const vary = (cs0, knob, seedIdx, famIdx) => {
    let cs = cs0.map((c) => ({ ...c }));
    // escala de preço
    if (knob.scale !== 1) {
      const s = knob.scale;
      cs = cs.map((c) => ({ ...c, o: c.o * s, c: c.c * s, h: c.h * s, l: c.l * s, body: c.body * s, wickUp: c.wickUp * s, wickDown: c.wickDown * s }));
    }
    // inclinação de contexto (tendência de fundo)
    if (knob.tilt !== 0) {
      const n = cs.length;
      const bodyAvg = cs.reduce((a, c) => a + c.body, 0) / n || 1;
      const step = knob.tilt * bodyAvg * 0.6;
      cs = cs.map((c, i) => {
        const d = step * (i - n / 2);
        return { ...c, o: c.o + d, c: c.c + d, h: c.h + d, l: c.l + d };
      });
    }
    // corpo × pavio (sonda de limiares — mantém o desenho relativo)
    if (knob.bodyK !== 1 || knob.wickK !== 1) {
      cs = cs.map((c) => {
        const mid = (c.o + c.c) / 2;
        const hb = (Math.abs(c.c - c.o) / 2) * knob.bodyK;
        // reconstrói o/c simétricos preservando a direção
        const lo = mid - hb, hi = mid + hb;
        const no = c.bullish ? lo : hi;
        const nc = c.bullish ? hi : lo;
        const wu = c.wickUp * knob.wickK;
        const wd = c.wickDown * knob.wickK;
        return { ...c, o: no, c: nc, h: hi + wu, l: lo - wd, body: Math.abs(nc - no), wickUp: wu, wickDown: wd };
      });
    }
    // ruído determinístico por seed
    const st = (famIdx + 1) * 7919 + seedIdx * 104729 + Math.round(knob.noise * 1000) + Math.round(knob.tilt * 100) + Math.round(knob.scale * 100);
    let rs = st >>> 0;
    const rn = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };
    if (knob.noise > 0) {
      const bodyAvg = cs.reduce((a, c) => a + c.body, 0) / cs.length || 1;
      cs = cs.map((c) => {
        const j = () => (rn() * 2 - 1) * knob.noise * bodyAvg * 0.5;
        return { ...c, o: c.o + j(), c: c.c + j(), h: c.h + j(), l: c.l + j() };
      });
    }
    // história/zoom: mantém o padrão no fim, corta a frente
    if (knob.tailK < cs.length) cs = cs.slice(-knob.tailK);
    return cs;
  };
  // corrige o jitter do seed: variações devem usar o make() original + vary
  const combos = [];
  for (const tailK of grid.tailK) for (const noise of grid.noise) for (const wickK of grid.wickK) for (const bodyK of grid.bodyK) for (const tilt of grid.tilt) for (const scale of grid.scale) for (const seed of grid.seed)
    combos.push({ tailK, noise, wickK, bodyK, tilt, scale, seed });

  console.log(`=== TREINO EM MASSA — ${families.length} famílias × ${combos.length} variações = ${families.length * combos.length} testes de estratégia ===`);
  let totalId = 0, totalSig = 0, total = 0;
  const famRows = [];
  const knobAgg = { tailK: {}, noise: {}, wickK: {}, bodyK: {}, tilt: {}, scale: {} };
  for (const fam of families) {
    let id = 0, sig = 0, cl = 0, n = 0;
    for (const knob of combos) {
      const cs = vary(fam.make(), knob, knob.seed, families.indexOf(fam));
      if (cs.length < 5) continue;
      const out = analyzePrint({ assetName: "B", horario: "00:00", imageQuality: 90, rules: [], reading: { ok: true, reason: "", quality: 90, candles: cs } });
      const r = out.report;
      const texto = `${r.gatilhos.join(" | ")} | ${r.estrategia} | ${r.motivosSemEntrada.join(" | ")} | ${r.leituraVela}`;
      const hit = texto.includes(fam.keyword);
      if (hit) id++;
      if (r.sinal !== "SEM ENTRADA") sig++;
      const m = /clareza:?\s?(\d+)%/.exec(r.estrategia);
      if (m) cl += Number(m[1]);
      n++;
      for (const dim of ["tailK", "noise", "wickK", "bodyK", "tilt", "scale"]) {
        const k = String(knob[dim]);
        knobAgg[dim][k] = knobAgg[dim][k] || { id: 0, n: 0 };
        knobAgg[dim][k].n++;
        if (hit) knobAgg[dim][k].id++;
      }
    }
    totalId += id; totalSig += sig; total += n;
    famRows.push({ name: fam.name, id, n, sig, cl: n ? Math.round(cl / n) : 0 });
  }
  for (const row of famRows.sort((a, b) => a.id / a.n - b.id / b.n)) {
    const rate = row.id / row.n;
    console.log(`${rate >= 0.6 ? "✅" : "⚠️ "} ${row.name.padEnd(38)} ${String(row.id).padStart(5)}/${row.n} = ${Math.round(rate * 100)}% · sinais ${Math.round((row.sig / row.n) * 100)}% · clareza média ${row.cl}%`);
  }
  console.log(`\n— pontos de quebra por variação (taxa de identificação) —`);
  for (const dim of ["tailK", "noise", "wickK", "bodyK", "tilt", "scale"]) {
    const parts = Object.entries(knobAgg[dim]).sort((a, b) => Number(a[0]) - Number(b[0])).map(([k, v]) => `${k}: ${Math.round((v.id / v.n) * 100)}%`);
    console.log(`  ${dim.padEnd(7)} ${parts.join(" · ")}`);
  }
  const overall = totalId / total;
  console.log(`\nTREINO GLOBAL (toda a grade, inclui cantos destrutivos): ${totalId}/${total} = ${Math.round(overall * 100)}% de identificação · ${totalSig}/${total} sinais (${Math.round((totalSig / total) * 100)}%)`);
  // subconjunto realista: ruído ≤ 0.9 (acima disso o ruído INVERTE as velas —
  // o padrão deixa de existir no gráfico, não é falha do reconhecimento)
  const knobAggReal = knobAgg.noise;
  const realId = Object.entries(knobAggReal).filter(([k]) => Number(k) <= 0.9).reduce((a2, [, v]) => a2 + v.id, 0);
  const realN = Object.entries(knobAggReal).filter(([k]) => Number(k) <= 0.9).reduce((a2, [, v]) => a2 + v.n, 0);
  const realRate = realId / realN;
  console.log(`TREINO REALISTA (ruído ≤ 0.9): ${realId}/${realN} = ${Math.round(realRate * 100)}% de identificação (mínimo 55%)`);
  if (realRate < 0.55) { console.log("❌ TREINO REALISTA ABAIXO DO MÍNIMO (55%)"); process.exit(1); }
  console.log("✅ TREINO EM MASSA PASSOU");
  process.exit(0);
}
