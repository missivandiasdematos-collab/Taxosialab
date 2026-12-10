import type { Sinal } from "./engine";

export interface AiVerdict {
  ok: boolean;
  erro?: string;
  modelo?: string;
  sinal: Sinal;
  nota: number;
  confianca: number;
  estrutura: string;
  fluxo: string;
  aceleracao: string;
  desaceleracao: string;
  toposFundos: string;
  contexto: string;
  priceAction: string;
  indicadores: string;
  aumenta: string[];
  reduz: string[];
  justificativa: string;
  timeframeEstimado: string;
  expiracaoSugerida: string;
}

export interface AiConsensus {
  groq: AiVerdict | null;
  gemini: AiVerdict | null;
  geral: {
    sinal: Sinal;
    nota: number;
    confianca: number;
    motivo: string;
  };
}

export interface AiRequest {
  image: string;
  asset: string;
  horario: string;
  local?: Record<string, unknown>;
}

/** Converte a imagem carregada em data URL compacta para envio multimodal. */
export function imgToDataUrl(img: HTMLImageElement, maxW = 1280): string {
  const scale = Math.min(1, maxW / Math.max(img.naturalWidth, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Chama o /api/analyze (Groq + Gemini em paralelo no servidor). */
export async function requestAiAnalysis(input: AiRequest): Promise<AiConsensus> {
  const r = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!r.ok) {
    let detail = "";
    try {
      detail = (await r.text()).slice(0, 140);
    } catch {
      /* ignora */
    }
    throw new Error(`API de IA indisponível (${r.status}). ${detail}`);
  }
  return (await r.json()) as AiConsensus;
}
