import { useEffect, useRef } from "react";
import { Sparkles, Tornado, X } from "lucide-react";
import { TIMEZONES } from "../lib/time";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  timeZone: string;
  setTimeZone: (tz: string) => void;
  use24h: boolean;
  setUse24h: (v: boolean) => void;
  neonFx: boolean;
  setNeonFx: (v: boolean) => void;
  /** fundo vórtice animado (liga/desliga) */
  vortexBg: boolean;
  setVortexBg: (v: boolean) => void;
  historyCount: number;
  onClearHistory: () => void;
}

export function SettingsDrawer({
  open,
  onClose,
  timeZone,
  setTimeZone,
  use24h,
  setUse24h,
  neonFx,
  setNeonFx,
  vortexBg,
  setVortexBg,
  historyCount,
  onClearHistory,
}: SettingsDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  /* ao abrir, o foco vai para o botão de fechar — teclado nunca fica perdido */
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  return (
    <>
      <div
        className={open ? "drawer-backdrop open" : "drawer-backdrop"}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={open ? "drawer open" : "drawer"}
        aria-hidden={!open}
        role="dialog"
        aria-modal="true"
        aria-label="Configurações"
      >
        <div className="drawer-head">
          <h2>Configurações</h2>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Fechar configurações">
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="drawer-row">
            <div>
              <strong>Fuso horário</strong>
              <p>Usado no relógio e nos registros do histórico.</p>
            </div>
            <select className="select" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
              {TIMEZONES.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>

          <div className="drawer-row">
            <div>
              <strong>Formato 24h</strong>
              <p>Alternar entre relógio 24h e 12h.</p>
            </div>
            <input
              type="checkbox"
              className="switch"
              checked={use24h}
              onChange={(e) => setUse24h(e.target.checked)}
            />
          </div>

          <div className="drawer-row">
            <div>
              <strong>
                <Sparkles size={13} /> Efeito neon
              </strong>
              <p>Brisa e brilho roxos da interface.</p>
            </div>
            <input
              type="checkbox"
              className="switch"
              checked={neonFx}
              onChange={(e) => setNeonFx(e.target.checked)}
            />
          </div>

          <div className="drawer-row">
            <div>
              <strong>
                <Tornado size={13} /> Fundo vórtice
              </strong>
              <p>Vórtice animado com raios no fundo do site. Desligue se atrapalhar a leitura.</p>
            </div>
            <input
              type="checkbox"
              className="switch"
              checked={vortexBg}
              onChange={(e) => setVortexBg(e.target.checked)}
            />
          </div>

          <div className="drawer-row">
            <div>
              <strong>Histórico local</strong>
              <p>
                {historyCount === 0
                  ? "Nenhum registro salvo."
                  : `${historyCount} registro(s) neste navegador.`}
              </p>
            </div>
            <button className="btn btn-ghost btn-small" onClick={onClearHistory} disabled={historyCount === 0}>
              Limpar
            </button>
          </div>

          <p className="drawer-note">
            Taxosia Lab · pré-análise local de capturas. Nenhuma imagem sai do seu navegador.
          </p>
        </div>
      </aside>
    </>
  );
}
