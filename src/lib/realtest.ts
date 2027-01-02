/* ============================================================
   BACKTEST COM DADOS REAIS — importa candles de um CSV do usuário
   (TradingView, MT4/MT5, Binance, planilha…) e mede o motor de
   verdade: acerto por duração, recusa e o plano (stop × alvo).

   Nada aqui inventa número: cada janela do CSV vira uma leitura
   para o motor e o desfecho é lido nos candles seguintes do
   MESMO arquivo. Horizonte = duração da operação em candles
   (30s → 3 · 1m → 5 · 5m → 10), igual ao backtest sintético.
   ============================================================ */

import { analyzePrint, type DuracaoOp, type JarvisReport } from "./engine";
import type { ChartReading } from "./chart";

/* ------------------------------------------------------------
   CSV → candles
   ------------------------------------------------------------ */

export interface RealCandle {
  /** timestamp em ms */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
}

export interface ParsedCsv {
  candles: RealCandle[];
  /** formato detectado (para o usuário saber o que foi lido) */
  formato: string;
  /** linhas ignoradas (cabeçalho extra, inválidas, etc.) */
  ignoradas: number;
  /** quantidade de colunas reconhecidas */
  colunas: string;
  /** intervalo entre candles em segundos (0 = sem data no arquivo) */
  timeframeSec: number;
  /** rótulo curto do intervalo: M1, M5, H1, D1… (— = não identificado) */
  timeframeLabel: string;
  erro?: string;
}

/** rótulo do intervalo a partir dos segundos entre candles */
export function timeframeLabel(segundos: number): string {
  if (!segundos || !Number.isFinite(segundos)) return "—";
  const s = Math.round(segundos);
  if (s % 86400 === 0) return s === 86400 ? "D1" : `D${s / 86400}`;
  if (s % 3600 === 0) return s === 3600 ? "H1" : `H${s / 3600}`;
  if (s % 60 === 0) return s === 60 ? "M1" : `M${s / 60}`;
  return `${s}s`;
}

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** aceita "1.234,56", "1234.56", "1234,56" (vírgula decimal em CSV com ';') */
function num(raw: string, decimalComma: boolean): number {
  let s = raw.trim().replace(/["']/g, "").replace(/\s/g, "");
  if (!s) return NaN;
  if (decimalComma) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",") && s.includes(".")) {
    s = s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
}

/** datas: ISO, "YYYY-MM-DD HH:mm", "DD/MM/YYYY HH:mm", "DD.MM.YYYY HH:mm" */
function parseTime(raw: string, extra?: string): number {
  const s = `${raw} ${extra ?? ""}`.trim().replace(/["']/g, "");
  if (!s) return NaN;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (iso) {
    const [, y, mo, d, hh = "0", mm = "0", ss = "0"] = iso;
    return Date.UTC(+y, +mo - 1, +d, +hh, +mm, +ss);
  }
  const br = /^(\d{1,2})[./](\d{1,2})[./](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (br) {
    const [, d, mo, yRaw, hh = "0", mm = "0", ss = "0"] = br;
    const y = yRaw.length === 2 ? 2000 + Number(yRaw) : Number(yRaw);
    return Date.UTC(y, +mo - 1, +d, +hh, +mm, +ss);
  }
  const epoch = Number(s);
  if (Number.isFinite(epoch) && epoch > 1e9) {
    // segundos ou milissegundos
    return epoch > 1e12 ? epoch : epoch * 1000;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : NaN;
}

/** mediana do intervalo entre candles, em segundos (0 se não houver tempo) */
export function medianaIntervalo(candles: RealCandle[]): number {
  if (candles.length < 10) return 0;
  const diffs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const d = (candles[i].t - candles[i - 1].t) / 1000;
    if (Number.isFinite(d) && d > 0) diffs.push(d);
  }
  if (diffs.length < 5) return 0;
  diffs.sort((a, b) => a - b);
  return Math.round(diffs[diffs.length >> 1]);
}

export function parseCandlesCsv(text: string): ParsedCsv {
  const linhas = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (linhas.length < 3) {
    return {
      candles: [],
      formato: "—",
      ignoradas: 0,
      colunas: "",
      timeframeSec: 0,
      timeframeLabel: "—",
      erro: "Arquivo vazio ou curto demais.",
    };
  }

  // delimitador mais provável
  const amostra = linhas.slice(0, 6).join("\n");
  const candidatos: Array<[string, string]> = [
    [";", "ponto e vírgula"],
    [",", "vírgula"],
    ["\t", "tabulação"],
    ["|", "pipe"],
  ];
  let delim = ",";
  let delimNome = "vírgula";
  let melhor = -1;
  for (const [d, nome] of candidatos) {
    const n = amostra.split(d).length - 1;
    if (n > melhor) {
      melhor = n;
      delim = d;
      delimNome = nome;
    }
  }
  const decimalComma = delim === ";";

  const celulas = (l: string) => l.split(delim).map((c) => c.trim());
  const primeira = celulas(linhas[0]);

  // cabeçalho? (tem nomes de campo OHLC)
  const temCabecalho = primeira.some((c) =>
    /open|high|low|close|abertura|fechamento|maxima|minima|ultimo/i.test(semAcento(c)),
  );

  let iTime = -1;
  let iTime2 = -1;
  let iO = -1;
  let iH = -1;
  let iL = -1;
  let iC = -1;
  let iV = -1;
  const nomes: string[] = [];

  if (temCabecalho) {
    primeira.forEach((raw, idx) => {
      const c = semAcento(raw).replace(/[[\]]/g, "");
      if (iTime < 0 && /^(date|data|datetime|time|hora|timestamp)/.test(c)) iTime = idx;
      else if (iTime >= 0 && iTime2 < 0 && /^(time|hora)/.test(c)) iTime2 = idx;
      else if (iO < 0 && /open|abertura/.test(c)) iO = idx;
      else if (iH < 0 && /high|maxima/.test(c)) iH = idx;
      else if (iL < 0 && /low|minima/.test(c)) iL = idx;
      else if (iC < 0 && /(close|fechamento|ultimo|last)/.test(c)) iC = idx;
      else if (iV < 0 && /vol/.test(c)) iV = idx;
    });
    // cabeçalho com prefixo (ex.: "AAPL.Open")
    if (iO < 0) primeira.forEach((raw, idx) => { if (/\.?open$/i.test(semAcento(raw))) iO = idx; });
    if (iH < 0) primeira.forEach((raw, idx) => { if (/\.?high$/i.test(semAcento(raw))) iH = idx; });
    if (iL < 0) primeira.forEach((raw, idx) => { if (/\.?low$/i.test(semAcento(raw))) iL = idx; });
    if (iC < 0) primeira.forEach((raw, idx) => { if (/\.?close$/i.test(semAcento(raw))) iC = idx; });
    primeira.forEach((raw, idx) => { if (idx !== iV && !/vol/i.test(raw)) nomes.push(`#${idx}:${semAcento(raw).slice(0, 10)}`); });
  }

  const corpo = temCabecalho ? linhas.slice(1) : linhas;

  // cabeçalho reconhecido mas sem coluna de tempo nomeada (ex.: Binance,
  // TradingView usam a 1ª coluna sem nome): descobre pela primeira linha.
  if (temCabecalho && iO >= 0 && iH >= 0 && iL >= 0 && iC >= 0 && iTime < 0) {
    const prova = celulas(corpo[0] ?? "");
    const idx = prova.findIndex(
      (c, k) => k !== iO && k !== iH && k !== iL && k !== iC && k !== iV && Number.isFinite(parseTime(c)),
    );
    if (idx >= 0) iTime = idx;
    else iTime = -2; // exportou sem data: usa a ordem das linhas
  }

  // sem cabeçalho reconhecível: assume [tempo, open, high, low, close, (volume)]
  if (iO < 0 || iH < 0 || iL < 0 || iC < 0) {
    const cols = celulas(corpo[0]).length;
    if (cols >= 5) {
      iTime = 0;
      iO = 1;
      iH = 2;
      iL = 3;
      iC = 4;
      iV = cols > 5 ? 5 : -1;
    } else if (cols === 4) {
      // sem volume: [tempo, open, high, low] não serve; tenta [o,h,l,c] sem tempo (índice)
      if (iTime < 0) iTime = -2;
      iO = 0;
      iH = 1;
      iL = 2;
      iC = 3;
    } else {
      return {
        candles: [],
        formato: delimNome,
        ignoradas: 0,
        colunas: "",
        timeframeSec: 0,
        timeframeLabel: "—",
        erro: `Não reconheci as colunas (${cols} encontradas). O CSV precisa de data/hora + Open, High, Low, Close.`,
      };
    }
  }

  const out: RealCandle[] = [];
  let ignoradas = 0;
  corpo.forEach((linha) => {
    const c = celulas(linha);
    if (c.length < 4) {
      ignoradas++;
      return;
    }
    const get = (idx: number) => (idx >= 0 ? c[idx] : "");
    const t = iTime === -2 ? out.length : parseTime(get(iTime), iTime2 >= 0 ? get(iTime2) : undefined);
    const o = num(get(iO), decimalComma);
    const h = num(get(iH), decimalComma);
    const l = num(get(iL), decimalComma);
    const cl = num(get(iC), decimalComma);
    if (!Number.isFinite(t) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(cl)) {
      ignoradas++;
      return;
    }
    if (o <= 0 || h <= 0 || l <= 0 || cl <= 0) {
      ignoradas++;
      return;
    }
    // corrige pavios invertidos de exportações ruins (mantém OHLC válido)
    const high = Math.max(h, o, cl);
    const low = Math.min(l, o, cl);
    const v = iV >= 0 ? num(get(iV), decimalComma) : undefined;
    out.push({ t, o, h: high, l: low, c: cl, v: Number.isFinite(v as number) ? (v as number) : undefined });
  });

  out.sort((a, b) => a.t - b.t);
  const dedup: RealCandle[] = [];
  for (const k of out) {
    const prev = dedup[dedup.length - 1];
    if (prev && prev.t === k.t) dedup[dedup.length - 1] = k;
    else dedup.push(k);
  }

  if (dedup.length < 60) {
    return {
      candles: dedup,
      formato: `${delimNome}${temCabecalho ? " · com cabeçalho" : " · sem cabeçalho"}`,
      ignoradas,
      colunas: nomes.join(" · "),
      timeframeSec: 0,
      timeframeLabel: "—",
      erro: `Só ${dedup.length} candles válidos — preciso de pelo menos 60 para medir de verdade.`,
    };
  }

  /* intervalo real do arquivo (mediana das diferenças de tempo) — é o que
     diz se este CSV mede 30s/1m/5m ou, por exemplo, dias. */
  const tfSec = medianaIntervalo(dedup);
  return {
    candles: dedup,
    formato: `${delimNome}${temCabecalho ? " · com cabeçalho" : " · sem cabeçalho"}${decimalComma ? " · decimal com vírgula" : ""}`,
    ignoradas,
    colunas: nomes.join(" · "),
    timeframeSec: tfSec,
    timeframeLabel: timeframeLabel(tfSec),
  };
}

/* ------------------------------------------------------------
   Janela de candles reais → leitura do motor
   ------------------------------------------------------------ */

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));

export function readingFromWindow(candles: RealCandle[], from: number, to: number): ChartReading {
  const win = candles.slice(from, to);
  let lo = Infinity;
  let hi = -Infinity;
  for (const k of win) {
    lo = Math.min(lo, k.l);
    hi = Math.max(hi, k.h);
  }
  const range = hi - lo || 1;
  const y = (v: number) => clamp(((v - lo) / range) * 100);
  return {
    ok: true,
    reason: "",
    quality: 90,
    candles: win.map((k, i) => ({
      x: i * 6 + 3,
      o: y(k.o),
      h: y(k.h),
      l: y(k.l),
      c: y(k.c),
      bullish: k.c >= k.o,
      body: Math.abs(y(k.c) - y(k.o)),
      wickUp: y(k.h) - y(Math.max(k.o, k.c)),
      wickDown: y(Math.min(k.o, k.c)) - y(k.l),
      w: 4,
    })),
  };
}

function atrOf(candles: RealCandle[], from: number, to: number): number {
  let s = 0;
  let n = 0;
  for (let i = Math.max(from + 1, from); i < to; i++) {
    const p = candles[i - 1];
    const k = candles[i];
    s += Math.max(k.h - k.l, Math.abs(k.h - p.c), Math.abs(k.l - p.c));
    n++;
  }
  return n > 0 ? s / n : 0;
}

/* ------------------------------------------------------------
   Backtest real
   ------------------------------------------------------------ */

export const HORIZONTE_REAL: Record<DuracaoOp, number> = { "30s": 3, "1m": 5, "5m": 10 };
const MARGEM_ATR = 0.15; // mesma margem do backtest sintético (comparável)

export interface RealAcerto {
  hits: number;
  n: number;
  rate: number;
}

export interface RealPlano {
  stopAtr: number;
  alvoAtr: number;
  rr: number;
  taxa: number;
  stopOut: number;
  expR: number;
}

export interface RealBacktest {
  candles: number;
  janelas: number;
  sinais: number;
  recusa: number;
  taxaSinal: number;
  acerto: Record<DuracaoOp, RealAcerto>;
  porFamilia: Array<{ familia: string; n: number; rate: number }>;
  plano: Record<DuracaoOp, RealPlano | null>;
  inicio: number;
  fim: number;
  duracoesMedidas: number;
}

export interface RealOptions {
  janela?: number;
  passo?: number;
  duracao?: DuracaoOp;
  /** regras do usuário (aprendizado) — opcional */
  rules?: Parameters<typeof analyzePrint>[0]["rules"];
  /** limite de janelas (padrão 4000) para rodar rápido no navegador */
  maxJanelas?: number;
  /** acerto base calibrado em dados reais (mantém a medição coerente com a clareza exibida) */
  acertoBase?: Partial<Record<DuracaoOp, number>>;
  onProgress?: (pct: number) => void;
}

const STOPS = [0.6, 0.8, 1.0, 1.3];
const RRS = [1.5, 2, 2.5];

export function runRealBacktest(candles: RealCandle[], opts: RealOptions = {}): RealBacktest {
  const janela = Math.max(20, Math.min(60, opts.janela ?? 40));
  const duracao = opts.duracao ?? "1m";
  const maxH = HORIZONTE_REAL["5m"];
  const total = candles.length;
  const maxJanelas = opts.maxJanelas ?? 4000;

  // passo automático para caber no limite de janelas
  const disponiveis = Math.max(0, total - janela - maxH);
  const passo = Math.max(1, opts.passo ?? Math.ceil(disponiveis / maxJanelas));

  const acerto: Record<DuracaoOp, RealAcerto> = {
    "30s": { hits: 0, n: 0, rate: 0 },
    "1m": { hits: 0, n: 0, rate: 0 },
    "5m": { hits: 0, n: 0, rate: 0 },
  };
  const famMap = new Map<string, { n: number; hits: number }>();
  const trades: Array<{ dir: number; atr: number; entry: number; fut: RealCandle[] }> = [];
  let janelas = 0;
  let sinais = 0;
  let recusa = 0;
  let report: JarvisReport | null = null;

  for (let i = janela; i <= total - maxH - 1; i += passo) {
    const from = i - janela;
    const reading = readingFromWindow(candles, from, i);
    const out = analyzePrint({
      assetName: "REAL",
      horario: "00:00",
      imageQuality: 90,
      rules: opts.rules ?? [],
      reading,
      duracao,
      acertoBase: opts.acertoBase,
    });
    janelas++;
    report = out.report;
    if (report.sinal === "SEM ENTRADA") {
      recusa++;
    } else {
      sinais++;
      const entry = candles[i - 1].c;
      const atr = atrOf(candles, Math.max(0, i - 40), i);
      const dir = report.sinal === "COMPRA" ? 1 : -1;
      for (const d of ["30s", "1m", "5m"] as DuracaoOp[]) {
        const h = HORIZONTE_REAL[d];
        const fim = candles[i - 1 + h];
        if (!fim || atr <= 0) continue;
        acerto[d].n++;
        const move = (dir * (fim.c - entry)) / atr;
        if (move > MARGEM_ATR) acerto[d].hits++;
      }
      const fam = /\(([^)]+)\) — clareza/.exec(report.estrategia)?.[1] ?? "—";
      const cur = famMap.get(fam) ?? { n: 0, hits: 0 };
      cur.n++;
      if ((dir * (candles[i - 1 + HORIZONTE_REAL[duracao]].c - entry)) / atr > MARGEM_ATR) cur.hits++;
      famMap.set(fam, cur);
      if (trades.length < 3000) {
        trades.push({ dir, atr, entry, fut: candles.slice(i, i + maxH) });
      }
    }
    if (opts.onProgress && janelas % 120 === 0) {
      opts.onProgress(Math.min(99, Math.round((i / (total - maxH)) * 100)));
    }
  }

  for (const d of ["30s", "1m", "5m"] as DuracaoOp[]) {
    acerto[d].rate = acerto[d].n ? acerto[d].hits / acerto[d].n : 0;
  }

  /* plano medido nos dados reais: stop × R:R por duração */
  const plano: Record<DuracaoOp, RealPlano | null> = { "30s": null, "1m": null, "5m": null };
  if (trades.length >= 60) {
    for (const d of ["30s", "1m", "5m"] as DuracaoOp[]) {
      const h = HORIZONTE_REAL[d];
      let best: RealPlano | null = null;
      for (const s of STOPS) {
        for (const rr of RRS) {
          const t = s * rr;
          let sum = 0;
          let stops = 0;
          let wins = 0;
          for (const tr of trades) {
            const fut = tr.fut.slice(0, h);
            const stopPx = tr.entry - tr.dir * s * tr.atr;
            const targetPx = tr.entry + tr.dir * t * tr.atr;
            let r = NaN;
            for (const k of fut) {
              const hitStop = tr.dir > 0 ? k.l <= stopPx : k.h >= stopPx;
              const hitTarget = tr.dir > 0 ? k.h >= targetPx : k.l <= targetPx;
              if (hitStop) {
                r = -1;
                stops++;
                break;
              }
              if (hitTarget) {
                r = rr;
                wins++;
                break;
              }
            }
            if (Number.isNaN(r)) {
              const last = fut[fut.length - 1];
              r = (tr.dir * (last.c - tr.entry)) / (s * tr.atr);
              if (r > 0) wins++;
            }
            sum += r;
          }
          const n = trades.length;
          const expR = sum / n;
          const stopOut = (stops / n) * 100;
          const candidato: RealPlano = {
            stopAtr: s,
            alvoAtr: Number(t.toFixed(2)),
            rr,
            taxa: Number(((wins / n) * 100).toFixed(1)),
            stopOut: Number(stopOut.toFixed(1)),
            expR: Number(expR.toFixed(3)),
          };
          // stop-out alto invalida (stop apertado ganha no papel, mata na conta)
          if (stopOut > 32) continue;
          if (!best || candidato.expR > best.expR) best = candidato;
        }
      }
      plano[d] = best;
    }
  }

  const porFamilia = [...famMap.entries()]
    .map(([familia, v]) => ({ familia, n: v.n, rate: v.n ? v.hits / v.n : 0 }))
    .filter((f) => f.n >= 3)
    .sort((a, b) => b.n - a.n);

  return {
    candles: total,
    janelas,
    sinais,
    recusa,
    taxaSinal: janelas ? sinais / janelas : 0,
    acerto,
    porFamilia,
    plano,
    inicio: candles[0]?.t ?? 0,
    fim: candles[candles.length - 1]?.t ?? 0,
    duracoesMedidas: trades.length,
  };
}
