import { useState } from "react";
import { BookOpen, History, ScrollText, Trash2 } from "lucide-react";
import type { AnalysisRecord } from "../lib/analysis";
import type { JournalEntry, LearningRule } from "../lib/engine";
import { formatHistoryTime } from "../lib/time";
import { deriveStrategyStats } from "../lib/learning";
import { simulateOperations, type SimResult } from "../lib/simulator";

interface HistoryPanelProps {
  items: AnalysisRecord[];
  timeZone: string;
  onClear: () => void;
  onSelect?: (item: AnalysisRecord) => void;
}

export function HistoryPanel({ items, timeZone, onClear, onSelect }: HistoryPanelProps) {
  return (
    <section className="side-card hist-card">
      <div className="hist-head">
        <div className="side-card-title">
          <History size={15} />
          Histórico de sinais
        </div>
        {items.length > 0 && (
          <button className="link-btn" onClick={onClear}>
            <Trash2 size={13} />
            limpar
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="hist-empty">Nenhuma análise ainda. Seus registros ficam salvos neste navegador.</p>
      ) : (
        <div className="hist-list">
          {items.map((item) => {
            const sinal = item.report?.sinal ?? "SEM ENTRADA";
            const nota = item.report?.nota ?? 0;
            const cls =
              sinal === "COMPRA" ? "hist-badge ok" : sinal === "VENDA" ? "hist-badge venda" : "hist-badge wait";
            return (
              <button
                key={item.id}
                type="button"
                className={`hist-item${onSelect ? " hist-item-clickable" : ""}`}
                onClick={() => onSelect?.(item)}
                aria-label={`Ver análise de ${item.assetName}`}
              >
                {item.thumbnail ? (
                  <img className="hist-thumb" src={item.thumbnail} alt="" />
                ) : (
                  <span className="hist-thumb hist-thumb-empty" />
                )}
                <div className="hist-body">
                  <span className="hist-title">{item.assetName}</span>
                  <span className="hist-sub">
                    {formatHistoryTime(item.timestamp, timeZone)} · nota {nota}
                  </span>
                </div>
                <span className={cls}>{sinal === "SEM ENTRADA" ? "SEM" : sinal}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface EvolutionPanelProps {
  entries: JournalEntry[];
  rules: LearningRule[];
  /** fuso do usuário (antes o diário mostrava sempre America/Sao_Paulo) */
  timeZone: string;
  onClear: () => void;
  /** recebe as regras simuladas derivadas do treino com o seu histórico */
  onSimRules: (rules: LearningRule[]) => void;
}

export function EvolutionPanel({ entries, rules, timeZone, onClear, onSimRules }: EvolutionPanelProps) {
  const famStats = deriveStrategyStats(entries).filter((s) => s.n >= 2);
  const wins = entries.filter((e) => e.outcome === "WIN").length;
  const losses = entries.length - wins;
  const acerto = Math.round((wins / Math.max(1, entries.length)) * 100);
  const [sim, setSim] = useState<SimResult | null>(null);
  const [simBusy, setSimBusy] = useState(false);

  // treino: simula operações parecidas com as SUAS e deriva regras
  const runSim = () => {
    if (simBusy) return;
    setSimBusy(true);
    // deixa o botão respirar antes do cálculo (≈300ms)
    window.setTimeout(() => {
      try {
        const res = simulateOperations(entries, { total: 1500 });
        setSim(res);
        onSimRules(res.rules);
      } finally {
        setSimBusy(false);
      }
    }, 30);
  };

  return (
    <section className="side-card">
      <div className="hist-head">
        <div className="side-card-title">
          <BookOpen size={15} />
          Evolução (diário)
        </div>
        {entries.length > 0 && (
          <button className="link-btn" onClick={onClear}>
            <Trash2 size={13} />
            limpar
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="hist-empty">
          Após cada operação, registre WIN/LOSS no veredito. O que sobra vira aprendizado.
        </p>
      ) : (
        <>
          {/* resumo do diário — número + texto (nunca só cor) */}
          <div className="evo-summary">
            <span className="evo-stat evo-win">
              <small>WIN</small>
              <strong>{wins}</strong>
            </span>
            <span className="evo-stat evo-loss">
              <small>LOSS</small>
              <strong>{losses}</strong>
            </span>
            <span className="evo-stat evo-rate">
              <small>ACERTO</small>
              <strong>{acerto}%</strong>
            </span>
            <span className="evo-stat">
              <small>REGISTROS</small>
              <strong>{entries.length}</strong>
            </span>
          </div>
        <div className="hist-list">
          {entries.slice(0, 8).map((e) => (
            <div key={e.id} className="hist-item">
              <span className={e.outcome === "WIN" ? "hist-badge ok" : "hist-badge bad"}>{e.outcome}</span>
              <div className="hist-body">
                <span className="hist-title">
                  {e.assetName} · {e.sinal} · nota {e.nota}
                </span>
                <span className="hist-sub">
                  {formatHistoryTime(e.timestamp, timeZone)}
                  {e.note ? ` — ${e.note.slice(0, 48)}${e.note.length > 48 ? "…" : ""}` : ""}
                </span>
              </div>
            </div>
          ))}
        </div>
        </>
      )}

      {famStats.length > 0 && (
        <div className="note-block note-strategy" style={{ marginTop: 10 }}>
          <div className="note-title">ESTRATÉGIAS NO SEU HISTÓRICO</div>
          {famStats.map((s) => (
            <div key={s.family} className="strategy-stat-row">
              <span>{s.family}</span>
              <span className="strategy-stat-num">
                {s.wins}/{s.n} · {Math.round(s.winRate * 100)}% · ponderado {Math.round(s.weightedRate * 100)}%
              </span>
            </div>
          ))}
        </div>
      )}

      {/* simulador de operações: treina o motor com o SEU histórico */}
      <div className="sim-box">
        <button type="button" className="sim-btn" onClick={runSim} disabled={simBusy || entries.length === 0}>
          🧠 {simBusy ? "Simulando operações..." : "Simular & treinar com meu histórico"}
        </button>
        {entries.length === 0 && (
          <p className="sim-hint">Marque WIN/LOSS nas suas operações primeiro — o simulador treina em cima delas.</p>
        )}
        {sim && (
          <div className="sim-result">
            <p className="sim-line">
              <strong>{sim.total} operações simuladas</strong> com base nas suas {entries.length} reais · {sim.signals} sinais gerados
            </p>
            <p className="sim-line">
              acerto do motor nas simulações — 30s: <strong>{Math.round((sim.acerto["30s"].rate || 0) * 100)}%</strong>
              {" · "}1min: <strong>{Math.round((sim.acerto["1m"].rate || 0) * 100)}%</strong>
              {" · "}5min: <strong>{Math.round((sim.acerto["5m"].rate || 0) * 100)}%</strong>
            </p>
            {sim.porPerfil.slice(0, 3).map((p) => (
              <p className="sim-line" key={p.family + p.duracao}>
                {p.family} ({p.duracao}): <strong>{p.wins}/{p.n} = {Math.round(p.rate * 100)}%</strong>
              </p>
            ))}
            <p className="sim-line sim-rules">
              {sim.rules.length > 0
                ? `✅ ${sim.rules.length} regras simuladas aplicadas ao motor`
                : "Sem regras novas — desempenho equilibrado nos seus cenários"}
            </p>
            <p className="sim-hint">Gráficos sintéticos com desfecho real à frente (25% dos padrões falham, como no mercado).</p>
          </div>
        )}
      </div>

      {rules.length > 0 && (
        <div className="rules-box">
          <div className="side-card-title">
            <ScrollText size={14} />
            Regras ativas ({rules.length})
          </div>
          <ul className="reasons">
            {rules.slice(0, 6).map((rule) => (
              <li key={rule.id}>
                {rule.text}{" "}
                <em>
                  ({rule.trigger}, {rule.delta > 0 ? "+" : ""}
                  {rule.delta}
                  {rule.duracao && rule.duracao !== "todas" ? `, ${rule.duracao}` : ""})
                </em>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
