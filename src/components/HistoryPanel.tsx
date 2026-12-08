import { History, Trash2 } from "lucide-react";
import type { AnalysisRecord } from "../lib/analysis";
import { formatHistoryTime } from "../lib/time";

interface HistoryPanelProps {
  items: AnalysisRecord[];
  timeZone: string;
  onClear: () => void;
}

export function HistoryPanel({ items, timeZone, onClear }: HistoryPanelProps) {
  return (
    <section className="side-card hist-card">
      <div className="hist-head">
        <div className="side-card-title">
          <History size={15} />
          Histórico
        </div>
        {items.length > 0 && (
          <button className="link-btn" onClick={onClear}>
            <Trash2 size={13} />
            limpar
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="hist-empty">Nenhuma pré-análise ainda. Seus registros ficam salvos neste navegador.</p>
      ) : (
        <div className="hist-list">
          {items.map((item) => (
            <div key={item.id} className="hist-item">
              {item.thumbnail ? (
                <img className="hist-thumb" src={item.thumbnail} alt="" />
              ) : (
                <span className="hist-thumb hist-thumb-empty" />
              )}
              <div className="hist-body">
                <span className="hist-title">{item.assetName}</span>
                <span className="hist-sub">
                  {formatHistoryTime(item.timestamp, timeZone)} · Q{item.metrics.quality}%
                </span>
              </div>
              <span className={item.approved ? "hist-badge ok" : "hist-badge bad"}>
                {item.approved ? "OK" : "REPROV."}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
