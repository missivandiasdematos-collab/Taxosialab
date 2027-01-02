import { useEffect, useState } from "react";
import { Activity, Bitcoin, Clock3, Lightbulb, Timer } from "lucide-react";
import type { Asset } from "../lib/analysis";
import { ASSETS } from "../lib/analysis";
import {
  TIMEZONES,
  formatClock,
  formatDate,
  timezoneOffsetLabel,
} from "../lib/time";

function AssetGlyph({ icon }: { icon: Asset["icon"] }) {
  if (icon === "bitcoin") return <Bitcoin size={20} className="glyph-btc" />;
  if (icon === "pulse") return <Activity size={19} />;
  if (icon === "eth") return <span className="coin-glyph">ETH</span>;
  if (icon === "sol") return <span className="coin-glyph sol">SOL</span>;
  if (icon === "bnb") return <span className="coin-glyph bnb">BNB</span>;
  return <span className="coin-glyph xrp">XRP</span>;
}

interface SidebarProps {
  activeAssetId: string;
  onSelectAsset: (id: string) => void;
  timeZone: string;
  setTimeZone: (tz: string) => void;
  use24h: boolean;
  setUse24h: (v: boolean) => void;
}

export function Sidebar({
  activeAssetId,
  onSelectAsset,
  timeZone,
  setTimeZone,
  use24h,
  setUse24h,
}: SidebarProps) {
  /* o relógio vive aqui (antes o estado subia para o App e re-renderizava a
     árvore inteira a cada segundo — inclusive o veredito e o histórico) */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <aside className="sidebar">
      <section className="side-card clock-card">
        <div className="side-card-title">
          <Clock3 size={15} />
          Relógio do laboratório
        </div>
        <div className="clock-time">{formatClock(now, timeZone, use24h)}</div>
        <div className="clock-date">{formatDate(now, timeZone)}</div>
        <div className="clock-tz">{timezoneOffsetLabel(timeZone)}</div>

        <div className="field">
          <label htmlFor="tz-select">Fuso horário</label>
          <select
            id="tz-select"
            className="select"
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
          >
            {TIMEZONES.map((tz) => (
              <option key={tz.id} value={tz.id}>
                {tz.label}
              </option>
            ))}
          </select>
        </div>

        <label className="switch-row">
          <span>
            <Timer size={14} /> Formato 24h
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={use24h}
            onChange={(e) => setUse24h(e.target.checked)}
          />
        </label>
      </section>

      <section className="side-card">
        <div className="side-card-title">
          <Activity size={15} />
          Ativos
        </div>
        <div className="assets">
          {ASSETS.map((asset) => (
            <button
              key={asset.id}
              className={asset.id === activeAssetId ? "asset-btn active" : "asset-btn"}
              onClick={() => onSelectAsset(asset.id)}
            >
              <span className="asset-glyph">
                <AssetGlyph icon={asset.icon} />
              </span>
              <span className="asset-text">
                <span className="asset-name">{asset.name}</span>
                <span className="asset-symbol">{asset.symbol}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="side-card tip-card">
        <div className="side-card-title">
          <Lightbulb size={15} />
          Dica do lab
        </div>
        <p>
          Prints horizontais, em tela cheia e com o tema escuro da corretora aumentam a qualidade
          da pré-análise.
        </p>
      </section>
    </aside>
  );
}
