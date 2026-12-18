import { BookOpen, History, ScrollText, Trash2 } from "lucide-react";
import type { AnalysisRecord } from "../lib/analysis";
import type { JournalEntry, LearningRule } from "../lib/engine";
import { formatHistoryTime } from "../lib/time";
import { deriveStrategyStats } from "../lib/learning";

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
  onClear: () => void;
}

export function EvolutionPanel({ entries, rules, onClear }: EvolutionPanelProps) {
  const famStats = deriveStrategyStats(entries).filter((s) => s.n >= 2);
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
        <div className="hist-list">
          {entries.slice(0, 8).map((e) => (
            <div key={e.id} className="hist-item">
              <span className={e.outcome === "WIN" ? "hist-badge ok" : "hist-badge bad"}>{e.outcome}</span>
              <div className="hist-body">
                <span className="hist-title">
                  {e.assetName} · {e.sinal} · nota {e.nota}
                </span>
                <span className="hist-sub">
                  {formatHistoryTime(e.timestamp, "America/Sao_Paulo")}
                  {e.note ? ` — ${e.note.slice(0, 48)}${e.note.length > 48 ? "…" : ""}` : ""}
                </span>
              </div>
            </div>
          ))}
        </div>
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
                  {rule.delta})
                </em>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
