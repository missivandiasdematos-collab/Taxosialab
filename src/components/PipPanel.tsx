import { useEffect, useRef } from "react";
import { Camera, PictureInPicture2, Volume2, VolumeX, X, Zap } from "lucide-react";
import type { AiConsensus } from "../lib/ai";
import type { Sinal } from "../lib/engine";

export interface PipSnapshot {
  stream: MediaStream | null;
  imageUrl: string | null;
  assetName: string;
  statusLabel: string;
  quality: number | null;
  approved: boolean | null;
  ai: AiConsensus | null;
}

interface PipPanelProps {
  snapshot: PipSnapshot;
  muted: boolean;
  analyzing: boolean;
  onToggleMute: () => void;
  onSpeak: () => void;
  onCapture: () => void;
  onAnalyze: () => void;
  onClose: () => void;
}

function sinalBadge(sinal: Sinal | string | null | undefined) {
  const s = sinal ?? "SEM ENTRADA";
  const cls =
    s === "COMPRA" ? "pip-signal pip-buy" : s === "VENDA" ? "pip-signal pip-sell" : "pip-signal pip-wait";
  return <span className={cls}>{s}</span>;
}

export function PipPanel({ snapshot, muted, analyzing, onToggleMute, onSpeak, onCapture, onAnalyze, onClose }: PipPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (video && snapshot.stream) {
      video.srcObject = snapshot.stream;
      void video.play().catch(() => undefined);
    }
  }, [snapshot.stream]);

  const ai = snapshot.ai;

  return (
    <div className="pip-card">
      <div className="pip-head">
        <span className="pip-title">
          <PictureInPicture2 size={13} />
          TAXOSIA LAB · PIP
        </span>
        <span className={snapshot.approved === false ? "pill pill-busy" : "pill pill-live"}>
          <span className="pill-dot" />
          {snapshot.statusLabel}
        </span>
      </div>

      <div className="pip-media">
        {snapshot.stream ? (
          <video ref={videoRef} autoPlay playsInline muted />
        ) : snapshot.imageUrl ? (
          <img src={snapshot.imageUrl} alt="Captura em analise" />
        ) : (
          <div className="pip-empty">Envie um print ou ative o Modo Vision para ver a captura aqui.</div>
        )}
      </div>

      {/* sinais — o que interessa sem abrir o site */}
      <div className="pip-signals">
        <div className="pip-signal-row geral">
          <span className="pip-signal-label">
            <Zap size={12} /> GERAL
          </span>
          {sinalBadge(ai?.geral.sinal ?? "—")}
          {ai && <span className="pip-signal-nota">nota {ai.geral.nota}</span>}
        </div>
        <div className="pip-signal-row">
          <span className="pip-signal-label">GROQ</span>
          {sinalBadge(ai?.groq?.sinal ?? (ai ? "—" : null))}
          {ai?.groq?.ok && <span className="pip-signal-nota">nota {ai.groq.nota}</span>}
        </div>
        <div className="pip-signal-row">
          <span className="pip-signal-label">GEMINI</span>
          {sinalBadge(ai?.gemini?.sinal ?? (ai ? "—" : null))}
          {ai?.gemini?.ok && <span className="pip-signal-nota">nota {ai.gemini.nota}</span>}
        </div>
        {ai && <p className="pip-motivo">{ai.geral.motivo}</p>}
        {ai?.groq?.ok || ai?.gemini?.ok ? (
          <p className="pip-motivo">
            TF {(ai.groq?.ok ? ai.groq.timeframeEstimado : ai.gemini?.timeframeEstimado) ?? "—"} ·
            expiração {(ai.groq?.ok ? ai.groq.expiracaoSugerida : ai.gemini?.expiracaoSugerida) ?? "—"}
          </p>
        ) : null}
      </div>

      <div className="pip-rows">
        <div className="pip-row">
          <span>Ativo</span>
          <strong>{snapshot.assetName}</strong>
        </div>
        {snapshot.quality !== null && (
          <div className="pip-row">
            <span>Qualidade</span>
            <strong>{snapshot.quality}%</strong>
          </div>
        )}
      </div>

      <div className="pip-actions">
        <button
          className="btn btn-primary"
          onClick={onAnalyze}
          disabled={analyzing || (!snapshot.stream && !snapshot.imageUrl)}
        >
          <Zap size={14} />
          {analyzing ? "Analisando..." : "Analisar com IA"}
        </button>
        {snapshot.stream && (
          <button className="btn btn-ghost" onClick={onCapture} disabled={analyzing}>
            <Camera size={14} />
            Capturar
          </button>
        )}
        <button className="btn btn-ghost" onClick={onSpeak}>
          <Volume2 size={14} />
          Ouvir sinal
        </button>
        <button className="icon-btn" onClick={onToggleMute} aria-label={muted ? "Ativar áudio" : "Silenciar"}>
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <button className="btn btn-ghost" onClick={onClose}>
          <X size={14} />
          Fechar
        </button>
      </div>
    </div>
  );
}
