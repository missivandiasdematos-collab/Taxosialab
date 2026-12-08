import { AlertTriangle, Check, ShieldCheck, X } from "lucide-react";
import type { AnalysisRecord } from "../lib/analysis";

function Meter({ label, value }: { label: string; value: number }) {
  return (
    <div className="meter">
      <div className="meter-top">
        <span>{label}</span>
        <strong>{value}%</strong>
      </div>
      <div className="meter-track">
        <div className="meter-fill" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

export function VerdictCard({ record }: { record: AnalysisRecord }) {
  return (
    <section className="verdict-card">
      <div className="verdict-head">
        <div>
          <h2 className="verdict-title">Pré-análise concluída</h2>
          <p className="verdict-sub">
            {record.assetName} · registro {record.id.slice(0, 8)}
          </p>
        </div>
        <span className={record.approved ? "badge badge-approved" : "badge badge-rejected"}>
          {record.approved ? <ShieldCheck size={16} /> : <AlertTriangle size={16} />}
          {record.approved ? "CAPTURA APROVADA" : "CAPTURA REPROVADA"}
        </span>
      </div>

      <div className="meters">
        <Meter label="Qualidade da imagem" value={record.metrics.quality} />
        <Meter label="Confiança da captura" value={record.metrics.confidence} />
      </div>

      <div className="checks">
        {record.checks.map((check) => (
          <div key={check.id} className={check.ok ? "check check-ok" : "check check-bad"}>
            <span className="check-icon">{check.ok ? <Check size={14} /> : <X size={14} />}</span>
            <span className="check-label">{check.label}</span>
            <span className="check-detail">{check.detail}</span>
          </div>
        ))}
      </div>

      <ul className="reasons">
        {record.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>

      <div className="signal-box">
        <div className="signal-row">
          <span className="signal-label">Sinal do laboratório</span>
          <span className="signal-badge">{record.signal}</span>
        </div>
        <p className="disclaimer">
          A pré-análise valida a <strong>captura</strong>, não o mercado. Nenhum sinal de compra ou
          venda é fabricado sem uma análise completa. Não constitui recomendação de investimento.
        </p>
      </div>
    </section>
  );
}
