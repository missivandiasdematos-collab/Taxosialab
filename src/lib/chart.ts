import { verifyChart, type ChartGate } from "./vision";
import { GATE_MODEL } from "./gateModel";

/* ============================================================
   Extração de candles a partir de pixels do print — v2 robusta.
   Funciona com qualquer tema/cor de corretora: detecta velas pela
   ESTRUTURA (retângulos + pavios verticais), não por cor fixa.
   Temas: escuro/claro, velas sólidas ou vazadas, verde/vermelho,
   azul/laranja, grade, rótulos e botões da interface são ignorados.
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
  /** largura da vela em px — proxy de participação (volume) */
  w?: number;
  /** VOLUME RELATIVO medido no painel do print (mediana = 1) — rodada 23 */
  vol?: number;
}

export interface ChartReading {
  ok: boolean;
  reason: string;
  candles: Candle[];
  /** 0–100 — confiança da extração dos candles */
  quality: number;
  /** segunda opinião: a imagem é mesmo um gráfico de candles? (rodada 23) */
  verify?: ChartGate;
  /** painel de volume encontrado no print (rodada 23) */
  volume?: { painel: boolean; confianca: number; barras: number };
}

export interface ImageDataLike {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array | number[];
}

const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));

type ExtCandle = Candle & {
  _r?: number;
  _g?: number;
  _b?: number;
  _bt?: number;
  _bb?: number;
  _fd?: number;
};

/* ------------------------------------------------------------
   Núcleo testável: recebe pixels crus (canvas.getImageData).
   ------------------------------------------------------------ */
export function extractCandlesFromImageData(px: ImageDataLike): ChartReading {
  const W = px.width;
  const H = px.height;
  const d = px.data;

  // fundo = cor mais frequente (quantizada em 5 bits/canal)
  const hist = new Map<number, number>();
  for (let i = 0; i < W * H; i++) {
    const key = ((d[i * 4] >> 3) << 10) | ((d[i * 4 + 1] >> 3) << 5) | (d[i * 4 + 2] >> 3);
    hist.set(key, (hist.get(key) ?? 0) + 1);
  }
  let bgKey = 0;
  let bestCount = -1;
  for (const [k, c] of hist) {
    if (c > bestCount) {
      bestCount = c;
      bgKey = k;
    }
  }
  const bgR = ((bgKey >> 10) & 31) << 3;
  const bgG = ((bgKey >> 5) & 31) << 3;
  const bgB = (bgKey & 31) << 3;
  const bgLum = 0.2126 * bgR + 0.7152 * bgG + 0.0722 * bgB;

  /* Fundo LOCAL por PERCENTIL (separável, janela larga): a média é puxada
     pelas velas e pinta o fundo entre elas de "tinta" (fusão de colunas);
     o percentil ignora estruturas finas e ainda acompanha o gradiente de
     fotos de tela. Tema escuro → percentil baixo; tema claro → alto. */
  const R = Math.max(16, Math.round(Math.min(W, H) * 0.09));
  const pct = bgLum < 128 ? 0.25 : 0.75;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    lum[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  }
  const quantile = (hist: Int32Array, count: number, q: number): number => {
    let target = q * count;
    for (let v = 0; v < 256; v++) {
      target -= hist[v];
      if (target <= 0) return v;
    }
    return 255;
  };
  const tmp = new Float32Array(W * H);
  const localLum = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const hist = new Int32Array(256);
    let count = 0;
    const idx = (x: number) => Math.min(W - 1, Math.max(0, x));
    for (let x = -R; x <= R; x++) {
      hist[Math.round(lum[y * W + idx(x)])]++;
      count++;
    }
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = quantile(hist, count, pct);
      const out = Math.round(lum[y * W + idx(x - R)]);
      const inn = Math.round(lum[y * W + idx(x + R + 1)]);
      hist[out]--;
      hist[inn]++;
    }
  }
  for (let x = 0; x < W; x++) {
    const hist = new Int32Array(256);
    let count = 0;
    const idx = (y: number) => Math.min(H - 1, Math.max(0, y));
    for (let y = -R; y <= R; y++) {
      hist[Math.round(tmp[idx(y) * W + x])]++;
      count++;
    }
    for (let y = 0; y < H; y++) {
      localLum[y * W + x] = quantile(hist, count, pct);
      const out = Math.round(tmp[idx(y - R) * W + x]);
      const inn = Math.round(tmp[idx(y + R + 1) * W + x]);
      hist[out]--;
      hist[inn]++;
    }
  }

  /* --- máscara de "tinta" em 3 passes (do mais seletivo ao geral) --- */
  const attempts: Array<"chroma" | "chroma-low" | "contrast"> = ["chroma", "chroma-low", "contrast"];
  let best: Candle[] = [];
  let bestQuality = 0;

  for (const pass of attempts) {
    const ink = new Uint8Array(W * H);
    let inkCount = 0;
    for (let i = 0; i < W * H; i++) {
      const r = d[i * 4];
      const g = d[i * 4 + 1];
      const b = d[i * 4 + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const dist = Math.abs(0.2126 * r + 0.7152 * g + 0.0722 * b - localLum[i]);
      const hit =
        pass === "contrast"
          ? dist > 38
          : pass === "chroma-low"
            ? chroma >= 14 && dist >= 12
            : chroma >= 26 && dist >= 18;
      if (hit) {
        ink[i] = 1;
        inkCount++;
      }
    }
    if (inkCount < W * H * 0.0015) continue; // quase nada a ver — tenta o próximo pass

    cleanupInk(ink, W, H);

    /* Blocos de interface (botões, painéis): com fundo LOCAL o interior do
       bloco não é tinta e ele vira só o contorno — indetectável e capaz de
       fundir colunas. A máscara GLOBAL mantém o bloco sólido; os pixels que
       o filtro de blocos remove nela são removidos também da máscara local. */
    const inkG = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = d[i * 4];
      const g = d[i * 4 + 1];
      const b = d[i * 4 + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const distG = Math.abs(0.2126 * r + 0.7152 * g + 0.0722 * b - bgLum);
      const hit =
        pass === "contrast"
          ? distG > 38
          : pass === "chroma-low"
            ? chroma >= 14 && distG >= 12
            : chroma >= 26 && distG >= 18;
      if (hit) inkG[i] = 1;
    }
    const beforeG = inkG.slice();
    maskUiBlocks(inkG, W, H);
    for (let i = 0; i < W * H; i++) {
      if (beforeG[i] && !inkG[i]) ink[i] = 0;
    }

    maskUiBlocks(ink, W, H);

    const { candles, dirConf } = candlesFromInk(ink, W, H, d);
    pruneBaselineJunk(candles);
    const quality = scoreQuality(candles, dirConf);
    if (quality > bestQuality || (quality === bestQuality && candles.length > best.length)) {
      best = candles;
      bestQuality = quality;
    }
  }

  const candles = best;
  const volume = readVolumePanel(px, candles);
  if (volume.painel) for (let i = 0; i < candles.length; i++) candles[i].vol = volume.rel[i];
  const verify = verifyChart(
    px,
    candles.map((c) => ({ x: c.x, h: c.h, l: c.l, body: Math.abs(c.c - c.o), c: c.c, w: c.w })),
    GATE_MODEL,
  );
  if (candles.length < 5) {
    return {
      ok: false,
      reason:
        (candles.length > 0
          ? `Encontrei apenas ${candles.length} possíveis velas (mínimo 6). `
          : "Nenhum contorno de vela foi encontrado. ") +
        "Dicas: envie só o painel de preços (sem volume/MACD/RSI embaixo), em tela cheia, formato de candles (não linha) e sem zoom extremo.",
      candles,
      quality: 0,
      verify,
    };
  }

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
    x: cd.x,
    o: norm(cd.o),
    h: norm(cd.h),
    l: norm(cd.l),
    c: norm(cd.c),
    bullish: cd.bullish,
    body: norm(Math.max(cd.o, cd.c)) - norm(Math.min(cd.o, cd.c)),
    wickUp: norm(cd.h) - norm(Math.max(cd.o, cd.c)),
    wickDown: norm(Math.min(cd.o, cd.c)) - norm(cd.l),
    w: cd.w,
    vol: cd.vol,
  }));

  return {
    ok: true,
    reason: "",
    candles: normCandles,
    quality: Math.round(clamp(bestQuality, 5, 97)),
    verify,
    volume: { painel: volume.painel, confianca: volume.confianca, barras: volume.barras },
  };
}

/* ------------------------------------------------------------
   PAINEL DE VOLUME (rodada 23): as barras embaixo do preço dão o
   volume RELATIVO de cada candle — o motor passa a usar participação
   real em vez de "largura da vela" (que nunca era medida).
   Só é aceito quando as barras se apoiam numa base comum e cobrem a
   maioria das velas; caso contrário, fica desligado (nada é inventado).
   ------------------------------------------------------------ */
export function readVolumePanel(
  px: ImageDataLike,
  candles: Candle[],
): { painel: boolean; confianca: number; barras: number; rel: number[] } {
  const { width: W, height: H, data: d } = px;
  const nada = { painel: false, confianca: 0, barras: 0, rel: candles.map(() => 1) };
  if (W < 60 || H < 60 || candles.length < 8) return nada;

  /* fundo = cor mais comum na metade inferior, quantizada em 5 bits */
  const hist = new Map<number, number>();
  for (let y = Math.floor(H * 0.45); y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      hist.set(key, (hist.get(key) ?? 0) + 1);
    }
  }
  let bgKey = 0;
  let bestC = -1;
  for (const [k, c] of hist) {
    if (c > bestC) {
      bestC = c;
      bgKey = k;
    }
  }
  const bgLum = 0.2126 * (((bgKey >> 10) & 31) << 3) + 0.7152 * (((bgKey >> 5) & 31) << 3) + 0.0722 * ((bgKey & 31) << 3);

  /* máscara de tinta UMA vez (antes era recalculada por pixel consultado) */
  const inkMask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (Math.abs(lum - bgLum) > 22 || (chroma > 40 && Math.abs(lum - bgLum) > 8)) inkMask[y * W + x] = 1;
    }
  }
  const ink = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && inkMask[y * W + x] === 1;

  /* altura da barra acima de uma base candidata: sobe enquanto houver tinta,
     tolerando até 3 px de ruído (grade/compressão) */
  const teto = Math.max(8, Math.floor(H * 0.42));
  const alturaEm = (x: number, baseY: number): number => {
    let top = baseY;
    let gap = 0;
    for (let y = baseY - 1; y >= Math.max(0, baseY - teto); y--) {
      if (ink(x, y)) {
        top = y;
        gap = 0;
      } else if (++gap > 3) break;
    }
    return Math.max(0, baseY - top);
  };

  /* escolhe a base que melhor explica o painel: em vez de contar "pés" (frágil
     com ruído de compressão), testa bases candidatas e fica com a que dá barras
     mais altas para o maior número de velas */
  const xs = candles.map((c) => Math.round(clamp(c.x, 2, W - 3)));
  let melhorBase = -1;
  let melhorNota = 0;
  for (let baseY = Math.floor(H * 0.62); baseY < H - 3; baseY += 2) {
    let nota = 0;
    let cobertas = 0;
    for (const x of xs) {
      let h = 0;
      for (let dx = -2; dx <= 2; dx++) {
        const hh = alturaEm(x + dx, baseY);
        if (hh > h) h = hh;
      }
      if (h >= 2) cobertas++;
      nota += Math.min(h, 40);
    }
    if (cobertas >= Math.ceil(candles.length * 0.6) && nota > melhorNota) {
      melhorNota = nota;
      melhorBase = baseY;
    }
  }
  if (melhorBase < 0) return nada;

  const alturas = xs.map((x) => {
    let h = 0;
    for (let dx = -2; dx <= 2; dx++) {
      const hh = alturaEm(x + dx, melhorBase);
      if (hh > h) h = hh;
    }
    return h;
  });
  const validas = alturas.filter((h) => h >= 2).sort((a, b) => a - b);
  if (validas.length < 6) return nada;
  const mediana = validas[validas.length >> 1] || 1;
  const rel = alturas.map((h) => Math.max(0.1, Math.min(6, h / mediana)));
  const achadas = validas.length;
  const confianca = achadas / candles.length;
  const variacao = validas[validas.length - 1] / Math.max(validas[0], 1);
  /* barras precisam cobrir a maioria das velas E variar de verdade —
     painel chapado (ou grade) não é volume */
  if (confianca < 0.6 || variacao < 1.6) return { ...nada, confianca };

  /* barras de volume são COLUNAS separadas. Em foto/textura a "base" achada
     costuma ser contínua: exige que exista fundo entre barras vizinhas. */
  const banda = Math.max(2, Math.round(mediana * 0.8));
  let separadas = 0;
  let pares = 0;
  for (let i = 1; i < xs.length; i++) {
    const meio = Math.round((xs[i - 1] + xs[i]) / 2);
    if (meio <= xs[i - 1] || meio >= xs[i]) continue;
    pares++;
    let limpo = true;
    for (let y = melhorBase - banda; y < melhorBase; y++) if (ink(meio, y)) limpo = false, (y = melhorBase);
    if (limpo) separadas++;
  }
  if (pares < 5 || separadas / pares < 0.2) return { ...nada, confianca };
  return { painel: true, confianca, barras: achadas, rel };
}

/* ------------------------------------------------------------
   Blocos de interface (botões/painéis): componentes 2D grandes,
   densos e largos demais para ser vela → seus pixels são apagados
   (as velas por cima/ao lado sobrevivem).
   ------------------------------------------------------------ */
function maskUiBlocks(ink: Uint8Array, W: number, H: number): void {
  const label = new Int32Array(W * H).fill(-1);
  const comps: Array<{ minX: number; maxX: number; minY: number; maxY: number; n: number }> = [];
  const stack: number[] = [];
  for (let i = 0; i < W * H; i++) {
    if (!ink[i] || label[i] >= 0) continue;
    const id = comps.length;
    const comp = { minX: W, maxX: -1, minY: H, maxY: -1, n: 0 };
    stack.length = 0;
    stack.push(i);
    label[i] = id;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % W;
      const y = (p / W) | 0;
      comp.n++;
      if (x < comp.minX) comp.minX = x;
      if (x > comp.maxX) comp.maxX = x;
      if (y < comp.minY) comp.minY = y;
      if (y > comp.maxY) comp.maxY = y;
      if (x > 0 && ink[p - 1] && label[p - 1] < 0) {
        label[p - 1] = id;
        stack.push(p - 1);
      }
      if (x < W - 1 && ink[p + 1] && label[p + 1] < 0) {
        label[p + 1] = id;
        stack.push(p + 1);
      }
      if (y > 0 && ink[p - W] && label[p - W] < 0) {
        label[p - W] = id;
        stack.push(p - W);
      }
      if (y < H - 1 && ink[p + W] && label[p + W] < 0) {
        label[p + W] = id;
        stack.push(p + W);
      }
    }
    comps.push(comp);
  }

  const blockMinW = Math.max(48, Math.round(W * 0.075));
  for (let id = 0; id < comps.length; id++) {
    const c = comps[id];
    const w = c.maxX - c.minX + 1;
    const h = c.maxY - c.minY + 1;
    const fill = c.n / (w * h);
    const isBlock = w >= blockMinW && h >= 20 && fill >= 0.85;
    // texto/borão da interface: barras curtas e largas ou pontinhos soltos
    const isSpeck = c.n < 20 && w <= 5 && h <= 3;
    const isTextBar = w <= 22 && h <= 5 && w > h && fill >= 0.9;
    const isTextBlock = w >= 4 && w <= 6 && h <= 8 && fill >= 0.9 && c.n <= 48;
    if (isBlock || isSpeck || isTextBar || isTextBlock) {
      for (let y = c.minY; y <= c.maxY; y++) {
        for (let x = c.minX; x <= c.maxX; x++) {
          if (label[y * W + x] === id) ink[y * W + x] = 0;
        }
      }
    }
  }
}

/* ------------------------------------------------------------
   Da máscara de tinta às velas (estrutura: retângulo + pavio).
   ------------------------------------------------------------ */
/* Limpeza da máscara de tinta — remove LINHAS e CURVAS (médias móveis,
   RSI/MACD, grade, scanlines) sem tocar nas estruturas de vela:
   pavios curtos (1–3 px) e bordas de vela vazada (~13 px) são preservados.
   Sem isso, uma linha cruzando o painel funde todas as colunas num cluster
   gigante e a extração zera (o caso real reportado). */
function cleanupInk(ink: Uint8Array, W: number, H: number): void {
  const vSpan = new Int32Array(W * H);
  for (let x = 0; x < W; x++) {
    let y = 0;
    while (y < H) {
      if (!ink[y * W + x]) {
        y++;
        continue;
      }
      let y2 = y;
      while (y2 + 1 < H && ink[(y2 + 1) * W + x]) y2++;
      const len = y2 - y + 1;
      for (let k = y; k <= y2; k++) vSpan[k * W + x] = len;
      y = y2 + 1;
    }
  }

  // traça caminhos "quase horizontais" (passos dx 1–3, |dy| ≤ 2) e apaga
  // os pixels FINOS dos caminhos longos (≥ 26 px); corpos e pavios altos
  // (vSpan ≥ 4) atravessam o caminho sem ser apagados
  const visited = new Uint8Array(W * H);
  const gone = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i0 = y * W + x;
      if (!ink[i0] || visited[i0]) continue;
      const path: number[] = [];
      // para a direita
      let cx = x;
      let cy = y;
      for (;;) {
        path.push(cy * W + cx);
        visited[cy * W + cx] = 1;
        let bestJ = -1;
        let bestDy = 99;
        for (let dx = 1; dx <= 3; dx++) {
          const nx = cx + dx;
          if (nx >= W) break;
          for (let dy = -2; dy <= 2; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= H) continue;
            const j = ny * W + nx;
            if (ink[j] && !visited[j] && Math.abs(dy) < Math.abs(bestDy)) {
              bestJ = j;
              bestDy = dy;
            }
          }
          if (bestJ >= 0) break;
        }
        if (bestJ < 0) break;
        cx = bestJ % W;
        cy = (bestJ / W) | 0;
      }
      // para a esquerda
      cx = x;
      cy = y;
      for (;;) {
        let bestJ = -1;
        let bestDy = 99;
        for (let dx = 1; dx <= 3; dx++) {
          const nx = cx - dx;
          if (nx < 0) break;
          for (let dy = -2; dy <= 2; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= H) continue;
            const j = ny * W + nx;
            if (ink[j] && !visited[j] && Math.abs(dy) < Math.abs(bestDy)) {
              bestJ = j;
              bestDy = dy;
            }
          }
          if (bestJ >= 0) break;
        }
        if (bestJ < 0) break;
        cx = bestJ % W;
        cy = (bestJ / W) | 0;
        path.push(cy * W + cx);
        visited[cy * W + cx] = 1;
      }
      if (path.length >= 26) {
        for (const j of path) {
          if (vSpan[j] <= 3) gone[j] = 1;
        }
      }
    }
  }
  for (let i = 0; i < W * H; i++) if (gone[i]) ink[i] = 0;
}

/* Barras de volume e traços de subpainel: sem pavios e encostadas numa
   mesma linha de base — nunca são velas. */
function pruneBaselineJunk(candles: Candle[]): void {
  if (candles.length < 12) return;
  const wickOf = (c: Candle) => Math.max(c.h - Math.max(c.o, c.c), 0) + Math.max(Math.min(c.o, c.c) - c.l, 0);
  const bare = candles.filter((c) => wickOf(c) <= 1.5);
  const byLo = new Map<number, number>();
  for (const c of bare) {
    const key = Math.round(c.l / 3);
    byLo.set(key, (byLo.get(key) ?? 0) + 1);
  }
  const junkKeys = new Set<number>();
  for (const [k, n] of byLo) if (n >= 8) junkKeys.add(k);
  if (junkKeys.size === 0) return;
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    if (wickOf(c) <= 1.5 && junkKeys.has(Math.round(c.l / 3))) candles.splice(i, 1);
  }
}

function candlesFromInk(
  ink: Uint8Array,
  W: number,
  H: number,
  d: Uint8ClampedArray | Uint8Array | number[],
): { candles: Candle[]; dirConf: number } {
  const colInk = new Int32Array(W);
  const colRunTop = new Int32Array(W).fill(-1); // extremo vertical do run mais longo
  const colRunBottom = new Int32Array(W).fill(-1);
  const colRunLen = new Int32Array(W).fill(0);
  for (let x = 0; x < W; x++) {
    let n = 0;
    let run = 0;
    let runStart = -1;
    for (let y = 0; y < H; y++) {
      if (ink[y * W + x]) {
        n++;
        if (runStart < 0) runStart = y;
        run++;
        if (run > colRunLen[x]) {
          colRunLen[x] = run;
          colRunTop[x] = runStart;
          colRunBottom[x] = y;
        }
      } else {
        runStart = -1;
        run = 0;
      }
    }
    colInk[x] = n;
  }

  /* clusters de colunas: gap ≤ 1 sempre; além disso, só faz ponte se os
     dois flancos são FINOS (bordas de vela vazada/pavio) com runs que se
     sobrepoem — isso recompõe a vela vazada sem fundir vizinhas sólidas. */
  const groups: Array<[number, number]> = [];
  let g0 = -1;
  let g1 = -1;
  const flush = () => {
    if (g0 >= 0) groups.push([g0, g1]);
    g0 = -1;
    g1 = -1;
  };
  for (let x = 0; x < W; x++) {
    if (colInk[x] > 0) {
      if (g0 < 0) {
        g0 = x;
        g1 = x;
      } else {
        const gap = x - g1 - 1;
        const bridge = gap <= 1;
        if (bridge) {
          g1 = x;
        } else {
          flush();
          g0 = x;
          g1 = x;
        }
      }
    } else if (g0 >= 0 && x - g1 - 1 > 24) {
      flush();
    }
  }
  flush();

  /* fusão de grupos finos: bordas de vela vazada e pavios se fragmentam
     quando o interior é apagado; recompõe pela sobreposição vertical dos
     runs e anexa pedaços contidos no span (pavio interno). */
  interface G {
    x0: number;
    x1: number;
    top: number;
    bottom: number;
  }
  let gs: G[] = groups.map(([x0, x1]) => {
    let top = H;
    let bottom = -1;
    for (let x = x0; x <= x1; x++) {
      if (colRunTop[x] >= 0 && colRunTop[x] < top) top = colRunTop[x];
      if (colRunBottom[x] > bottom) bottom = colRunBottom[x];
    }
    return { x0, x1, top, bottom };
  });
  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < gs.length && !mergedAny; i++) {
      for (let j = i + 1; j < gs.length && !mergedAny; j++) {
        const A = gs[i];
        const B = gs[j];
        const gap = Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1) - 1;
        const span = Math.max(A.x1, B.x1) - Math.min(A.x0, B.x0) + 1;
        const overlap = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) + 1;
        const thinA = A.x1 - A.x0 <= 3;
        const thinB = B.x1 - B.x0 <= 3;
        // gap de vela vazada contém a coluna do pavio; gap entre velas é vazio
        let gapHasInk = false;
        for (let x = Math.min(A.x1, B.x1) + 1; x < Math.max(A.x0, B.x0); x++) {
          if (colInk[x] > 0) {
            gapHasInk = true;
            break;
          }
        }
        const byInterior = gap <= 24 && span <= 26 && thinA && thinB && overlap >= 4 && gapHasInk;
        // peça contida no span de outro (pavio interno de vela vazada)
        const vDist = Math.max(A.top - B.bottom, B.top - A.bottom);
        const contained =
          ((B.x0 >= A.x0 && B.x1 <= A.x1) || (A.x0 >= B.x0 && A.x1 <= B.x1)) &&
          (thinA || thinB) &&
          vDist <= 3;
        if (byInterior || contained) {
          gs[i] = {
            x0: Math.min(A.x0, B.x0),
            x1: Math.max(A.x1, B.x1),
            top: Math.min(A.top, B.top),
            bottom: Math.max(A.bottom, B.bottom),
          };
          gs.splice(j, 1);
          mergedAny = true;
        }
      }
    }
  }
  groups.length = 0;
  for (const g of gs) groups.push([g.x0, g.x1]);

  // separa clusters largos (velas grossas encostadas) nas emendas fracas
  const maxW = Math.max(24, Math.round(W * 0.1));
  const clusters: Array<[number, number]> = [];
  for (const [x0, x1] of groups) {
    /* Corta nas EMENDAS entre velas, aplicado a todos os grupos:
       (1) vão vazio de ≥2 colunas com massa de tinta dos dois lados (corpos
           reais). Vão com flancos isolados (1px) = interior de vela vazada
           com pavio apagado — não corta.
       (2) coluna fraca (regra antiga): tinta ≤1 com vizinhos ≤2.
       (3) picos do perfil de run vertical (colRunBottom−colRunTop): a coluna
           do pavio é pico (run h..l) ante os corpos (run do corpo). Corta no
           vale entre DOIS picos — uma vela isolada tem um pico só, nunca é
           cortada; velas encostadas sem vão vazio (o bug das 100 velas) se
           separam aqui. Sem isso, velas finíssimas fundiam num cluster
           gigante descartado por largura e a leitura saía "nenhum contorno". */
    const flankHasMass = (x: number, dir: -1 | 1): boolean => {
      for (let k = 1; k <= 2; k++) {
        const xx = x + dir * k;
        if (xx >= x0 && xx <= x1 && colInk[xx] > 0) return true;
      }
      return false;
    };
    const cuts: number[] = [x0 - 1];
    let runStart = -1;
    for (let x = x0; x <= x1 + 1; x++) {
      const empty = x <= x1 && colInk[x] === 0;
      if (empty) {
        if (runStart < 0) runStart = x;
        continue;
      }
      if (runStart >= 0) {
        const runLen = x - runStart;
        const mid = Math.floor((runStart + x - 1) / 2);
        const bothSidesMass = flankHasMass(runStart - 1, -1) && flankHasMass(x, 1);
        if (runLen >= 2 && bothSidesMass) cuts.push(mid);
        else if (runLen >= 1 && colInk[runStart - 1] <= 2 && colInk[x] <= 2) cuts.push(mid);
        runStart = -1;
      }
    }
    // picos de run vertical = centros de vela (pavio estende o run além do corpo)
    const runH: number[] = [];
    for (let x = x0; x <= x1; x++) runH.push(Math.max(0, colRunBottom[x] - colRunTop[x] + 1));
    const peaks: number[] = [];
    for (let i = 1; i < runH.length - 1; i++) {
      const v = runH[i];
      const l = runH[i - 1];
      const r = runH[i + 1];
      // máximo local estrito com margem mínima: o pavio estende o run além dos
      // ombros do corpo mesmo quando é curto (corpo alto + pavio de 1,2×).
      // run ≥8px: glifos de texto da interface (4-6px) não viram picos e não
      // fatiam blocos de texto em falsas velas.
      // margem relaxada para runs altos: micro-velas (zoom mínimo) têm wick
      // de 1px além do corpo — o pico vale assim mesmo quando o corpo está
      // encostado e o vão tem 1 coluna
      if (v > l && v > r && (v >= Math.min(l, r) + 2 || v >= 12) && v >= 8) {
        if (flankHasMass(x0 + i, -1) && flankHasMass(x0 + i, 1)) peaks.push(x0 + i);
      }
    }
    for (let p = 0; p < peaks.length - 1; p++) {
      let bestX = -1;
      let bestV = Infinity;
      for (let x = peaks[p] + 1; x < peaks[p + 1]; x++) {
        const v = runH[x - x0];
        if (v < bestV) {
          bestV = v;
          bestX = x;
        }
      }
      const minPeak = Math.min(runH[peaks[p] - x0], runH[peaks[p + 1] - x0]);
      // vale entre DOIS picos reais (cada pico tem corpo dos dois lados) é
      // emenda de vela — inclusive quando o vale é uma coluna vazia (vão de
      // 1px). Interiores de vela vazada não chegam aqui: suas bordas isoladas
      // não viram pico (sem massa dos dois lados).
      if (bestX >= 0 && bestV < minPeak) cuts.push(bestX);
    }
    cuts.push(x1 + 1);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i] + 1;
      const b = cuts[i + 1] - 1;
      if (b - a + 1 >= 2) clusters.push([a, b]);
    }
  }

  const candles: Candle[] = [];
  for (const [x0, x1] of clusters) {
    const width = x1 - x0 + 1;
    if (width > maxW * 1.6) continue;

    // por linha: extensão horizontal da tinta (span) e nº de pixels
    const rowSpan = new Int32Array(H).fill(0);
    const rowInk = new Int32Array(H).fill(0);
    let minY = H;
    let maxY = -1;
    for (let y = 0; y < H; y++) {
      let mn = W;
      let mx = -1;
      let n = 0;
      for (let x = x0; x <= x1; x++) {
        if (ink[y * W + x]) {
          if (x < mn) mn = x;
          if (x > mx) mx = x;
          n++;
        }
      }
      rowSpan[y] = n > 0 ? mx - mn + 1 : 0;
      rowInk[y] = n;
      if (n > 0) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxY < 0) continue;
    const height = maxY - minY + 1;
    if (width > W * 0.045 && height > H * 0.5) continue;
    if (width <= 3 && height > H * 0.75) continue; // borda/linha vertical da interface (quase cheia)

    /* Ilhas verticais: o cluster pode conter a vela E a barra de volume (ou
       traço de subpainel) abaixo dela, separados por um vão — cada ilha vira
       uma vela candidata própria (a barra é descartada depois como lixo de
       linha de base). Sem isso, corpos pequenos perdem para a barra no
       fallback de doji e a medição sai no vão vazio. */
    const islands: Array<[number, number]> = [];
    {
      let yA = -1;
      let gap = 0;
      for (let y = minY; y <= maxY; y++) {
        if (rowInk[y] > 0) {
          if (yA < 0) yA = y;
          gap = 0;
        } else if (yA >= 0) {
          gap++;
          if (gap >= 4) {
            islands.push([yA, y - gap]);
            yA = -1;
            gap = 0;
          }
        }
      }
      if (yA >= 0) islands.push([yA, maxY]);
    }
    if (islands.length === 0 || islands.length > 4) continue;

    for (const [yTopI, yBotI] of islands) {
    // corpo = maior sequência de linhas com span ≥ metade da largura do cluster
    // (funciona em vela sólida E vazada — o span atravessa o interior vazio)
    const spanNeed = Math.max(2, Math.round(width * 0.5));
    let bodyTop = -1;
    let bodyBottom = -1;
    let bestRun = 0;
    let runStart = -1;
    for (let y = yTopI; y <= yBotI; y++) {
      const isBodyRow = rowSpan[y] >= spanNeed && rowInk[y] >= 2;
      if (isBodyRow) {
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
    if (bodyTop < 0) {
      // vela doji: sem corpo largo — usa a faixa central entre os extremos
      const mid = Math.round((yTopI + yBotI) / 2);
      bodyTop = Math.min(Math.max(yTopI, mid - 1), yBotI);
      bodyBottom = Math.max(Math.min(yBotI, mid + 1), yTopI);
    }

    // pavios: extensão contígua a partir das bordas do corpo, só em linhas finas
    // (linhas de grade têm span largo → param o pavio imediatamente)
    let wickTop = bodyTop;
    let emptyRun = 0;
    for (let y = bodyTop - 1; y >= yTopI; y--) {
      if (rowInk[y] === 0) {
        emptyRun++;
        if (emptyRun > 2) break; // tolera micro-quebras (anti-alias/vazada)
        continue;
      }
      emptyRun = 0;
      if (rowSpan[y] > Math.max(4, width * 0.7)) break;
      wickTop = y;
    }
    let wickBottom = bodyBottom;
    emptyRun = 0;
    for (let y = bodyBottom + 1; y <= yBotI; y++) {
      if (rowInk[y] === 0) {
        emptyRun++;
        if (emptyRun > 2) break;
        continue;
      }
      emptyRun = 0;
      if (rowSpan[y] > Math.max(4, width * 0.7)) break;
      wickBottom = y;
    }

    // cor média + densidade de preenchimento do corpo (direção em velas vazadas)
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sn = 0;
    let bodyInk = 0;
    let bx0 = W;
    let bx1 = -1;
    for (let y = bodyTop; y <= bodyBottom; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = y * W + x;
        if (ink[idx]) {
          sr += d[idx * 4];
          sg += d[idx * 4 + 1];
          sb += d[idx * 4 + 2];
          sn++;
          bodyInk++;
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
        }
      }
    }
    const area = (bodyBottom - bodyTop + 1) * Math.max(1, bx1 - bx0 + 1);
    const fillDensity = bodyInk / area;

    const v = (y: number) => H - y; // pixel → preço (mais alto = maior preço)
    const cd: ExtCandle = {
      x: (x0 + x1) / 2,
      o: 0,
      h: v(wickTop),
      l: v(wickBottom),
      c: 0,
      bullish: true,
      body: 0,
      wickUp: 0,
      wickDown: 0,
    };
    cd._r = sn ? sr / sn : 0;
    cd._g = sn ? sg / sn : 0;
    cd._b = sn ? sb / sn : 0;
    cd._bt = v(bodyTop);
    cd._bb = v(bodyBottom);
    cd._fd = fillDensity;
    candles.push(cd);
    }
  }

  // remove ruído fora da cadência (pílulas/badges da interface)
  candles.sort((a, b) => a.x - b.x);
  // dedup por x: ilhas verticais partem a mesma vela em pedaços no mesmo x —
  // fica o mais alto (range completo); os pedaços virariam velas extras
  candles.sort((a, b) => a.x - b.x || b.h - b.l - (a.h - a.l));
  for (let i = candles.length - 1; i > 0; i--) {
    if (Math.abs(candles[i].x - candles[i - 1].x) <= 1) candles.splice(i, 1);
  }
  const spaced = pruneNoise(candles);

  const dirConf = assignDirections(spaced);

  // preenche o/c/body a partir da direção
  for (const cd of spaced) {
    const ext = cd as ExtCandle;
    const bodyTop = ext._bt ?? cd.h;
    const bodyBottom = ext._bb ?? cd.l;
    cd.o = cd.bullish ? bodyBottom : bodyTop;
    cd.c = cd.bullish ? bodyTop : bodyBottom;
    cd.body = Math.abs(cd.c - cd.o);
    cd.wickUp = cd.h - Math.max(cd.o, cd.c);
    cd.wickDown = Math.min(cd.o, cd.c) - cd.l;
  }

  return { candles: spaced, dirConf };
}

/* Cadência: mantém só clusters na grade regular de velas (remove
   pílulas/badges fora de cadência). */
function pruneNoise(candles: Candle[]): Candle[] {
  if (candles.length < 5) return candles;
  const xs = candles.map((c) => c.x);
  const gaps: number[] = [];
  for (let i = 1; i < xs.length; i++) gaps.push(xs[i] - xs[i - 1]);

  // passo dominante (menor gap mais frequente)
  const hist = new Map<number, number>();
  for (const g of gaps) {
    const k = Math.max(2, Math.round(g));
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  let step = 0;
  let stepCount = 0;
  for (const [k, c] of hist) {
    if (c > stepCount || (c === stepCount && k < step)) {
      step = k;
      stepCount = c;
    }
  }
  if (step < 2 || stepCount < Math.max(2, Math.floor(candles.length * 0.2))) {
    // sem cadência clara — remove apenas isolados óbvios
    const medGap = gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)] || 1;
    return candles.filter((c, i) => {
      const left = i > 0 ? c.x - candles[i - 1].x : Infinity;
      const right = i < candles.length - 1 ? candles[i + 1].x - c.x : Infinity;
      return Math.min(left, right) <= medGap * 2.8;
    });
  }

  // melhor fase da grade
  let bestPhase = 0;
  let bestScore = Infinity;
  for (let phase = 0; phase < step; phase++) {
    let score = 0;
    for (const x of xs) {
      const rel = ((x - phase) % step + step) % step;
      score += Math.min(rel, step - rel);
    }
    if (score < bestScore) {
      bestScore = score;
      bestPhase = phase;
    }
  }
  // tolerância 0.5×passo: o x medido de velas finíssimas tem jitter de ±2px
  // (corpo desenhado com 5 colunas); a fase de grade serve para soltar lixo
  // entre as velas, não para derrubar velas reais fora de fase — e se o
  // filtro quer remover mais de 30%, ele é que está errado.
  const tol = step * 0.5;
  const keep = candles.filter((c) => {
    const rel = ((c.x - bestPhase) % step + step) % step;
    const off = Math.min(rel, step - rel);
    return off <= tol;
  });
  return keep.length >= Math.max(6, Math.floor(candles.length * 0.7)) ? keep : candles;
}

function assignDirections(candles: Candle[]): number {
  const pts = candles.map((c) => c as ExtCandle).filter((c) => c._r !== undefined);
  if (pts.length === 0) return 0;
  const warmth = (c: ExtCandle) => (c._r ?? 0) - (c._b ?? 0);
  const lum = (c: ExtCandle) => 0.2126 * (c._r ?? 0) + 0.7152 * (c._g ?? 0) + 0.0722 * (c._b ?? 0);

  // extremos robustos (quantis) — um cluster contaminado por texto não
  // pode virar o extremo e decidir o rumo de todas as velas
  const byWarm = pts.slice().sort((a, b) => warmth(a) - warmth(b));
  const q = (arr: ExtCandle[], f: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.round((arr.length - 1) * f)))];
  const warm = q(byWarm, 0.85);
  const cold = q(byWarm, 0.15);

  if (warmth(warm) - warmth(cold) < 12) {
    // monocromático: luminância (branco=alta/preto=baixa) ou preenchimento
    // (vazada=alta/sólida=baixa — padrão MT5/TradingView)
    const byLum = pts.slice().sort((a, b) => lum(a) - lum(b));
    const bright = q(byLum, 0.85);
    const dark = q(byLum, 0.15);
    const lumSpread = lum(bright) - lum(dark);
    const fds = pts.map((p) => p._fd ?? 1);
    const fdSpread = Math.max(...fds) - Math.min(...fds);

    if (lumSpread >= 10) {
      const dist2 = (a: ExtCandle, b: ExtCandle) =>
        (a._r! - b._r!) ** 2 + (a._g! - b._g!) ** 2 + (a._b! - b._b!) ** 2;
      for (const c of pts) c.bullish = dist2(c, bright) <= dist2(c, dark);
      return 0.55;
    }
    if (fdSpread >= 0.15) {
      const midFd = (Math.max(...fds) + Math.min(...fds)) / 2;
      for (const p of pts) p.bullish = (p._fd ?? 1) <= midFd; // vazada = alta
      return 0.6;
    }
    // monocromático sem luminância/preenchimento: usa a MESMA convenção do
    // caso de 2 classes (quente = baixa, fria = alta). Um gráfico todo
    // vermelho é todo de baixa; todo verde, todo de alta.
    const medianWarm = q(byWarm, 0.5);
    const monoBull = warmth(medianWarm) < 0;
    for (const c of candles) c.bullish = monoBull;
    return 0.35;
  }

  // k-means leve (3 iterações) nas cores dos corpos
  let cr = [warm._r!, cold._r!];
  let cg = [warm._g!, cold._g!];
  let cb = [warm._b!, cold._b!];
  const assign = new Array<number>(pts.length).fill(0);
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const d0 = (p._r! - cr[0]) ** 2 + (p._g! - cg[0]) ** 2 + (p._b! - cb[0]) ** 2;
      const d1 = (p._r! - cr[1]) ** 2 + (p._g! - cg[1]) ** 2 + (p._b! - cb[1]) ** 2;
      assign[i] = d0 <= d1 ? 0 : 1;
    }
    const sum = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (let i = 0; i < pts.length; i++) {
      const s = sum[assign[i]];
      s[0] += pts[i]._r!;
      s[1] += pts[i]._g!;
      s[2] += pts[i]._b!;
      s[3]++;
    }
    for (let k = 0; k < 2; k++) {
      if (sum[k][3] > 0) {
        cr[k] = sum[k][0] / sum[k][3];
        cg[k] = sum[k][1] / sum[k][3];
        cb[k] = sum[k][2] / sum[k][3];
      }
    }
  }
  const w0 = cr[0] - cb[0];
  const w1 = cr[1] - cb[1];
  let bullClass: number;
  if (Math.abs(w0 - w1) >= 8) bullClass = w0 < w1 ? 0 : 1;
  else
    bullClass =
      0.2126 * cr[0] + 0.7152 * cg[0] + 0.0722 * cb[0] > 0.2126 * cr[1] + 0.7152 * cg[1] + 0.0722 * cb[1] ? 0 : 1;

  for (let i = 0; i < pts.length; i++) pts[i].bullish = assign[i] === bullClass;

  const sep = Math.sqrt((cr[0] - cr[1]) ** 2 + (cg[0] - cg[1]) ** 2 + (cb[0] - cb[1]) ** 2);

  /* Cores aprendidas: com duas cores dominantes bem separadas, um corpo
     longe de AMBAS é ruído (texto, borda, reflexo) — não é vela.
     Isso tira o "barulho" da identificação sem tocar nas velas reais. */
  if (pts.length >= 10 && sep >= 25) {
    const maxD = sep * 1.15;
    for (let i = candles.length - 1; i >= 0; i--) {
      const c = candles[i] as ExtCandle;
      if (c._r === undefined) continue;
      const d0 = Math.sqrt((c._r - cr[0]) ** 2 + (c._g! - cg[0]) ** 2 + (c._b! - cb[0]) ** 2);
      const d1 = Math.sqrt((c._r - cr[1]) ** 2 + (c._g! - cg[1]) ** 2 + (c._b! - cb[1]) ** 2);
      if (Math.min(d0, d1) > maxD) candles.splice(i, 1);
    }
  }
  return clamp(0.35 + (sep / 120) * 0.6, 0.1, 0.95);
}

function scoreQuality(candles: Candle[], dirConf: number): number {
  if (candles.length === 0) return 0;
  const gaps: number[] = [];
  for (let i = 1; i < candles.length; i++) gaps.push(candles[i].x - candles[i - 1].x);
  const sortedG = gaps.slice().sort((a, b) => a - b);
  const medGap = sortedG.length ? sortedG[sortedG.length >> 1] : 10;
  // p10 do gap ≈ espaçamento real entre velas vizinhas (subconjuntos com velas
  // faltando têm o dobro do p10; lixo tem p10 minúsculo)
  const gapP10 = sortedG.length ? sortedG[Math.floor(sortedG.length * 0.1)] : medGap;
  const dev = gaps.length
    ? gaps.reduce((acc, g) => acc + Math.abs(g - medGap), 0) / gaps.length / Math.max(medGap, 1)
    : 1;
  const heights = candles.map((c) => Math.abs(c.h - c.l)).sort((a, b) => a - b);
  const medH = heights[heights.length >> 1] || 0;
  const firstX = candles[0].x;
  const lastX = candles[candles.length - 1].x;
  const expected = Math.max(candles.length, (lastX - firstX) / Math.max(gapP10, 2) + 1);
  const complete = clamp(candles.length / expected, 0, 1);
  const regScore = clamp(1 - Math.min(1, dev), 0, 1);
  const sizeScore = clamp(medH / 40, 0, 1); // texto/borão tem poucos px de altura
  return clamp(22 + complete * 36 + regScore * 10 + dirConf * 12 + sizeScore * 18, 5, 97);
}

/* ------------------------------------------------------------
   Wrapper de navegador: desenha o print em canvas e chama o núcleo.
   Tenta 3 escalas (prints têm zooms diferentes) e fica com a melhor.
   ------------------------------------------------------------ */
export function extractCandles(img: HTMLImageElement): ChartReading {
  const W0 = img.naturalWidth || img.width;
  const H0 = img.naturalHeight || img.height;
  if (!W0 || !H0) {
    return {
      ok: false,
      reason: "Imagem inválida — não consegui ler as dimensões do print.",
      candles: [],
      quality: 0,
    };
  }

  const scales = [1, 0.62, 1.4];
  let best: ChartReading | null = null;

  for (const s of scales) {
    const scale = Math.min(s, 900 / W0, 560 / H0);
    const W = Math.max(120, Math.round(W0 * scale));
    const H = Math.max(90, Math.round(H0 * scale));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return {
        ok: false,
        reason: "Canvas indisponível nesta sessão.",
        candles: [],
        quality: 0,
      };
    }
    ctx.drawImage(img, 0, 0, W, H);
    const { data } = ctx.getImageData(0, 0, W, H);
    const reading = extractCandlesFromImageData({ width: W, height: H, data });
    // prefere uma leitura que PASSOU na verificação de gráfico (rodada 23)
    const bestOk = best?.verify?.isChart ?? false;
    const thisOk = reading.verify?.isChart ?? false;
    if (
      !best ||
      (thisOk && !bestOk) ||
      (thisOk === bestOk &&
        (reading.candles.length > best.candles.length ||
          (reading.candles.length === best.candles.length && reading.quality > best.quality)))
    ) {
      best = reading;
    }
    if (best.ok && best.verify?.isChart !== false && best.candles.length >= 15 && best.quality >= 60) break;
  }

  return (
    best ?? {
      ok: false,
      reason: "Não identifiquei as velas neste print.",
      candles: [],
      quality: 0,
    }
  );
}

/* ---------------- indicadores derivados dos closes ---------------- */

export interface Indicators {
  rsi: number;
  ema9: number;
  ema21: number;
  emaFastAbove: boolean;
  momentum: number;
  /** Elder Impulse: inclinação da EMA13 e variação do histograma MACD(12,26,9) */
  ema13Slope: number;
  histNow: number;
  histPrev: number;
}

/** Série do histograma MACD(12,26,9) — base do Impulso de Elder. */
export function macdHistogramSeries(closes: number[]): number[] {
  const e12 = emaSeries(closes, 12);
  const e26 = emaSeries(closes, 26);
  const macd = closes.map((_, i) => (e12[i] ?? 0) - (e26[i] ?? 0));
  const signal = emaSeries(macd, 9);
  return macd.map((v, i) => v - (signal[i] ?? 0));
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
  const e13 = emaSeries(closes, 13);
  const e21 = emaSeries(closes, 21);
  const hist = macdHistogramSeries(closes);
  const last = closes.length - 1;
  return {
    rsi: rsiValue(closes),
    ema9: e9[last] ?? 0,
    ema21: e21[last] ?? 0,
    emaFastAbove: (e9[last] ?? 0) >= (e21[last] ?? 0),
    momentum: ((e9[last] ?? 0) - (e21[last] ?? 0)) / 100,
    ema13Slope: (e13[last] ?? 0) - (e13[Math.max(0, last - 1)] ?? 0),
    histNow: hist[last] ?? 0,
    histPrev: hist[Math.max(0, last - 1)] ?? 0,
  };
}
