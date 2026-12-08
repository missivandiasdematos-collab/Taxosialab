/* ============================================================
   Extração real de candles a partir de pixels do print.
   O motor só olha a área do gráfico (Cap. 0 do método: saldo,
   payout, corretora e cores da interface têm 0 impacto).
   ============================================================ */

export interface Candle {
  x: number;
  o: number;
  h: number;
  l: number;
  c: number;
  bullish: boolean;
  body: number;
  wickUp: number;
  wickDown: number;
}

export interface ChartReading {
  ok: boolean;
  reason: string;
  candles: Candle[];
  /** 0–100 — confiança da extração dos candles */
  quality: number;
}

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));

export function extractCandles(img: HTMLImageElement): ChartReading {
  const W = 480;
  const H = Math.max(80, Math.min(420, Math.round((img.naturalHeight / img.naturalWidth) * W)));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { ok: false, reason: "Canvas indisponível nesta sessão.", candles: [], quality: 0 };
  }
  ctx.drawImage(img, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);

  // fundo = luminância mais frequente
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < W * H; i++) {
    const lum = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) | 0;
    hist[lum]++;
  }
  let bgLum = 0;
  let best = -1;
  for (let l = 0; l < 256; l++) {
    if (hist[l] > best) {
      best = hist[l];
      bgLum = l;
    }
  }

  const isUp = (r: number, g: number, b: number) => g - r > 24 && g - b > 24 && g > 85;
  const isDown = (r: number, g: number, b: number) => r - g > 24 && r - b > 10 && r > 85;

  // perfis por coluna
  const upC = new Int32Array(W);
  const downC = new Int32Array(W);
  const upMask = new Uint8Array(W * H);
  const downMask = new Uint8Array(W * H);
  const inkMinY = new Int32Array(W).fill(H);
  const inkMaxY = new Int32Array(W).fill(-1);

  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const up = isUp(r, g, b);
      const down = isDown(r, g, b);
      if (up) {
        upC[x]++;
        upMask[y * W + x] = 1;
      }
      if (down) {
        downC[x]++;
        downMask[y * W + x] = 1;
      }
      if (up || down || Math.abs(lum - bgLum) > 30) {
        if (y < inkMinY[x]) inkMinY[x] = y;
        if (y > inkMaxY[x]) inkMaxY[x] = y;
      }
    }
  }

  // agrupa colunas coloridas contíguas (tolerância de 1 coluna) → cada grupo = 1 vela
  const groups: Array<[number, number]> = [];
  let start = -1;
  let gap = 0;
  for (let x = 0; x < W; x++) {
    const colored = upC[x] + downC[x] >= 2;
    if (colored) {
      if (start < 0) start = x;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap > 1) {
        groups.push([start, x - gap]);
        start = -1;
        gap = 0;
      }
    }
  }
  if (start >= 0) groups.push([start, W - 1 - gap]);

  const candles: Candle[] = [];

  for (const [x0, x1] of groups) {
    const width = x1 - x0 + 1;
    if (width > 26) continue; // faixa/área preenchida, não é vela

    // cobertura por linha
    const cov = new Int32Array(H);
    let upBody = 0;
    let downBody = 0;
    for (let x = x0; x <= x1; x++) {
      for (let y = 0; y < H; y++) {
        const idx = y * W + x;
        if (upMask[idx] || downMask[idx]) cov[y]++;
      }
    }

    // corpo = maior sequência contígua com cobertura >= 55% da largura
    const need = Math.max(1, Math.round(width * 0.55));
    let runStart = -1;
    let bodyTop = -1;
    let bodyBottom = -1;
    let bestRun = 0;
    for (let y = 0; y < H; y++) {
      if (cov[y] >= need) {
        if (runStart < 0) runStart = y;
        const run = y - runStart + 1;
        if (run > bestRun) {
          bestRun = run;
          bodyTop = runStart;
          bodyBottom = y;
        }
      } else {
        runStart = -1;
      }
    }
    if (bodyTop < 0) continue;

    for (let x = x0; x <= x1; x++) {
      for (let y = bodyTop; y <= bodyBottom; y++) {
        const idx = y * W + x;
        if (upMask[idx]) upBody++;
        if (downMask[idx]) downBody++;
      }
    }

    // pavios: extremos com cobertura > 0 fora do corpo
    let wickTopY = bodyTop;
    let wickBottomY = bodyBottom;
    for (let y = 0; y < H; y++) {
      if (cov[y] > 0 && y < wickTopY) wickTopY = y;
      if (cov[y] > 0 && y > wickBottomY) wickBottomY = y;
    }

    const v = (y: number) => H - y;
    const bullish = upBody >= downBody;
    const o = bullish ? v(bodyBottom) : v(bodyTop);
    const c = bullish ? v(bodyTop) : v(bodyBottom);
    const h = v(wickTopY);
    const l = v(wickBottomY);
    const body = Math.abs(c - o);

    candles.push({
      x: (x0 + x1) / 2,
      o,
      h,
      l,
      c,
      bullish,
      body,
      wickUp: h - Math.max(o, c),
      wickDown: Math.min(o, c) - l,
    });
  }

  candles.sort((a, b) => a.x - b.x);

  if (candles.length < 10) {
    return {
      ok: false,
      reason:
        "Não identifiquei candles suficientes neste print. Envie um gráfico de candles (não de linhas), em tela cheia.",
      candles,
      quality: 0,
    };
  }

  // regularidade do espaçamento → confiança da extração
  const gaps: number[] = [];
  for (let i = 1; i < candles.length; i++) gaps.push(candles[i].x - candles[i - 1].x);
  const medGap = gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)] || 1;
  const dev =
    gaps.reduce((acc, g) => acc + Math.abs(g - medGap), 0) / Math.max(gaps.length, 1) / medGap;
  const quality = clamp(32 + Math.min(26, candles.length * 1.1) + clamp((1 - Math.min(1, dev)) * 22) + 12, 5, 95);

  // normaliza preços em 0..100
  let lo = Infinity;
  let hi = -Infinity;
  for (const cd of candles) {
    lo = Math.min(lo, cd.l);
    hi = Math.max(hi, cd.h);
  }
  const range = hi - lo || 1;
  const norm = (v: number) => ((v - lo) / range) * 100;
  const normCandles: Candle[] = candles.map((cd) => ({
    ...cd,
    o: norm(cd.o),
    h: norm(cd.h),
    l: norm(cd.l),
    c: norm(cd.c),
    body: norm(cd.o + cd.body) - norm(cd.o),
    wickUp: norm(cd.o + cd.body + cd.wickUp) - norm(cd.o + cd.body),
    wickDown: 0,
  }));
  // corrige pavios normalizados
  for (const cd of normCandles) {
    cd.wickUp = cd.h - Math.max(cd.o, cd.c);
    cd.wickDown = Math.min(cd.o, cd.c) - cd.l;
    cd.body = Math.abs(cd.c - cd.o);
  }

  return { ok: true, reason: "", candles: normCandles, quality: Math.round(quality) };
}

/* ---------------- indicadores derivados dos closes ---------------- */

export interface Indicators {
  rsi: number;
  ema9: number;
  ema21: number;
  emaFastAbove: boolean;
  momentum: number;
}

export function emaSeries(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function rsiValue(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return 100;
  const rs = gain / loss;
  return 100 - 100 / (1 + rs);
}

export function computeIndicators(closes: number[]): Indicators {
  const e9 = emaSeries(closes, 9);
  const e21 = emaSeries(closes, 21);
  const last = closes.length - 1;
  return {
    rsi: rsiValue(closes),
    ema9: e9[last] ?? 0,
    ema21: e21[last] ?? 0,
    emaFastAbove: (e9[last] ?? 0) >= (e21[last] ?? 0),
    momentum: ((e9[last] ?? 0) - (e21[last] ?? 0)) / 100,
  };
}
