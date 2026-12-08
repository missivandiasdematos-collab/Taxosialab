import { useEffect, useRef } from "react";
import { Camera, PictureInPicture2, X } from "lucide-react";

export interface PipSnapshot {
  stream: MediaStream | null;
  imageUrl: string | null;
  assetName: string;
  statusLabel: string;
  quality: number | null;
  approved: boolean | null;
}

interface PipPanelProps {
  snapshot: PipSnapshot;
  onCapture: () => void;
  onClose: () => void;
}

export function PipPanel({ snapshot, onCapture, onClose }: PipPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (video && snapshot.stream) {
      video.srcObject = snapshot.stream;
      void video.play().catch(() => undefined);
    }
  }, [snapshot.stream]);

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
        {snapshot.approved !== null && (
          <div className="pip-row">
            <span>Veredito</span>
            <strong className={snapshot.approved ? "pip-ok" : "pip-bad"}>
              {snapshot.approved ? "CAPTURA APROVADA" : "CAPTURA REPROVADA"}
            </strong>
          </div>
        )}
      </div>

      <div className="pip-actions">
        {snapshot.stream && (
          <button className="btn btn-primary" onClick={onCapture}>
            <Camera size={14} />
            Capturar
          </button>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          <X size={14} />
          Fechar
        </button>
      </div>
    </div>
  );
}
