/* ============================================================
   RENDERIZADOR DE GRÁFICOS SINTÉTICOS (Node + sharp)
   Usado SÓ para medir as camadas de visão do site (gate "é gráfico?",
   volume relativo e leitura do eixo de preço). Nada aqui roda no site.

   Desenha candles reais em pixels com tema/estilo configurável, painel de
   volume opcional e rótulos de preço no eixo — o que permite comparar o que
   o extrator DEVOLVE com o que foi DESENHADO (verdade de referência).
   ============================================================ */
import sharp from "sharp";

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export const THEMES = {
  dark: { bg: [14, 8, 24], grid: [34, 24, 54], up: [94, 234, 212], down: [244, 114, 182], text: [206, 190, 235], vol: [96, 78, 140] },
  light: { bg: [248, 248, 250], grid: [222, 222, 232], up: [16, 148, 110], down: [200, 40, 70], text: [60, 60, 70], vol: [170, 176, 196] },
  navy: { bg: [8, 18, 40], grid: [26, 44, 76], up: [56, 189, 248], down: [251, 146, 60], text: [180, 200, 230], vol: [60, 90, 140] },
  black: { bg: [0, 0, 0], grid: [26, 26, 26], up: [38, 166, 154], down: [239, 83, 80], text: [210, 210, 210], vol: [70, 70, 70] },
};

function blank(W, H, rgb) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    d[i * 4] = rgb[0];
    d[i * 4 + 1] = rgb[1];
    d[i * 4 + 2] = rgb[2];
    d[i * 4 + 3] = 255;
  }
  return d;
}

const put = (d, W, H, x, y, rgb) => {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  d[i] = rgb[0];
  d[i + 1] = rgb[1];
  d[i + 2] = rgb[2];
  d[i + 3] = 255;
};

const rect = (d, W, H, x0, y0, x1, y1, rgb) => {
  for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) put(d, W, H, x, y, rgb);
};

/**
 * Desenha um gráfico de candles.
 * candles: [{o,h,l,c}] em unidades de preço
 */
export async function renderChart({
  candles,
  theme = "dark",
  width = 900,
  height = 560,
  volume = false,
  axis = true,
  grid = true,
  hollow = false,
  chrome = false,
  realism = 0.6,
  spacing = 0,
  priceDigits = 4,
  seed = 1,
  jitter = 0,
}) {
  const T = THEMES[theme] ?? THEMES.dark;
  const axisW = axis ? 78 : 8;
  const volH = volume ? Math.round(height * 0.18) : 0;
  const plotW = width - axisW - 6;
  const plotH = height - volH - 26;
  const W = width;
  const H = height;
  const d = blank(W, H, T.bg);
  let rs = (seed * 2654435761) >>> 0;
  const rnd = () => {
    rs = (rs * 1664525 + 1013904223) >>> 0;
    return rs / 4294967296;
  };

  // faixa de preço (com folga de 6%)
  let hi = -Infinity;
  let lo = Infinity;
  for (const c of candles) {
    hi = Math.max(hi, c.h);
    lo = Math.min(lo, c.l);
  }
  const pad = (hi - lo) * 0.06 || 1;
  hi += pad;
  lo -= pad;
  const yOf = (p) => 12 + ((hi - p) / (hi - lo)) * (plotH - 12);

  // grade horizontal + rótulos do eixo
  const ticks = 6;
  for (let i = 0; i < ticks; i++) {
    const p = lo + ((hi - lo) * i) / (ticks - 1);
    const y = yOf(p);
    if (grid) for (let x = 0; x < W - axisW; x++) put(d, W, H, x, y, T.grid);
    if (axis) {
      // marcador do eixo
      for (let x = W - axisW; x < W - axisW + 6; x++) put(d, W, H, x, y, T.text);
    }
  }

  const n = candles.length;
  const slot = (plotW - 12) / n;
  const bodyW = Math.max(2, Math.min(26, Math.round(slot * 0.62)));
  const xOf = (i) => 6 + (i + 0.5) * slot;

  // keyframe do volume (relativo) — barras no painel inferior
  const volBase = H - 8;
  const volTop = volBase - volH + 10;

  candles.forEach((c, i) => {
    const x = xOf(i);
    const col = c.c >= c.o ? T.up : T.down;
    const jx = jitter ? (rnd() * 2 - 1) * jitter : 0;
    const yH = yOf(c.h);
    const yL = yOf(c.l);
    const yO = yOf(c.o);
    const yC = yOf(c.c);
    // pavios (2 px, como nos gráficos reais)
    for (let y = yH; y <= yL; y++) {
      put(d, W, H, x - 1 + jx, y, col);
      put(d, W, H, x + jx, y, col);
    }
    // corpo
    const top = Math.min(yO, yC);
    const bot = Math.max(yO, yC);
    if (hollow) {
      for (let y = top; y <= bot; y++) {
        put(d, W, H, x - bodyW / 2 + jx, y, col);
        put(d, W, H, x + bodyW / 2 + jx, y, col);
      }
      for (let xx = x - bodyW / 2; xx <= x + bodyW / 2; xx++) {
        put(d, W, H, xx + jx, top, col);
        put(d, W, H, xx + jx, bot, col);
      }
    } else {
      rect(d, W, H, x - bodyW / 2, top, x + bodyW / 2, bot, col);
    }
    if (volume) {
      const v = c.v ?? 0.3 + 0.7 * Math.abs(c.c - c.o) + 0.15 * rnd();
      const vh = Math.max(2, Math.round(v * (volBase - volTop)));
      rect(d, W, H, x - bodyW / 2, volBase - vh, x + bodyW / 2, volBase, T.vol);
    }
  });

  // separador do painel de volume
  if (volume) for (let x = 0; x < W - axisW; x++) put(d, W, H, x, volBase - volH + 4, T.grid);

  // moldura de corretora (barra de ferramentas + rodapé) — realismo
  if (chrome) {
    const bar = T.bg.map((v) => clamp255(v * 1.5 + 12));
    const accent = T.grid.map((v) => clamp255(v * 1.6 + 10));
    rect(d, W, H, 0, 0, W - 1, 28, bar);
    rect(d, W, H, 0, H - 2, W - 1, H - 1, accent);
    // "botões" da barra
    for (let i = 0; i < 9; i++) {
      const x0 = 10 + i * 46;
      rect(d, W, H, x0, 9, x0 + 30, 19, accent);
    }
    // abas de tempo gráfico
    for (let i = 0; i < 5; i++) {
      const x0 = W - 250 + i * 44;
      rect(d, W, H, x0, 9, x0 + 34, 19, i === 1 ? T.up : accent);
    }
  }

  // rótulos de preço via SVG (texto) — só depois do desenho dos pixels
  let img = sharp(Buffer.from(d), { raw: { width: W, height: H, channels: 4 } });
  if (axis) {
    const labels = [];
    for (let i = 0; i < ticks; i++) {
      const p = lo + ((hi - lo) * i) / (ticks - 1);
      labels.push(`<text x="${W - axisW + 10}" y="${(yOf(p) + 5).toFixed(1)}" font-family="DejaVu Sans, sans-serif" font-size="13" fill="rgb(${T.text.join(",")})">${p.toFixed(priceDigits)}</text>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${labels.join("")}</svg>`;
    img = img.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]);
  }
  let { data, info } = await img.raw().toBuffer({ resolveWithObject: true });

  /* REALISMO: prints reais têm gradiente, ruído de compressão e texto
     anti-serializado. Sem isso o modelo aprende um "gráfico de laboratório"
     que não existe na tela do usuário. */
  if (realism > 0) {
    const amp = 26 * realism;
    for (let y = 0; y < info.height; y++) {
      const g = Math.round((y / info.height - 0.5) * amp);
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * 4;
        const nz = Math.round((((x * 928371 + y * 1299709) % 13) - 6) * realism);
        data[i] = clamp255(data[i] + g + nz);
        data[i + 1] = clamp255(data[i + 1] + g + nz);
        data[i + 2] = clamp255(data[i + 2] + g + nz);
      }
    }
    const q = Math.round(88 - 26 * realism);
    const jpg = await sharp(Buffer.from(data), { raw: { width: info.width, height: info.height, channels: 4 } }).jpeg({ quality: q }).toBuffer();
    ({ data, info } = await sharp(jpg).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
  }
  return { data, width: info.width, height: info.height, meta: { lo, hi, n, theme, volume } };
}

/* ---------------- imagens que NÃO são gráfico (negativos) ---------------- */

/** ruído/foto sintética: gradiente + manchas (pele, paisagem, parede) */
export async function renderBlobs({ width = 900, height = 560, seed = 7, colors = [[120, 90, 60], [80, 60, 40], [200, 170, 130]] } = {}) {
  const W = width;
  const H = height;
  const d = blank(W, H, colors[0]);
  let rs = seed >>> 0 || 7;
  const rnd = () => {
    rs = (rs * 1103515245 + 12345) >>> 0;
    return rs / 4294967296;
  };
  // gradiente suave
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = (x / W) * 0.5 + (y / H) * 0.5;
      const c = colors[0].map((v, k) => clamp255(v * (1 - t * 0.5) + colors[1][k] * t * 0.5));
      put(d, W, H, x, y, c);
    }
  // manchas orgânicas (elipses irregulares)
  for (let b = 0; b < 60; b++) {
    const cx = rnd() * W;
    const cy = rnd() * H;
    const rx = 6 + rnd() * 70;
    const ry = 6 + rnd() * 60;
    const col = colors[Math.floor(rnd() * colors.length)].map((v, k) => clamp255(v * (0.6 + rnd() * 0.8) + (k === 0 ? 12 : 0)));
    for (let y = Math.max(0, cy - ry); y < Math.min(H, cy + ry); y++)
      for (let x = Math.max(0, cx - rx); x < Math.min(W, cx + rx); x++) {
        const q = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (q <= 1) put(d, W, H, x, y, col);
      }
  }
  // granulado (textura de foto)
  for (let i = 0; i < W * H; i++) {
    const g = (rnd() * 2 - 1) * 18;
    d[i * 4] = clamp255(d[i * 4] + g);
    d[i * 4 + 1] = clamp255(d[i * 4 + 1] + g);
    d[i * 4 + 2] = clamp255(d[i * 4 + 2] + g);
  }
  const { data, info } = await sharp(Buffer.from(d), { raw: { width: W, height: H, channels: 4 } }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** página de texto: linhas de "letras" em fundo claro */
export async function renderTextPage({ width = 900, height = 560, seed = 11 } = {}) {
  const W = width;
  const H = height;
  const d = blank(W, H, [250, 249, 245]);
  let rs = seed >>> 0 || 11;
  const rnd = () => {
    rs = (rs * 1103515245 + 12345) >>> 0;
    return rs / 4294967296;
  };
  const ink = [30, 30, 36];
  for (let line = 0; line < 30; line++) {
    const y0 = 24 + line * 17;
    let x = 40;
    while (x < W - 60) {
      const wlen = 18 + rnd() * 70;
      const hgt = 6 + rnd() * 5;
      for (let y = 0; y < hgt; y++) for (let xx = 0; xx < wlen; xx++) if (rnd() > 0.18) put(d, W, H, x + xx, y0 + y, ink);
      x += wlen + 6;
    }
  }
  const { data, info } = await sharp(Buffer.from(d), { raw: { width: W, height: H, channels: 4 } }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** ruído puro — o caso mais hostil */
export async function renderNoise({ width = 640, height = 400, seed = 3 } = {}) {
  const W = width;
  const H = height;
  const d = blank(W, H, [128, 128, 128]);
  let rs = seed >>> 0 || 3;
  const rnd = () => {
    rs = (rs * 1664525 + 1013904223) >>> 0;
    return rs / 4294967296;
  };
  for (let i = 0; i < W * H; i++) {
    const v = clamp255(rnd() * 255);
    d[i * 4] = v;
    d[i * 4 + 1] = clamp255(v * 0.9 + rnd() * 20);
    d[i * 4 + 2] = clamp255(v * 0.8 + rnd() * 30);
    d[i * 4 + 3] = 255;
  }
  const { data, info } = await sharp(Buffer.from(d), { raw: { width: W, height: H, channels: 4 } }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** série de candles sintética com tendência + ruído (para os positivos) */
export function makeSeries(n = 60, { start = 100, drift = 0.15, vol = 0.8, seed = 5, volume = false, volBurst = -1 } = {}) {
  let rs = seed >>> 0 || 5;
  const rnd = () => {
    rs = (rs * 1664525 + 1013904223) >>> 0;
    return rs / 4294967296;
  };
  const out = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    const o = p;
    const c = o + drift + (rnd() * 2 - 1) * vol;
    const h = Math.max(o, c) + rnd() * vol * 0.9;
    const l = Math.min(o, c) - rnd() * vol * 0.9;
    const v = volume ? (i === volBurst ? 1 : 0.15 + rnd() * 0.5) : undefined;
    out.push({ o, h, l, c, v });
    p = c;
  }
  return out;
}

/** livro de ofertas (tabela de números com células coloridas) — NÃO é gráfico */
export async function renderOrderBook({ width = 900, height = 560, seed = 31 } = {}) {
  const W = width;
  const H = height;
  const bg = [16, 20, 28];
  const d = blank(W, H, bg);
  let rs = seed >>> 0 || 31;
  const rnd = () => {
    rs = (rs * 1664525 + 1013904223) >>> 0;
    return rs / 4294967296;
  };
  const rows = 22;
  const rowH = Math.floor((H - 60) / rows);
  const svgRows = [];
  for (let r = 0; r < rows; r++) {
    const y = 46 + r * rowH;
    const isAsk = r < rows / 2;
    const cell = isAsk ? [200, 60, 80] : [40, 170, 120];
    // barra de profundidade (célula colorida) com largura variável
    const wbar = Math.round((0.25 + rnd() * 0.6) * (W - 220));
    rect(d, W, H, 200, y, 200 + wbar, y + rowH - 2, cell);
    const price = (42000 + (rows / 2 - r) * 1.5).toFixed(2);
    const amt = (rnd() * 2).toFixed(4);
    const tot = (rnd() * 900).toFixed(2);
    svgRows.push(
      `<text x="14" y="${y + rowH - 5}" font-family="DejaVu Sans Mono, monospace" font-size="13" fill="#dfe6f0">${price}</text>` +
        `<text x="330" y="${y + rowH - 5}" font-family="DejaVu Sans Mono, monospace" font-size="13" fill="#ffffff">${amt}</text>` +
        `<text x="700" y="${y + rowH - 5}" font-family="DejaVu Sans Mono, monospace" font-size="13" fill="#dfe6f0">${tot}</text>`,
    );
  }
  // cabeçalho
  rect(d, W, H, 0, 0, W - 1, 34, [24, 30, 42]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <text x="14" y="24" font-family="DejaVu Sans" font-size="15" fill="#9fb3cc">Ordens · BTC/USDT</text>
    <text x="330" y="24" font-family="DejaVu Sans" font-size="12" fill="#8fa4bd">Quantidade (BTC)</text>
    <text x="700" y="24" font-family="DejaVu Sans" font-size="12" fill="#8fa4bd">Total</text>
    ${svgRows.join("")}
  </svg>`;
  const { data, info } = await sharp(Buffer.from(d), { raw: { width: W, height: H, channels: 4 } })
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** editor de código (fundo escuro, tokens coloridos, numeração de linha) */
export async function renderCode({ width = 900, height = 560, seed = 41 } = {}) {
  const W = width;
  const H = height;
  const d = blank(W, H, [30, 33, 40]);
  let rs = seed >>> 0 || 41;
  const rnd = () => {
    rs = (rs * 1664525 + 1013904223) >>> 0;
    return rs / 4294967296;
  };
  const tokenColors = [[198, 120, 221], [97, 175, 239], [152, 195, 121], [229, 192, 123], [171, 178, 191], [86, 182, 194]];
  const lineH = 20;
  for (let line = 0; line < Math.floor((H - 30) / lineH); line++) {
    const y = 22 + line * lineH;
    // numeração
    for (let k = 0; k < 3; k++) rect(d, W, H, 12 + k * 4, y + 3, 14 + k * 4, y + 11, [90, 96, 110]);
    let x = 60 + Math.round(rnd() * 3) * 12;
    const tokens = 2 + Math.floor(rnd() * 5);
    for (let t = 0; t < tokens && x < W - 40; t++) {
      const wlen = 8 + Math.round(rnd() * 46);
      rect(d, W, H, x, y + 5, x + wlen, y + 12, tokenColors[Math.floor(rnd() * tokenColors.length)]);
      x += wlen + 6;
    }
  }
  // faixa lateral (minimapa/breadcrumb)
  rect(d, W, H, W - 46, 0, W - 1, H - 1, [26, 28, 34]);
  const { data, info } = await sharp(Buffer.from(d), { raw: { width: W, height: H, channels: 4 } }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
