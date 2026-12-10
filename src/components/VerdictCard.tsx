import { useState } from "react";
import { AlertTriangle, BookOpen, Bot, Check, ShieldCheck, TrendingDown, TrendingUp, X, Zap } from "lucide-react";
import type { AnalysisRecord } from "../lib/analysis";
import type { AiConsensus } from "../lib/ai";
import type { JarvisReport, Sinal } from "../lib/engine";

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

function sinalClass(sinal: Sinal) {
  if (sinal === "COMPRA") return "badge badge-approved";
  if (sinal === "VENDA") return "badge badge-venda";
  return "badge badge-wait";
}

function sinalIcon(sinal: Sinal) {
  if (sinal === "COMPRA") return <TrendingUp size={16} />;
  if (sinal === "VENDA") return <TrendingDown size={16} />;
  return <AlertTriangle size={16} />;
}

interface FeedbackFormProps {
  disabled: boolean;
  onFeedback: (f: {
    outcome: "WIN" | "LOSS";
    note: string;
    rule?: { text: string; trigger: "compra" | "venda" | "qualquer"; delta: number };
  }) => void;
}

function FeedbackForm({ disabled, onFeedback }: FeedbackFormProps) {
  const [outcome, setOutcome] = useState<"WIN" | "LOSS">("WIN");
  const [note, setNote] = useState("");
  const [makeRule, setMakeRule] = useState(false);
  const [ruleText, setRuleText] = useState("");
  const [trigger, setTrigger] = useState<"compra" | "venda" | "qualquer">("qualquer");
  const [delta, setDelta] = useState(4);

  return (
    <div className="feedback-box">
      <div className="side-card-title">
        <BookOpen size={14} />
        Evolução (Cap. 8) — o que realmente aconteceu?
      </div>
      {disabled ? (
        <p className="feedback-done">Resultado registrado. Obrigado — o laboratório evolui com cada operação.</p>
      ) : (
        <>
          <div className="btn-row">
            <button
              className={outcome === "WIN" ? "btn btn-primary btn-small" : "btn btn-ghost btn-small"}
              onClick={() => setOutcome("WIN")}
            >
              <Check size={14} /> WIN
            </button>
            <button
              className={outcome === "LOSS" ? "btn btn-primary btn-small" : "btn btn-ghost btn-small"}
              onClick={() => setOutcome("LOSS")}
            >
              <X size={14} /> LOSS
            </button>
          </div>
          <textarea
            className="textarea"
            placeholder="O que eu vi? O que aconteceu? O que foi subestimado/superestimado?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
          />
          <label className="switch-row">
            <span>Isso merece virar regra?</span>
            <input
              type="checkbox"
              className="switch"
              checked={makeRule}
              onChange={(e) => setMakeRule(e.target.checked)}
            />
          </label>
          {makeRule && (
            <div className="rule-row">
              <input
                className="input"
                placeholder="Ex.: não entrar após 3 candles de expansão"
                value={ruleText}
                onChange={(e) => setRuleText(e.target.value)}
              />
              <select className="select" value={trigger} onChange={(e) => setTrigger(e.target.value as "compra" | "venda" | "qualquer")}>
                <option value="qualquer">qualquer sinal</option>
                <option value="compra">sinal de compra</option>
                <option value="venda">sinal de venda</option>
              </select>
              <select className="select" value={delta} onChange={(e) => setDelta(Number(e.target.value))}>
                <option value={4}>+4 nota</option>
                <option value={8}>+8 nota</option>
                <option value={-4}>−4 nota</option>
                <option value={-8}>−8 nota</option>
              </select>
            </div>
          )}
          <button
            className="btn btn-primary"
            disabled={makeRule && ruleText.trim().length < 4}
            onClick={() =>
              onFeedback({
                outcome,
                note: note.trim(),
                rule: makeRule && ruleText.trim().length >= 4
                  ? { text: ruleText.trim(), trigger, delta }
                  : undefined,
              })
            }
          >
            Registrar no diário
          </button>
        </>
      )}
    </div>
  );
}

interface VerdictCardProps {
  record: AnalysisRecord;
  ai?: AiConsensus | null;
  feedbackDone: boolean;
  onFeedback: (f: {
    outcome: "WIN" | "LOSS";
    note: string;
    rule?: { text: string; trigger: "compra" | "venda" | "qualquer"; delta: number };
  }) => void;
}

function AiPanel({ ai }: { ai: AiConsensus }) {
  const verdicts = [
    { key: "groq", label: "GROQ", v: ai.groq },
    { key: "gemini", label: "GEMINI", v: ai.gemini },
  ];
  return (
    <div className="ai-panel">
      <div className="side-card-title">
        <Bot size={14} />
        Parecer das IAs multimodais
      </div>

      <div className="ai-geral">
        <span className="signal-label">
          <Zap size={13} /> SINAL GERAL
        </span>
        <div className="ai-geral-right">
          <span className={sinalClass(ai.geral.sinal)}>
            {sinalIcon(ai.geral.sinal)}
            {ai.geral.sinal}
          </span>
          <span className="ai-nota">nota {ai.geral.nota} · confiança {ai.geral.confianca}%</span>
        </div>
      </div>
      <p className="ai-motivo">{ai.geral.motivo}</p>

      <div className="ai-grid">
        {verdicts.map(({ key, label, v }) => (
          <div key={key} className="ai-verdict">
            <div className="ai-verdict-head">
              <strong>{label}</strong>
              {v?.ok ? (
                <span className={sinalClass(v.sinal)}>{v.sinal}</span>
              ) : (
                <span className="badge badge-wait">ERRO</span>
              )}
            </div>
            {v?.ok ? (
              <>
                <p className="ai-just">{v.justificativa}</p>
                <div className="ai-meta">
                  <span>nota {v.nota}</span>
                  <span>confiança {v.confianca}%</span>
                  <span>{v.timeframeEstimado}</span>
                  <span>expiração {v.expiracaoSugerida}</span>
                </div>
                {v.aumenta.length > 0 && (
                  <div className="note-block note-up ai-note">
                    <div className="note-title">AUMENTA</div>
                    <ul className="reasons">{v.aumenta.map((t) => <li key={t}>{t}</li>)}</ul>
                  </div>
                )}
                {v.reduz.length > 0 && (
                  <div className="note-block note-down ai-note">
                    <div className="note-title">REDUZ</div>
                    <ul className="reasons">{v.reduz.map((t) => <li key={t}>{t}</li>)}</ul>
                  </div>
                )}
                <p className="ai-modelo">{v.modelo}</p>
              </>
            ) : (
              <p className="ai-just">{v?.erro ?? "Sem resposta desta IA."}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function VerdictCard({ record, ai: aiProp, feedbackDone, onFeedback }: VerdictCardProps) {
  const r: JarvisReport | null = record.report;
  const ai = aiProp ?? record.ai ?? null;
  if (!r && !ai) return null;
  if (!r) {
    return (
      <section className="verdict-card">
        <AiPanel ai={ai!} />
      </section>
    );
  }

  const rows: Array<{ label: string; value: string; sub?: string }> = [
    { label: "ATIVO", value: r.ativo },
    { label: "SINAL", value: r.sinal },
    { label: "NOTA", value: `${r.nota}/100`, sub: `confiança ${r.confianca}%` },
    { label: "HORÁRIO", value: r.horario },
    { label: "ESTRUTURA", value: `${r.estrutura.points}/${r.estrutura.weight} pts`, sub: r.estrutura.detail },
    { label: "FLUXO", value: `${r.fluxo.points}/${r.fluxo.weight} pts`, sub: r.fluxo.detail },
    { label: "ACELERAÇÃO", value: `${r.aceleracao.points}/${r.aceleracao.weight} pts`, sub: r.aceleracao.detail },
    { label: "DESACELERAÇÃO", value: "", sub: r.desaceleracao },
    { label: "TOPOS E FUNDOS", value: "", sub: r.toposEFundos },
    { label: "CONTEXTO", value: `${r.contexto.points}/${r.contexto.weight} pts`, sub: r.contexto.detail },
    { label: "PRICE ACTION", value: `${r.priceAction.points}/${r.priceAction.weight} pts`, sub: r.priceAction.detail },
    { label: "INDICADORES", value: `${r.indicadores.points}/${r.indicadores.weight} pts`, sub: r.indicadores.detail },
  ];

  return (
    <section className="verdict-card">
      <div className="verdict-head">
        <div>
          <h2 className="verdict-title">Formato operacional</h2>
          <p className="verdict-sub">
            método Jarvis adaptado · extração de candles {r.extractionQuality}% · registro{" "}
            {r.timestamp.toString(36).slice(-6)}
          </p>
        </div>
        <div className="verdict-badges">
          <span className={record.approved ? "badge badge-approved" : "badge badge-rejected"}>
            {record.approved ? <ShieldCheck size={15} /> : <AlertTriangle size={15} />}
            {record.approved ? "CAPTURA OK" : "CAPTURA FRACA"}
          </span>
          <span className={sinalClass(r.sinal)}>
            {sinalIcon(r.sinal)}
            {r.sinal}
          </span>
        </div>
      </div>

      <div className="meters">
        <Meter label="NOTA operacional" value={r.nota} />
        <Meter label="Confiança do sinal" value={r.confianca} />
      </div>

      <div className="report-rows">
        {rows.map((row) => (
          <div key={row.label} className="report-row">
            <span className="report-label">{row.label}</span>
            <div className="report-value">
              {row.value && <strong>{row.value}</strong>}
              {row.sub && <span>{row.sub}</span>}
            </div>
          </div>
        ))}
      </div>

      {r.motivosSemEntrada.length > 0 && (
        <div className="signal-box">
          <div className="signal-row">
            <span className="signal-label">Motivos do SEM ENTRADA</span>
            <span className="signal-badge">SEM ENTRADA</span>
          </div>
          <ul className="reasons">
            {r.motivosSemEntrada.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {r.aumenta.length > 0 && (
        <div className="note-block note-up">
          <div className="note-title">O QUE AUMENTA A NOTA</div>
          <ul className="reasons">
            {r.aumenta.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {r.reduz.length > 0 && (
        <div className="note-block note-down">
          <div className="note-title">O QUE REDUZ A NOTA</div>
          <ul className="reasons">
            {r.reduz.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {r.aprendizados.length > 0 && (
        <div className="note-block note-learn">
          <div className="note-title">APRENDIZADOS APLICADOS</div>
          <ul className="reasons">
            {r.aprendizados.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="signal-box verdict-final">
        <div className="signal-row">
          <span className="signal-label">VEREDITO FINAL</span>
        </div>
        <p className="disclaimer">{r.vereditoFinal}</p>
      </div>

      {ai && <AiPanel ai={ai} />}

      <FeedbackForm disabled={feedbackDone} onFeedback={onFeedback} />

      <p className="disclaimer">
        {r.ignorados} Análise heurística sobre os pixels do gráfico — não constitui recomendação de
        investimento.
      </p>
    </section>
  );
}
