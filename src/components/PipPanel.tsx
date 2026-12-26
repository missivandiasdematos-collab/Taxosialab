import { useEffect, useRef } from "react";
import { Camera, Volume2, VolumeX, X, Zap } from "lucide-react";
import { type Sinal, type DuracaoOp, DURACOES, DURACAO_LABEL } from "../lib/engine";
import type { PlanoOperacao } from "../lib/plano";
import { fmt1 as fmt } from "../lib/format";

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
  /** duração da operação selecionada (30s/1m/5m) — NÃO é o tempo gráfico */
  duracao: DuracaoOp;
  /** clareza calibrada por duração (%) — onde o preço estará ao fim da operação */
  clarezaPorDuracao: Record<DuracaoOp, number> | null;
  /** plano de execução medido (stop/alvo/R:R) — null quando não há operação */
  plano: PlanoOperacao | null;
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
  /** troca a duração da operação (30s/1m/5m) */
  onDuracao: (d: DuracaoOp) => void;
  onClose: () => void;
}

/** rótulo curto do botão de duração (30 SEG · 1 MIN · 5 MIN) */
const DUR_CURTO: Record<DuracaoOp, string> = { "30s": "30 SEG", "1m": "1 MIN", "5m": "5 MIN" };
/** rótulo minúsculo dos chips de comparação */
const DUR_MINI: Record<DuracaoOp, string> = { "30s": "30s", "1m": "1m", "5m": "5m" };
/** duração em linguagem corrida (usada na frase de previsão) */
const DUR_FRASE: Record<DuracaoOp, string> = { "30s": "30s", "1m": "1 min", "5m": "5 min" };

const RING_R = 27;
const RING_C = 2 * Math.PI * RING_R;

export function PipPanel({
  snapshot,
  muted,
  analyzing,
  onToggleMute,
  onSpeak,
  onCaptureAnalyze,
  onMark,
  onDuracao,
  onClose,
}: PipPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (video && snapshot.stream) {
      video.srcObject = snapshot.stream;
      void video.play().catch(() => undefined);
    }
  }, [snapshot.stream]);

  const canCapture = snapshot.stream || snapshot.imageUrl;
  const sinal = snapshot.sinal;
  const sinalTxt = sinal ?? (snapshot.nota !== null ? "—" : "AGUARDANDO");
  const clareza = snapshot.clarezaPorDuracao?.[snapshot.duracao] ?? null;
  const pct = clareza === null ? 0 : Math.max(0, Math.min(100, clareza));
  const dash = (pct / 100) * RING_C;
  const durLong = DURACAO_LABEL[snapshot.duracao].toLowerCase();
  const previsao =
    sinal === "COMPRA"
      ? `preço deve SUBIR até o fim de ${DUR_FRASE[snapshot.duracao]}`
      : sinal === "VENDA"
        ? `preço deve CAIR até o fim de ${DUR_FRASE[snapshot.duracao]}`
        : snapshot.nota !== null
          ? "sem gatilho claro — melhor não operar"
          : "capture um print para receber o sinal";

  return (
    <div className={`pip-card${analyzing ? " pip-busy" : ""}`}>
      {/* ---------- topo: marca + estado ---------- */}
      <div className="pip-head">
        <span className="pip-brand">
          <span className="pip-avatar">
            <img
              src="/dragon-sm.webp"
              alt=""
              className="pip-dragon"
              width={22}
              height={22}
              decoding="async"
              aria-hidden="true"
            />
          </span>
          <span className="pip-brand-text">
            <strong>TAXOSIA LAB</strong>
            <small>MODO PIP</small>
          </span>
        </span>
        <span className={snapshot.approved === false ? "pill pill-busy pip-status" : "pill pill-live pip-status"}>
          <span className="pill-dot" />
          {snapshot.statusLabel}
        </span>
      </div>

      {/* ---------- herói do sinal: veredito + anel de clareza ---------- */}
      <div className={`pip-hero${sinal === "COMPRA" ? " is-buy" : sinal === "VENDA" ? " is-sell" : " is-wait"}`}>
        <div className="pip-hero-main">
          <span className="pip-hero-label">
            <Zap size={9} /> PREVISÃO PARA {durLong.toUpperCase()}
          </span>
          <span className="pip-hero-signal">{sinalTxt}</span>
          <span className="pip-hero-sub">{previsao}</span>
        </div>
        <div className="pip-ring" aria-label={clareza === null ? "clareza indisponível" : `clareza ${pct}%`}>
          <svg viewBox="0 0 64 64" role="img" aria-hidden="true">
            <circle className="pip-ring-track" cx="32" cy="32" r={RING_R} />
            <circle
              className="pip-ring-fill"
              cx="32"
              cy="32"
              r={RING_R}
              strokeDasharray={`${dash} ${RING_C}`}
              transform="rotate(-90 32 32)"
            />
          </svg>
          <span className="pip-ring-num">
            {clareza === null ? "—" : <>{pct}<i>%</i></>}
          </span>
          <span className="pip-ring-cap">clareza</span>
        </div>
      </div>

      {/* ---------- plano de execução medido (stop/alvo/R:R) ---------- */}
      {snapshot.plano && (
        <div className={`pip-plan pip-plan-${snapshot.plano.modo}`}>
          <span className="pip-plan-title">PLANO</span>
          <span className="pip-plan-cells">
            <span>
              <small>STOP</small>
              <strong>
                {snapshot.plano.stopAtr !== null ? `${fmt(snapshot.plano.stopAtr)}×ATR` : "estrutural"}
              </strong>
            </span>
            <span>
              <small>ALVO</small>
              <strong>
                {snapshot.plano.alvoAtr !== null ? `${fmt(snapshot.plano.alvoAtr)}×ATR` : "no tempo"}
              </strong>
            </span>
            <span>
              <small>R:R</small>
              <strong>{snapshot.plano.rr !== null ? `1:${snapshot.plano.rr}` : "livre"}</strong>
            </span>
            <span>
              <small>EXPECT.</small>
              <strong className="pip-plan-exp">+{fmt(snapshot.plano.expR)}R</strong>
            </span>
          </span>
          <span className="pip-plan-entry">⏳ entre só na vela confirmada (+{fmt(snapshot.plano.confTaxa)}% vs {fmt(snapshot.plano.semConfTaxa)}%)</span>
        </div>
      )}

      {/* ---------- duração da operação (segmentado) ---------- */}
      <div className="pip-seg" role="group" aria-label="Duração da operação">
        <span className="pip-seg-label">OPERAÇÃO</span>
        <div className="pip-seg-group">
          {DURACOES.map((d) => (
            <button
              key={d}
              type="button"
              className={`pip-seg-btn${snapshot.duracao === d ? " active" : ""}`}
              onClick={() => onDuracao(d)}
              aria-pressed={snapshot.duracao === d}
              aria-label={`Operação de ${DURACAO_LABEL[d]}`}
              title={`Selecionar operação de ${DURACAO_LABEL[d]} — prever onde o preço estará ao fim dela`}
            >
              {DUR_CURTO[d]}
            </button>
          ))}
        </div>
      </div>

      {/* ---------- clareza nas três durações, lado a lado ---------- */}
      {snapshot.clarezaPorDuracao && (
        <div className="pip-chips" aria-label="Clareza por duração">
          {DURACOES.map((d) => {
            const v = snapshot.clarezaPorDuracao![d];
            return (
              <span key={d} className={`pip-chip${snapshot.duracao === d ? " active" : ""}`}>
                <small>{DUR_MINI[d]}</small>
                <strong>{v}%</strong>
              </span>
            );
          })}
          <span className="pip-chip-legend">clareza por duração</span>
        </div>
      )}

      {/* ---------- mídia (viewfinder) ---------- */}
      <div className="pip-media">
        {snapshot.stream ? (
          <video ref={videoRef} autoPlay playsInline muted />
        ) : snapshot.imageUrl ? (
          <img src={snapshot.imageUrl} alt="Captura em análise" />
        ) : (
          <div className="pip-empty">
            <Camera size={18} aria-hidden="true" />
            <span>Clique em <strong>Capturar</strong> para cortar o print e analisar na hora.</span>
          </div>
        )}
        <span className="pip-vf pip-vf-tl" aria-hidden="true" />
        <span className="pip-vf pip-vf-tr" aria-hidden="true" />
        <span className="pip-vf pip-vf-bl" aria-hidden="true" />
        <span className="pip-vf pip-vf-br" aria-hidden="true" />
        {analyzing && <span className="pip-scanline" aria-hidden="true" />}
      </div>

      {/* ---------- justificativa ---------- */}
      {snapshot.motivo && <p className="pip-motivo">{snapshot.motivo}</p>}

      {/* ---------- WIN / LOSS na própria janelinha ---------- */}
      {snapshot.markable && (
        <div className="pip-mark">
          <button
            className={`pip-mark-btn pip-mark-win${snapshot.markedOutcome === "WIN" ? " marked" : ""}`}
            onClick={() => onMark("WIN")}
            disabled={analyzing}
            aria-label="Marcar operação como WIN"
          >
            <span aria-hidden="true">✓</span> WIN
          </button>
          <button
            className={`pip-mark-btn pip-mark-loss${snapshot.markedOutcome === "LOSS" ? " marked" : ""}`}
            onClick={() => onMark("LOSS")}
            disabled={analyzing}
            aria-label="Marcar operação como LOSS"
          >
            <span aria-hidden="true">✗</span> LOSS
          </button>
          <span className="pip-mark-hint">
            {snapshot.markedOutcome
              ? `${snapshot.markedOutcome} registrado · aprendizado atualizado`
              : "deu WIN ou LOSS? marque aqui"}
          </span>
        </div>
      )}

      {/* ---------- metadados ---------- */}
      <div className="pip-meta">
        <span className="pip-meta-item">
          <small>Ativo</small>
          <strong>{snapshot.assetName}</strong>
        </span>
        {snapshot.nota !== null && (
          <span className="pip-meta-item">
            <small>Nota</small>
            <strong>{snapshot.nota}<i>/100</i></strong>
          </span>
        )}
        {snapshot.quality !== null && (
          <span className="pip-meta-item">
            <small>Qualidade</small>
            <strong>{snapshot.quality}%</strong>
          </span>
        )}
      </div>

      {/* ---------- ações ---------- */}
      <div className="pip-actions">
        <button
          className="btn btn-primary pip-capture"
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
              {snapshot.stream ? <Camera size={15} /> : <Zap size={15} />}
              {snapshot.stream ? "Capturar + analisar" : "Analisar"}
            </>
          )}
        </button>
        <div className="pip-actions-row">
          <button className="pip-mini-btn" onClick={onSpeak} disabled={!snapshot.sinal} title="Ouvir o sinal">
            <Volume2 size={14} />
            Ouvir
          </button>
          <button
            className="pip-mini-btn pip-mini-icon"
            onClick={onToggleMute}
            aria-label={muted ? "Ativar áudio" : "Silenciar"}
            title={muted ? "Ativar áudio" : "Silenciar"}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button className="pip-mini-btn" onClick={onClose} title="Fechar o modo PIP">
            <X size={14} />
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
