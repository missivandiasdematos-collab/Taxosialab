import { useEffect, useRef } from "react";
import { Camera, PictureInPicture2, Volume2, VolumeX, X, Zap } from "lucide-react";
import type { Sinal } from "../lib/engine";

export interface PipSnapshot {
  stream: MediaStream | null;
  imageUrl: string | null;
  assetName: string;
  statusLabel: string;
  quality: number | null;
  approved: boolean | null;
  sinal: Sinal | null;
  nota: number | null;
  motivo: string | null;
  /** resultado já marcado no diário (WIN/LOSS) — null = ainda não marcado */
  markedOutcome: "WIN" | "LOSS" | null;
  /** dá para marcar o resultado desta análise (sinal COMPRA/VENDA pronto) */
  markable: boolean;
}

interface PipPanelProps {
  snapshot: PipSnapshot;
  muted: boolean;
  analyzing: boolean;
  onToggleMute: () => void;
  onSpeak: () => void;
  /** 2 em 1: captura um quadro novo e já analisa — sem confirmação. */
  onCaptureAnalyze: () => void;
  /** marca o resultado da operação no diário (WIN/LOSS) — alimenta o aprendizado */
  onMark: (outcome: "WIN" | "LOSS") => void;
  onClose: () => void;
}

function sinalBadge(sinal: Sinal | string | null | undefined) {
  const s = sinal ?? "SEM ENTRADA";
  const cls =
    s === "COMPRA" ? "pip-signal pip-buy" : s === "VENDA" ? "pip-signal pip-sell" : "pip-signal pip-wait";
  return <span className={cls}>{s}</span>;
}

export function PipPanel({ snapshot, muted, analyzing, onToggleMute, onSpeak, onCaptureAnalyze, onMark, onClose }: PipPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (video && snapshot.stream) {
      video.srcObject = snapshot.stream;
      void video.play().catch(() => undefined);
    }
  }, [snapshot.stream]);

  const canCapture = snapshot.stream || snapshot.imageUrl;

  return (
    <div className={`pip-card${analyzing ? " pip-busy" : ""}`}>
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
          <div className="pip-empty">Clique em Capturar para cortar o print e analisar na hora.</div>
        )}
      </div>

      {/* sinal — o que interessa sem abrir o site */}
      <div className="pip-signals">
        <div className="pip-signal-row geral">
          <span className="pip-signal-label">
            <Zap size={12} /> SINAL
          </span>
          {sinalBadge(snapshot.sinal ?? (snapshot.nota !== null ? "—" : null))}
          {snapshot.nota !== null && <span className="pip-signal-nota">nota {snapshot.nota}</span>}
        </div>
        {snapshot.motivo && <p className="pip-motivo">{snapshot.motivo}</p>}
      </div>

      {/* marcação WIN/LOSS — tudo pela janelinha, sobre a corretora */}
      {snapshot.markable && (
        <div className="pip-mark">
          <button
            className={`btn pip-mark-btn pip-mark-win${snapshot.markedOutcome === "WIN" ? " marked" : ""}`}
            onClick={() => onMark("WIN")}
            disabled={analyzing}
            aria-label="Marcar operação como WIN"
          >
            ✓ WIN
          </button>
          <button
            className={`btn pip-mark-btn pip-mark-loss${snapshot.markedOutcome === "LOSS" ? " marked" : ""}`}
            onClick={() => onMark("LOSS")}
            disabled={analyzing}
            aria-label="Marcar operação como LOSS"
          >
            ✗ LOSS
          </button>
          <span className="pip-mark-hint">
            {snapshot.markedOutcome
              ? `${snapshot.markedOutcome} registrado · aprendizado atualizado`
              : "deu WIN ou LOSS? marque aqui"}
          </span>
        </div>
      )}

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
          onClick={onCaptureAnalyze}
          disabled={analyzing || !canCapture}
          aria-label="Capturar print e analisar automaticamente"
        >
          {analyzing ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Analisando...
            </>
          ) : (
            <>
              {snapshot.stream ? <Camera size={14} /> : <Zap size={14} />}
              {snapshot.stream ? "Capturar" : "Analisar"}
            </>
          )}
        </button>
        <button className="btn btn-ghost" onClick={onSpeak} disabled={!snapshot.sinal}>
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

      {analyzing && <div className="pip-scanline" aria-hidden="true" />}
    </div>
  );
}
