import { useState } from "react";
import { AlertTriangle, BookOpen, Check, ShieldCheck, TrendingDown, TrendingUp, X } from "lucide-react";
import type { AnalysisRecord } from "../lib/analysis";
import type { JarvisReport, Sinal } from "../lib/engine";
import { fmt1 as fmt } from "../lib/format";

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
  /** de onde vem o % de acerto base: CSV real do usuário ou a tabela de fábrica */
  calibFonte?: "real" | "fabrica";
  /** troca a duração da operação selecionada (30s/1m/5m) */
  onDuracao?: (d: "30s" | "1m" | "5m") => void;
  feedbackDone: boolean;
  onFeedback: (f: {
    outcome: "WIN" | "LOSS";
    note: string;
    rule?: { text: string; trigger: "compra" | "venda" | "qualquer"; delta: number };
  }) => void;
}

export function VerdictCard({ record, feedbackDone, onFeedback, onDuracao, calibFonte }: VerdictCardProps) {
  const r: JarvisReport | null = record.report;
  if (!r) return null;

  // faixa de execução rápida: duração + sinal + estratégia selecionada + clareza %
  const clarityMatch = /clareza:? (\d+)%/.exec(r.estrategia);
  const clarity = clarityMatch ? Number(clarityMatch[1]) : 0;
  const stratMatch = /estratégia selecionada: "([^"]+)"/.exec(r.estrategia);
  const strategyName = stratMatch ? stratMatch[1] : null;
  const famMatch = /\(([^)]+)\) — clareza/.exec(r.estrategia);
  const strategyFam = famMatch ? famMatch[1] : null;
  // duração da operação (NÃO é o tempo gráfico): onde o preço estará ao fim
  const duracao = r.duracao ?? "1m";
  const clarezas = r.clarezaPorDuracao ?? { "30s": 0, "1m": 0, "5m": 0 };

  const rows: Array<{ label: string; value: string; sub?: string }> = [
    { label: "ATIVO", value: r.ativo },
    { label: "SINAL", value: r.sinal },
    {
      label: "DURAÇÃO DA OPERAÇÃO",
      value: r.duracaoLabel ?? "1 MINUTO",
      sub: `previsão: ${r.previsao ?? "onde o preço estará ao fim da operação"} — não é o tempo gráfico, é quanto tempo a operação dura`,
    },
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
    <section className="verdict-card" aria-label="Veredito operacional">
      {/* anúncio enxuto para leitores de tela (não repete o card inteiro) */}
      <p className="sr-only" role="status">
        {r.sinal === "SEM ENTRADA"
          ? "Sem entrada — o gráfico não mostra operação clara."
          : `${r.sinal} para ${r.duracaoLabel ?? "1 minuto"}, nota ${r.nota} de 100, clareza ${clarity}%.`}
      </p>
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

      {/* execução em segundos: o essencial em uma faixa só */}
      <div className={`signal-hero ${r.sinal === "SEM ENTRADA" ? "hero-wait" : r.sinal === "COMPRA" ? "hero-buy" : "hero-sell"}`}>
        {/* dragão tatuado — marca do táxi, flutuando em 3D */}
        <img
          src="/dragon.webp"
          alt=""
          className="hero-dragon"
          width={148}
          height={148}
          decoding="async"
          aria-hidden="true"
        />
        <div className="hero-signal">
          <span className="hero-duration">⏱ SINAL PARA {r.duracaoLabel ?? "1 MINUTO"}</span>
          <span className="hero-action">{r.sinal === "SEM ENTRADA" ? "AGUARDAR" : r.sinal}</span>
          <span className="hero-asset">{r.ativo}</span>
          <span className="hero-durations" title="Clareza calibrada por duração da operação — onde o preço estará ao fim dela">
            {(["30s", "1m", "5m"] as const).map((d) => (
              <button
                key={d}
                type="button"
                className={`dur-chip${d === duracao ? " dur-active" : ""}`}
                onClick={() => onDuracao?.(d)}
                title={`Ver sinal para ${d === "30s" ? "30 segundos" : d === "1m" ? "1 minuto" : "5 minutos"}`}
              >
                {d}: {clarezas[d]}%
              </button>
            ))}
          </span>
        </div>
        <div className="hero-strategy">
          {strategyName ? (
            <>
              <span className="hero-strat-name">🎯 {strategyName}</span>
              {strategyFam && <span className="hero-strat-fam">{strategyFam}</span>}
              <div className="clarity-bar" title={`Clareza ${clarity}% nesta estratégia`}>
                <div className="clarity-fill" style={{ width: `${clarity}%` }} />
                <span className="clarity-label">clareza {clarity}%</span>
              </div>
              {calibFonte && (
                <span
                  className={`hero-calib ${calibFonte === "real" ? "is-real" : ""}`}
                  title={
                    calibFonte === "real"
                      ? "O % de acerto base desta clareza foi medido no seu CSV de candles reais."
                      : "Clareza calibrada com a tabela de fábrica (cenários sintéticos). Importe um CSV de candles reais para recalibrar."
                  }
                >
                  {calibFonte === "real" ? "calibrado: dados reais" : "calibração de fábrica"}
                </span>
              )}
            </>
          ) : (
            <span className="hero-strat-name">🚫 Sem estratégia clara — o gráfico mostra que não é bom operar</span>
          )}
        </div>
      </div>

      {/* PLANO DE OPERAÇÃO — stop/alvo/R:R medidos, para executar sem adivinhar */}
      {r.plano && (
        <div className={`plan-card plan-${r.plano.modo}`}>
          <div className="plan-head">
            <span className="plan-title">
              🎯 PLANO DE OPERAÇÃO · {r.duracaoLabel ?? "1 MINUTO"}
            </span>
            <span className="plan-mode">
              {r.plano.modo === "alvo" ? "COM ALVO" : "SAÍDA POR TEMPO"}
            </span>
          </div>
          <div className="plan-grid">
            <div className="plan-item">
              <small>ENTRADA</small>
              <strong>fechamento da vela</strong>
            </div>
            <div className="plan-item">
              <small>STOP</small>
              <strong>
                {r.plano.stopAtr !== null ? `${fmt(r.plano.stopAtr)}×ATR` : "estrutural"}
              </strong>
              {r.plano.stopPctRange !== null && <span>{fmt(r.plano.stopPctRange * 100)}% do range</span>}
            </div>
            <div className="plan-item">
              <small>ALVO</small>
              <strong>{r.plano.alvoAtr !== null ? `${fmt(r.plano.alvoAtr)}×ATR` : "no fim do tempo"}</strong>
              {r.plano.alvoPctRange !== null && <span>{fmt(r.plano.alvoPctRange * 100)}% do range</span>}
            </div>
            <div className="plan-item">
              <small>R:R</small>
              <strong>{r.plano.rr !== null ? `1:${r.plano.rr}` : "livre"}</strong>
              <span>expect. +{fmt(r.plano.expR)}R</span>
            </div>
          </div>
          {/* entrada confirmada: a alavanca de acerto medida (+5,9 a +9,9 pts) */}
          <div className="plan-entry">
            <span className="plan-entry-icon" aria-hidden="true">⏳</span>
            <div className="plan-entry-body">
              <strong>Entre na vela confirmada</strong>
              <span>
                Aguarde o fechamento da vela atual: se fechar <b>a favor</b>, entre; se fechar{" "}
                <b>contra</b>, descarte o sinal.
              </span>
            </div>
            <span className="plan-entry-gain">
              <strong>
                {r.plano.confTaxa.toFixed(1).replace(".", ",")}%
              </strong>
              <small>
                vs {r.plano.semConfTaxa.toFixed(1).replace(".", ",")}% na hora ·{" "}
                {r.plano.confMantidos.toFixed(0)}% dos sinais
              </small>
            </span>
          </div>
          <p className="plan-gestao">{r.plano.gestao}</p>
          <p className="plan-medido">
            Medido em {r.plano.n.toLocaleString("pt-BR")} sinais simulados: alvo atingido{" "}
            {r.plano.alvoTaxa}% · stop {r.plano.stopOut}% · expectativa +{fmt(r.plano.expR)}R por
            operação (regimes sintéticos — não promessa de mercado real).
          </p>
        </div>
      )}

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

      {(r.indiceMedido !== undefined || r.volumeLido) && (
        <div className="medicao-row">
          {r.indiceMedido !== undefined && (
            <span className="medicao-chip medicao-idx" title={r.indiceFonte}>
              📊 índice medido {r.indiceMedido}/100
              <small> (fora da amostra: {r.indiceFonte?.match(/acertou ([^%]+%)/)?.[1] ?? "medido"})</small>
            </span>
          )}
          {r.volumeLido && (
            <span
              className="medicao-chip"
              title={
                r.volumeLido.painel
                  ? "O volume relativo foi lido nas barras do painel do print — participação real, não estimativa."
                  : "O print não tem painel de volume legível: a participação não entra na nota."
              }
            >
              {r.volumeLido.painel ? `🔊 volume do painel: ${r.volumeLido.barras} barras` : "🔇 sem painel de volume"}
            </span>
          )}
        </div>
      )}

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

      {r.estrategia && r.estrategia !== "—" && (
        <div className="note-block note-strategy">
          <div className="note-title">ESTRATÉGIA USADA</div>
          <p className="strategy-line">{r.estrategia}</p>
          {r.leituraVela && r.leituraVela !== "—" && (
            <p className="candle-story">{r.leituraVela}</p>
          )}
        </div>
      )}

      <div className="signal-box verdict-final">
        <div className="signal-row">
          <span className="signal-label">VEREDITO FINAL</span>
        </div>
        <p className="disclaimer">{r.vereditoFinal}</p>
      </div>


      <FeedbackForm disabled={feedbackDone} onFeedback={onFeedback} />

      <p className="disclaimer">
        {r.ignorados} Análise heurística sobre os pixels do gráfico — não constitui recomendação de
        investimento.
      </p>
    </section>
  );
}
