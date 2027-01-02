import { ChangeEvent, DragEvent, RefObject, useRef, useState } from "react";
import { Camera, Eye, PictureInPicture2, RotateCcw, Sparkles, Square, UploadCloud, X } from "lucide-react";
import { PIPELINE_STEPS } from "../lib/analysis";

export type Stage = "idle" | "ready" | "analyzing" | "done";

export interface ImageInfo {
  name: string;
  width: number;
  height: number;
  bytes: number;
}

interface WorkspaceProps {
  stage: Stage;
  previewUrl: string | null;
  imageInfo: ImageInfo | null;
  metricsPreview: { quality: number; confidence: number } | null;
  error: string | null;
  pipelineIndex: number;
  /** tempo REAL medido de cada etapa concluída (ms), na ordem do pipeline */
  stepMs?: number[];
  visionActive: boolean;
  videoRef: RefObject<HTMLVideoElement>;
  onFile: (file: File) => void;
  onAnalyze: () => void;
  onReset: () => void;
  onVisionToggle: () => void;
  onCaptureFrame: () => void;
  onOpenPip: () => void;
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function Workspace({
  stage,
  previewUrl,
  imageInfo,
  metricsPreview,
  error,
  pipelineIndex,
  stepMs,
  visionActive,
  videoRef,
  onFile,
  onAnalyze,
  onReset,
  onVisionToggle,
  onCaptureFrame,
  onOpenPip,
}: WorkspaceProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFile(file);
    e.target.value = "";
  };

  return (
    <section className="workspace-stage">
      {visionActive && (
        <div className="vision-panel">
          <div className="vision-head">
            <Eye size={16} />
            Modo Vision — captura de tela ativa
          </div>
          <video ref={videoRef} className="vision-video" autoPlay playsInline muted />
          <div className="btn-row">
            <button className="btn btn-primary" onClick={onCaptureFrame}>
              <Camera size={16} />
              Capturar e analisar
            </button>
            <button className="btn btn-ghost" onClick={onOpenPip}>
              <PictureInPicture2 size={16} />
              Modo PIP
            </button>
            <button className="btn btn-ghost" onClick={onVisionToggle}>
              <Square size={16} />
              Parar transmissão
            </button>
          </div>
        </div>
      )}

      {!previewUrl && stage === "idle" && (
        <div
          className={dragging ? "dropzone dragging" : "dropzone"}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={handleChange}
          />
          <div className="dropzone-icon">
            <UploadCloud size={40} />
          </div>
          <h2 className="dz-title">Arraste o print do gráfico</h2>
          <p className="dz-sub">PNG, JPG ou WEBP · até 15 MB · quanto mais nítido, melhor</p>
          <div className="btn-row" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-primary" onClick={() => inputRef.current?.click()}>
              <UploadCloud size={16} />
              Enviar print
            </button>
            <button className="btn btn-ghost" onClick={onVisionToggle}>
              <Eye size={16} />
              Modo Vision
            </button>
          </div>
        </div>
      )}

      {(previewUrl || stage !== "idle") && previewUrl && (
        <div className={`stage-card${stage === "analyzing" ? " stage-scanning" : ""}`}>
          <div className="preview-wrap">
            <img src={previewUrl} alt="Print do gráfico em análise" />
            <button className="icon-btn preview-close" onClick={onReset} aria-label="Remover imagem">
              <X size={18} />
            </button>
          </div>

          {imageInfo && (
            <div className="file-meta">
              <div className="meta-item">
                <span className="meta-label">Arquivo</span>
                <span className="meta-value">{imageInfo.name}</span>
              </div>
              <div className="meta-item">
                <span className="meta-label">Dimensões</span>
                <span className="meta-value">
                  {imageInfo.width}×{imageInfo.height}
                </span>
              </div>
              <div className="meta-item">
                <span className="meta-label">Peso</span>
                <span className="meta-value">{formatBytes(imageInfo.bytes)}</span>
              </div>
              {metricsPreview && (
                <div className="meta-item">
                  <span className="meta-label">Qualidade est.</span>
                  <span className="meta-value neon">{metricsPreview.quality}%</span>
                </div>
              )}
            </div>
          )}

          {stage === "ready" && (
            <div className="btn-row">
              <button className="btn btn-primary" onClick={onAnalyze}>
                <Sparkles size={16} />
                Analisar
              </button>
              <button className="btn btn-ghost" onClick={onOpenPip}>
                <PictureInPicture2 size={16} />
                Modo PIP
              </button>
              <button className="btn btn-ghost" onClick={onReset}>
                <RotateCcw size={16} />
                Trocar imagem
              </button>
            </div>
          )}

          {stage === "analyzing" && (
            <div className="pipeline">
              {PIPELINE_STEPS.map((step, i) => {
                const state = i < pipelineIndex ? "done" : i === pipelineIndex ? "active" : "todo";
                return (
                  <div key={step.label} className={`step ${state}`}>
                    <span className="step-index">{i < pipelineIndex ? "✓" : i + 1}</span>
                    <span className="step-body">
                      <span className="step-label">{step.label}</span>
                      <span className="step-hint">
                        {step.hint}
                        {state === "done" && stepMs?.[i] ? ` · ${stepMs[i]} ms` : ""}
                      </span>
                      <span className="step-bar" />
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {error && <div className="inline-error">{error}</div>}
    </section>
  );
}
