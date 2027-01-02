export interface Asset {
  id: string;
  name: string;
  symbol: string;
  icon: "pulse" | "bitcoin" | "eth" | "sol" | "bnb" | "xrp";
}

import type { JarvisReport } from "./engine";

export const ASSETS: Asset[] = [
  { id: "general", name: "Análise Geral", symbol: "GLOBAL", icon: "pulse" },
  { id: "bitcoin", name: "Bitcoin", symbol: "BTC", icon: "bitcoin" },
  { id: "ethereum", name: "Ethereum", symbol: "ETH", icon: "eth" },
  { id: "solana", name: "Solana", symbol: "SOL", icon: "sol" },
  { id: "bnb", name: "Binance Coin", symbol: "BNB", icon: "bnb" },
  { id: "xrp", name: "XRP", symbol: "XRP", icon: "xrp" },
];

export interface Metrics {
  width: number;
  height: number;
  bytes: number;
  sharpness: number;
  contrast: number;
  quality: number;
  confidence: number;
}

export interface CheckItem {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface AnalysisRecord {
  id: string;
  assetId: string;
  assetName: string;
  fileName: string;
  timestamp: number;
  metrics: Metrics;
  checks: CheckItem[];
  approved: boolean;
  reasons: string[];
  report: JarvisReport | null;
  thumbnail: string;
}

/* Etapas da análise — cada uma corresponde a uma operação REAL do fluxo
   (rodada 24). Antes havia 7 etapas animadas por temporizador, incluindo
   "Detectando timeframe" (o site nunca leu timeframe de print) e a análise
   de verdade só começava depois da última. Agora a ordem é a ordem em que
   o trabalho acontece, e quem manda no progresso é o trabalho. */
export type PipelineEtapa = "carregar" | "extrair" | "conferir" | "analisar" | "registrar";

export const PIPELINE_STEPS: { id: PipelineEtapa; label: string; hint: string }[] = [
  { id: "carregar", label: "Carregando o print", hint: "decodificando a imagem enviada" },
  { id: "extrair", label: "Lendo velas do gráfico", hint: "pixels → corpos, pavios e volume" },
  { id: "conferir", label: "Conferindo se é um gráfico", hint: "portão de visão: recusa foto e tabela" },
  { id: "analisar", label: "Analisando estrutura, fluxo e plano", hint: "nota, confluências, stop e alvo" },
  { id: "registrar", label: "Fechando o veredito", hint: "registro, histórico e aviso" },
];

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));

export function validateFile(file: File | Blob): string | null {
  const name = "name" in file ? file.name.toLowerCase() : "";
  const type = file.type;
  const okType =
    type === "image/png" || type === "image/jpeg" || type === "image/webp" ||
    name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".webp");
  if (!okType) return "Formato não suportado. Envie um print PNG, JPG ou WEBP.";
  if (file.size > 15 * 1024 * 1024) return "Arquivo acima de 15 MB. Comprima o print e tente novamente.";
  return null;
}

export async function inspectImage(
  input: File | Blob,
): Promise<{ metrics: Metrics; thumbnail: string }> {
  const url = URL.createObjectURL(input);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Falha ao carregar a imagem."));
      el.src = url;
    });

    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const bytes = input.size;

    let sharpness = 50;
    let contrast = 50;

    const sw = 128;
    const sh = 72;
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, sw, sh);
      const { data } = ctx.getImageData(0, 0, sw, sh);
      const lum = new Float32Array(sw * sh);
      for (let i = 0; i < sw * sh; i++) {
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }

      let diffSum = 0;
      let diffCount = 0;
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw - 1; x++) {
          diffSum += Math.abs(lum[y * sw + x + 1] - lum[y * sw + x]);
          diffCount++;
        }
      }
      for (let y = 0; y < sh - 1; y++) {
        for (let x = 0; x < sw; x++) {
          diffSum += Math.abs(lum[(y + 1) * sw + x] - lum[y * sw + x]);
          diffCount++;
        }
      }
      const meanDiff = diffSum / Math.max(diffCount, 1);
      sharpness = clamp(((meanDiff - 1.6) / 14) * 100);

      let mean = 0;
      for (let i = 0; i < lum.length; i++) mean += lum[i];
      mean /= lum.length;
      let varSum = 0;
      for (let i = 0; i < lum.length; i++) varSum += (lum[i] - mean) * (lum[i] - mean);
      const std = Math.sqrt(varSum / lum.length);
      contrast = clamp((std / 52) * 100);
    }

    const megapixels = (width * height) / 1_000_000;
    const resScore =
      clamp((Math.min(width, 1600) / 1600) * 55) + clamp((Math.min(megapixels, 2.2) / 2.2) * 45);
    const weightScore = clamp((bytes / 220_000) * 100);
    const quality = Math.round(
      clamp(resScore * 0.34 + sharpness * 0.28 + contrast * 0.18 + weightScore * 0.2),
    );

    const ratio = width / Math.max(height, 1);
    const aspectOk = ratio >= 1.28 && ratio <= 2.45;
    const confidence = Math.round(
      clamp(quality * 0.82 + (aspectOk ? 9 : 0) + (width >= 900 && height >= 520 ? 7 : 0) + 2),
    );

    const thumbCanvas = document.createElement("canvas");
    const tw = 220;
    const th = Math.max(1, Math.round((height / Math.max(width, 1)) * tw));
    thumbCanvas.width = tw;
    thumbCanvas.height = th;
    const tctx = thumbCanvas.getContext("2d");
    let thumbnail = "";
    if (tctx) {
      tctx.drawImage(img, 0, 0, tw, th);
      thumbnail = thumbCanvas.toDataURL("image/jpeg", 0.68);
    }

    return {
      metrics: {
        width,
        height,
        bytes,
        sharpness: Math.round(sharpness),
        contrast: Math.round(contrast),
        quality,
        confidence,
      },
      thumbnail,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function buildChecks(m: Metrics): CheckItem[] {
  const ratio = m.width / Math.max(m.height, 1);
  return [
    {
      id: "resolution",
      label: "Resolução",
      ok: m.width >= 900 && m.height >= 520,
      detail: `${m.width}×${m.height}`,
    },
    {
      id: "aspect",
      label: "Proporção",
      ok: ratio >= 1.28 && ratio <= 2.45,
      detail: `${ratio.toFixed(2)}:1`,
    },
    { id: "sharpness", label: "Nitidez", ok: m.sharpness >= 38, detail: `${m.sharpness}%` },
    { id: "contrast", label: "Contraste", ok: m.contrast >= 26, detail: `${m.contrast}%` },
    {
      id: "weight",
      label: "Peso do arquivo",
      ok: m.bytes >= 90_000,
      detail: `${Math.round(m.bytes / 1024)} KB`,
    },
  ];
}

export function buildReasons(checks: CheckItem[], approved: boolean): string[] {
  const reasons: string[] = [];
  for (const c of checks) {
    if (c.ok) continue;
    if (c.id === "resolution") reasons.push("Resolução baixa — capture em tela cheia (mínimo 900×520).");
    if (c.id === "aspect") reasons.push("Proporção incomum — prints horizontais de gráfico funcionam melhor.");
    if (c.id === "sharpness") reasons.push("Imagem borrada — evite zoom excessivo ou compressão alta.");
    if (c.id === "contrast") reasons.push("Contraste baixo — prefira o tema escuro da corretora.");
    if (c.id === "weight") reasons.push("Arquivo leve demais — a captura pode ter sido recomprimida.");
  }
  if (approved && reasons.length === 0) reasons.push("Captura dentro dos parâmetros do laboratório.");
  if (approved && reasons.length > 0) {
    reasons.push("Mesmo com ressalvas, a captura atingiu o limiar mínimo de qualidade.");
  }
  reasons.push("Pré-análise local não lê o mercado: nenhum sinal é emitido sem análise completa.");
  return reasons;
}

export function makeRecord(input: {
  asset: Asset;
  fileName: string;
  metrics: Metrics;
  thumbnail: string;
  report: JarvisReport | null;
}): AnalysisRecord {
  const checks = buildChecks(input.metrics);
  const approved = input.metrics.quality >= 62;
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    assetId: input.asset.id,
    assetName: input.asset.name,
    fileName: input.fileName,
    timestamp: Date.now(),
    metrics: input.metrics,
    checks,
    approved,
    reasons: buildReasons(checks, approved),
    report: input.report,
    thumbnail: input.thumbnail,
  };
}
